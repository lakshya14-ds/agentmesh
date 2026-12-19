import { readFileSync } from "node:fs";
import {
  checkpointSchema, evidenceSchema, verifyReportSchema, type Evidence, type TestEvidence,
  type VerifyReport,
} from "@agentmesh/contracts";
import { expect, test } from "vitest";
import { verifyClaims, type EvidenceLookup, type VerificationContext } from "../src/index.js";

function read(name: string): unknown {
  const path = new URL(`../../contracts/fixtures/v1/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(path, "utf8"));
}

const checkpoint = checkpointSchema.parse(read("checkpoint.valid"));
const golden = verifyReportSchema.parse(read("report.valid"));
const file = evidenceSchema.parse(read("evidence.file.valid"));
const receipt = evidenceSchema.parse(read("evidence.test.valid"));
if (file.kind !== "file" || receipt.kind !== "test-run") throw new Error("Invalid test setup");

const ctx: VerificationContext = {
  ancestry: "descendant",
  target: golden.targetCheckout,
  files: new Map([[file.path, { ...file, pathDirty: false }]]),
  evidence: new Map<string, Evidence>([[file.id, file], [receipt.id, receipt]]),
  checkFingerprints: new Map([[receipt.namedCheck, receipt.checkConfigFingerprint]]),
};

function rows(report: VerifyReport["results"]) {
  return report.map(({ claimId, status, reasonCode }) => ({ claimId, status, reasonCode }));
}

test("matches all four golden rows and keeps the source decision independent of the old test pass", () => {
  expect(rows(verifyClaims(checkpoint, ctx))).toEqual(rows(golden.results));
});

test("uses a current clean matching receipt and labels receiving dirty paths separately", () => {
  const same = { ...ctx, ancestry: "same", target: checkpoint.sourceCheckout } as const;
  expect(verifyClaims(checkpoint, same).map(({ reasonCode }) => reasonCode)).toEqual([
    "FILE_UNCHANGED", "TEST_PASS_MATCHED", "DECLARED_PENDING", "EVIDENCE_MISSING",
  ]);

  const dirty = verifyClaims(checkpoint, {
    ...same,
    target: { ...same.target, worktreeState: "dirty" },
    files: new Map([[file.path, { ...file, pathDirty: true }]]),
  });
  expect(dirty.map(({ reasonCode }) => reasonCode).slice(0, 2)).toEqual(["PATH_CHANGED", "CHECKOUT_DIRTY"]);
  const unrelated = verifyClaims(checkpoint, { ...same, target: { ...same.target, worktreeState: "dirty" } });
  expect(unrelated[0]?.reasonCode).toEqual("FILE_UNCHANGED");
});

test("picks commit, dirty state and configuration reasons in order; divergence takes precedence", () => {
  const changed = {
    ...ctx,
    target: { ...checkpoint.sourceCheckout, head: "b".repeat(40), worktreeState: "dirty" as const },
    checkFingerprints: new Map(),
  };
  expect(verifyClaims(checkpoint, changed)[1]).toMatchObject({
    reasonCode: "TEST_COMMIT_CHANGED", additionalReasonCodes: ["CHECKOUT_DIRTY", "CHECK_CONFIG_CHANGED"],
  });
  expect(verifyClaims(checkpoint, { ...changed, ancestry: "target-not-descendant" }).slice(0, 2)
    .map(({ reasonCode }) => reasonCode)).toEqual(["TARGET_NOT_DESCENDANT", "TARGET_NOT_DESCENDANT"]);
});

test("treats unreadable evidence and unavailable Git ancestry as unverified", () => {
  const unloaded = { ...ctx, evidence: new Map([[file.id, "unsupported" as EvidenceLookup]]) };
  expect(verifyClaims(checkpoint, unloaded).slice(0, 2).map(({ reasonCode }) => reasonCode))
    .toEqual(["EVIDENCE_UNSUPPORTED", "EVIDENCE_MISSING"]);
  expect(verifyClaims(checkpoint, { ...ctx, ancestry: "source-unavailable" }).slice(0, 2)
    .map(({ reasonCode }) => reasonCode)).toEqual(["SOURCE_UNAVAILABLE", "SOURCE_UNAVAILABLE"]);
  expect(verifyClaims(checkpoint, { ...ctx, ancestry: "history-incomplete" })[0]?.reasonCode).toBe("INSPECTION_FAILED");
});

test("rejects dirty, failed, interrupted and changed-snapshot receipts even on the same commit", () => {
  const dirty = { ...checkpoint.sourceCheckout, worktreeState: "dirty" } as const;
  const cases = [
    { record: { ...receipt, outcome: { status: "failed", exitCode: 1 } }, reason: "NO_VALID_PASS" },
    { record: { ...receipt, outcome: { status: "interrupted", exitCode: null } }, reason: "NO_VALID_PASS" },
    { record: { ...receipt, outcome: { status: "timed-out", exitCode: null } }, reason: "NO_VALID_PASS" },
    { record: { ...receipt, startCheckout: dirty, endCheckout: dirty }, reason: "NO_VALID_PASS" },
    { record: { ...receipt, endCheckout: golden.targetCheckout }, reason: "SNAPSHOT_CHANGED" },
  ] satisfies Array<{ record: TestEvidence; reason: string }>;
  for (const { record, reason } of cases) {
    const tested = verifyClaims(checkpoint, {
      ...ctx, ancestry: "same", target: checkpoint.sourceCheckout,
      evidence: new Map([[record.id, record]]),
    });
    expect(tested[1]?.reasonCode).toBe(reason);
  }
});
