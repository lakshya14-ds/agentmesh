import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reconciliationReportSchema, testEvidenceSchema } from "@agentmesh/contracts";
import { groupChecks, receivingAttempt } from "../src/index.js";

function fixture() {
  const path = new URL("../../contracts/fixtures/reconciliation/v1/report.valid.json", import.meta.url);
  const report = reconciliationReportSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  const attempt = report.receivingAttempt;
  if (!attempt || !("receipt" in attempt)) throw new Error("Expected a receiving receipt");
  const receipt = testEvidenceSchema.parse({ ...attempt.receipt, schemaVersion: 1, kind: "test-run", localLogRef: "logs/test" });
  const definitions = new Map([["unit", receipt.checkConfigFingerprint], ["lint", "2".repeat(64)]]);
  return { report, receipt, definitions };
}

describe("reconciliation evidence", () => {
  it("keeps distinct check groups and links a passing receipt only to its own group", () => {
    const { report, receipt, definitions } = fixture();
    const row = report.sources.right.results.find(row => row.namedCheck === "unit")!;
    row.namedCheck = "lint";
    report.checkGroups = groupChecks(report.sources, definitions);
    expect(report.checkGroups.map(g => [g.namedCheck, g.members.length])).toEqual([["unit", 1], ["lint", 1]]);
    const matched = receivingAttempt(receipt.id, receipt, report, definitions);
    expect(matched.reasonCode).toBe("TEST_PASS_MATCHED");
    expect(reconciliationReportSchema.safeParse({ ...report, receivingAttempt: matched }).success).toBe(true);
    report.checkGroups = report.checkGroups.filter(g => g.namedCheck === "lint");
    expect(receivingAttempt(receipt.id, receipt, report, definitions).reasonCode).toBe("EVIDENCE_MISMATCH");
  });

  it("rejects a previous commit, changed definition, incomplete inspection and timeout", () => {
    const { report, receipt, definitions } = fixture();
    const reason = () => receivingAttempt(receipt.id, receipt, report, definitions).reasonCode;
    report.targetCheckout.head = report.sources.left.sourceCheckout.head;
    expect(reason()).toBe("TEST_COMMIT_CHANGED");
    report.targetCheckout.head = receipt.startCheckout.head;
    definitions.delete("unit");
    expect(reason()).toBe("CHECK_CONFIG_CHANGED");
    report.inspection = "incomplete";
    expect(reason()).toBe("INSPECTION_FAILED");
    receipt.outcome = { status: "timed-out", exitCode: null };
    expect(reason()).toBe("NO_VALID_PASS");
  });

  it("preserves an unresolved receipt ID", () => {
    const { report, definitions } = fixture();
    for (const [lookup, reasonCode] of [["missing", "EVIDENCE_MISSING"], ["unsupported", "EVIDENCE_UNSUPPORTED"]] as const) {
      expect(receivingAttempt("absent", lookup, report, definitions)).toEqual({ receiptId: "absent", reasonCode });
    }
  });
});
