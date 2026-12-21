import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  MAX_RECONCILIATION_REPORT_BYTES,
  RECONCILIATION_REPORT_VERSION,
  reconciliationReportSchema,
  verifyReportSchema,
  type ReconciliationReport,
} from "../src/index.js";

const fixture = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const validPath = "../fixtures/reconciliation/v1/report.valid.json";
const report = () => reconciliationReportSchema.parse(fixture(validPath));
const golden = fixture("../../../fixtures/reconciliation-golden.json") as {
  commits: { d: string };
  reviews: { correctedAfterCheck: { checkGroups: number; receivingReason: string } };
};

function matchedReceipt(draft: ReconciliationReport) {
  if (draft.receivingAttempt?.reasonCode !== "TEST_PASS_MATCHED") {
    throw new Error("Expected the fixture to include its matched pass");
  }
  return draft.receivingAttempt.receipt;
}

describe("reconciliation report v1", () => {
  test("loads a separate report format with the same claim ID in two sources", () => {
    const raw = fixture(validPath);
    const parsed = reconciliationReportSchema.parse(raw);
    expect(parsed.kind).toBe("reconciliation-report");
    expect(parsed.schemaVersion).toBe(RECONCILIATION_REPORT_VERSION);
    expect(parsed.targetCheckout.head).toBe(golden.commits.d);
    expect(parsed.checkGroups).toHaveLength(golden.reviews.correctedAfterCheck.checkGroups);
    expect(parsed.receivingAttempt?.reasonCode).toBe(golden.reviews.correctedAfterCheck.receivingReason);
    expect(Buffer.byteLength(JSON.stringify(raw), "utf8")).toBeLessThan(MAX_RECONCILIATION_REPORT_BYTES);

    expect(parsed.checkGroups).toEqual([expect.objectContaining({
      namedCheck: "unit",
      members: [
        { source: "left", checkpointId: "checkpoint-seat-limit", claimId: "claim-unit-pass" },
        { source: "right", checkpointId: "checkpoint-seat-default", claimId: "claim-unit-pass" },
      ],
    })]);
    const reasons = Object.values(parsed.sources).flatMap(({ results }) => results.map(({ result }) => result.reasonCode));
    expect(reasons).toEqual([
      "FILE_UNCHANGED", "TEST_COMMIT_CHANGED", "DECLARED_PENDING", "TEST_COMMIT_CHANGED", "EVIDENCE_MISSING",
    ]);
    expect(parsed.receivingAttempt).toMatchObject({ reasonCode: "TEST_PASS_MATCHED", receipt: { id: "receipt-d" } });

    const previous = fixture("../fixtures/v1/report.valid.json");
    expect(verifyReportSchema.safeParse(previous).success).toBe(true);
    expect(reconciliationReportSchema.safeParse(previous).success).toBe(false);
    expect(verifyReportSchema.safeParse(raw).success).toBe(false);
  });

  test("rejects other versions and private fields in a public receipt", () => {
    const draft = report();
    expect(reconciliationReportSchema.safeParse({ ...draft, schemaVersion: 2 }).success).toBe(false);
    const receipt = matchedReceipt(draft);
    expect(reconciliationReportSchema.safeParse({
      ...draft,
      receivingAttempt: {
        reasonCode: "TEST_PASS_MATCHED",
        receipt: { ...receipt, localLogRef: ".agentmesh/logs/receipt-d.txt" },
      },
    }).success).toBe(false);
  });

  test.each([
    { checkpointId: "checkpoint-unrelated" },
    { claimId: "claim-missing" },
    { claimId: "claim-regression" },
  ])("rejects broken or ineligible source references %o", (override) => {
    const draft = report();
    const group = draft.checkGroups[0]!;
    group.members[0] = { ...group.members[0]!, ...override };
    expect(reconciliationReportSchema.safeParse(draft).success).toBe(false);
  });

  test("rejects duplicate source rows, group memberships, and named groups", () => {
    const withDuplicateRow = report();
    withDuplicateRow.sources.left.results.push(withDuplicateRow.sources.left.results[0]!);
    expect(reconciliationReportSchema.safeParse(withDuplicateRow).success).toBe(false);

    const withDuplicateMember = report();
    const group = withDuplicateMember.checkGroups[0]!;
    group.members.push(group.members[0]!);
    expect(reconciliationReportSchema.safeParse(withDuplicateMember).success).toBe(false);

    const withDuplicateGroup = report();
    const [original] = withDuplicateGroup.checkGroups;
    const [left, right] = original!.members;
    withDuplicateGroup.checkGroups = [
      { ...original!, members: [left!] },
      { ...original!, checkConfigFingerprint: "2".repeat(64), members: [right!] },
    ];
    expect(reconciliationReportSchema.safeParse(withDuplicateGroup).success).toBe(false);
  });

  test("represents separate check groups and rejects a member with another check name", () => {
    const draft = report();
    const rightRow = draft.sources.right.results[0]!;
    rightRow.namedCheck = "lint";
    expect(reconciliationReportSchema.safeParse(draft).success).toBe(false);

    const original = draft.checkGroups[0]!;
    draft.checkGroups = [
      { ...original, members: [original.members[0]!] },
      { namedCheck: "lint", checkConfigFingerprint: "2".repeat(64), members: [original.members[1]!] },
    ];
    expect(reconciliationReportSchema.safeParse(draft).success).toBe(true);
  });

  test("does not offer check groups for a dirty target or a source with a different check definition", () => {
    const dirty = report();
    dirty.targetCheckout.worktreeState = "dirty";
    expect(reconciliationReportSchema.safeParse(dirty).success).toBe(false);

    const changed = report();
    changed.sources.right.results[0]!.result.additionalReasonCodes = ["CHECK_CONFIG_CHANGED"];
    expect(reconciliationReportSchema.safeParse(changed).success).toBe(false);

    const divergent = report();
    divergent.sources.right.ancestry = "target-not-descendant";
    expect(reconciliationReportSchema.safeParse(divergent).success).toBe(false);
  });

  test.each(["commit", "fingerprint", "name", "outcome"] as const)(
    "rejects a claimed match with a mismatched receipt %s",
    (field) => {
      const draft = report();
      const receipt = matchedReceipt(draft);
      switch (field) {
        case "commit": {
          const previous = draft.sources.left.sourceCheckout.head;
          receipt.startCheckout.head = previous;
          receipt.endCheckout.head = previous;
          break;
        }
        case "fingerprint":
          receipt.checkConfigFingerprint = "2".repeat(64);
          break;
        case "name":
          receipt.namedCheck = "lint";
          break;
        case "outcome":
          receipt.outcome = { status: "failed", exitCode: 1 };
          break;
      }
      expect(reconciliationReportSchema.safeParse(draft).success).toBe(false);
    },
  );

  test("keeps failed runs and missing receipts visible without a matched pass", () => {
    const draft = report();
    const receipt = matchedReceipt(draft);
    draft.receivingAttempt = {
      reasonCode: "NO_VALID_PASS",
      receipt: { ...receipt, outcome: { status: "failed", exitCode: 1 } },
    };
    expect(reconciliationReportSchema.parse(draft).receivingAttempt?.reasonCode).toBe("NO_VALID_PASS");

    draft.receivingAttempt = { reasonCode: "EVIDENCE_MISSING", receiptId: "missing-id" };
    expect(reconciliationReportSchema.parse(draft).receivingAttempt).toEqual(draft.receivingAttempt);
  });

  test("accepts incomplete inspection with no actionable groups", () => {
    const draft = report();
    draft.targetCheckout = { head: null, worktreeState: "unknown" };
    draft.inspection = "incomplete";
    expect(reconciliationReportSchema.safeParse(draft).success).toBe(false);

    draft.checkGroups = [];
    draft.receivingAttempt = { reasonCode: "INSPECTION_FAILED", receipt: matchedReceipt(draft) };
    for (const source of Object.values(draft.sources)) {
      source.ancestry = "inspection-failed";
      source.results = source.results.map((row) => row.result.supportingEvidenceIds.length
        ? { ...row, result: { ...row.result, status: "unverified", reasonCode: "INSPECTION_FAILED" } }
        : row);
    }
    expect(reconciliationReportSchema.safeParse(draft).success).toBe(true);
  });
});
