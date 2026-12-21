import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  checkpointSchema, contributionReceiptSchema, reconciliationReportSchema, testEvidenceSchema, verifyReportSchema,
} from "../src/index.js";

function readFixture(path: string): unknown {
  return JSON.parse(readFileSync(new URL(`../fixtures/${path}.json`, import.meta.url), "utf8"));
}

function golden() {
  return contributionReceiptSchema.parse(readFixture("contribution/v1/receipt.valid"));
}

test("parses the contribution fixture and resolves the check evidence by receipt ID", () => {
  const receipt = golden();
  expect(receipt.records.map(({ role }) => role)).toEqual(["implement", "review", "check-run"]);
  expect(receipt.records[2]).toMatchObject({ receiptId: receipt.checkReceipts[0]?.receiptId });
  expect(receipt.checkReceipts[0]?.outcome.status).toBe("passed");
});

test("rejects invalid version, unknown fields, and malformed external reference tokens", () => {
  const receipt = golden();
  for (const update of [
    { schemaVersion: 2 }, { verifierVerdict: "applicable" }, { checkpointIds: ["../checkpoint"] },
    { checkpointIds: ["checkpoint", "checkpoint"] }, { sessionId: "task-label" },
  ]) {
    expect(contributionReceiptSchema.safeParse({ ...receipt, ...update }).success).toBe(false);
  }
  const [edit, review] = receipt.records;
  expect(contributionReceiptSchema.safeParse({ ...receipt, records: [{ ...edit, repoPaths: ["C:/private.txt"] }] }).success).toBe(false);
  expect(contributionReceiptSchema.safeParse({ ...receipt, records: [{ ...review, atHead: "HEAD" }] }).success).toBe(false);
});

test("rejects dangling, duplicated, or mismatched runner evidence", () => {
  const receipt = golden();
  const evidence = receipt.checkReceipts[0]!;
  const check = receipt.records[2]!;
  for (const update of [
    { checkReceipts: [] },
    { checkReceipts: [evidence, evidence] },
    { checkReceipts: [{ ...evidence, sessionId: "bbbbbbbb-0000-4000-8000-000000000001" }] },
    { checkReceipts: [{ ...evidence, taskId: "different-task" }] },
    { checkReceipts: [{ ...evidence, outcome: { status: "passed", exitCode: 1 } }] },
    { checkReceipts: [{ ...evidence, localLogRef: ".agentmesh/logs/private.txt" }] },
    { records: [{ ...check, receiptId: "unknown-run" }] },
    { records: [check, { ...check, id: "another-declaration" }] },
    { records: [receipt.records[0]] },
    { records: [...receipt.records, receipt.records[0]] },
  ]) {
    expect(contributionReceiptSchema.safeParse({ ...receipt, ...update }).success).toBe(false);
  }
});

test("requires the declared writer and matching clean Git facts for attributed edits", () => {
  const receipt = golden();
  const edit = receipt.records[0]!;
  if (edit.role !== "implement") throw new Error("Expected implement record");
  const { gitObservation } = edit;
  for (const update of [
    { singleWriterDeclared: false }, { repoPaths: ["src/wrong.ts"] },
    { gitObservation: { ...gitObservation, checkout: { ...gitObservation.checkout, worktreeState: "dirty" } } },
    { gitObservation: { ...gitObservation, reason: "RANGE_UNAVAILABLE" } },
  ]) {
    const records = receipt.records.map((record) => record === edit ? { ...edit, ...update } : record);
    expect(contributionReceiptSchema.safeParse({ ...receipt, records }).success).toBe(false);
  }
  const unknown = { ...edit, singleWriterDeclared: false, attribution: "Unknown" };
  expect(contributionReceiptSchema.parse({ ...receipt, records: [unknown], checkReceipts: [] }).records[0]).toEqual(unknown);
});

test("keeps v1 evidence, checkpoint and report parsers and the reconciliation parser independent", () => {
  const legacy = [
    [testEvidenceSchema, "v1/evidence.test.valid"], [checkpointSchema, "v1/checkpoint.valid"],
    [verifyReportSchema, "v1/report.valid"], [reconciliationReportSchema, "reconciliation/v1/report.valid"],
  ] as const;
  const contribution = golden();
  for (const [schema, file] of legacy) {
    const value = readFixture(file);
    expect(schema.safeParse(value).success).toBe(true);
    expect(schema.safeParse(contribution).success).toBe(false);
    expect(contributionReceiptSchema.safeParse(value).success).toBe(false);
  }
});
