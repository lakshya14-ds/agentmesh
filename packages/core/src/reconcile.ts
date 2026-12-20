import type { ReconciliationReport } from "@agentmesh/contracts";
import type { EvidenceLookup } from "./index.js";
import { runIssue } from "./run-issue.js";

type Groups = ReconciliationReport["checkGroups"];
type Attempt = NonNullable<ReconciliationReport["receivingAttempt"]>;

export function groupChecks(sources: ReconciliationReport["sources"], fingerprints: ReadonlyMap<string, string>): Groups {
  // Both sources were evaluated by verifyClaims with these definitions at one clean target.
  const groups = new Map<string, Groups[number]>();
  for (const slot of ["left", "right"] as const) {
    const source = sources[slot];
    if (source.ancestry !== "descendant") continue;
    for (const { result, namedCheck } of source.results) {
      if (!namedCheck || result.reasonCode !== "TEST_COMMIT_CHANGED" || result.additionalReasonCodes?.length ||
          !result.supportingEvidenceIds.length) continue;
      const fingerprint = fingerprints.get(namedCheck);
      if (!fingerprint) continue;
      const group = groups.get(namedCheck) ?? { namedCheck, checkConfigFingerprint: fingerprint, members: [] };
      group.members.push({ source: slot, checkpointId: source.checkpointId, claimId: result.claimId });
      groups.set(namedCheck, group);
    }
  }
  return [...groups.values()];
}

export function receivingAttempt(id: string, item: EvidenceLookup, report: Pick<ReconciliationReport,
  "targetCheckout" | "inspection" | "checkGroups">, fingerprints: ReadonlyMap<string, string> | null): Attempt {
  if (item === "missing") return { receiptId: id, reasonCode: "EVIDENCE_MISSING" };
  if (item === "unsupported" || item.kind !== "test-run") return { receiptId: id, reasonCode: "EVIDENCE_UNSUPPORTED" };
  const { namedCheck, checkConfigFingerprint, startCheckout, endCheckout, outcome, observedAt } = item;
  const receipt = { id, namedCheck, checkConfigFingerprint, startCheckout, endCheckout, outcome, observedAt };
  const issue = runIssue(item);
  function reason(): Extract<Attempt, { receipt: unknown }>["reasonCode"] {
    if (issue) return issue;
    if (report.inspection === "incomplete") return "INSPECTION_FAILED";
    if (startCheckout.head !== report.targetCheckout.head) return "TEST_COMMIT_CHANGED";
    if (report.targetCheckout.worktreeState !== "clean") return "CHECKOUT_DIRTY";
    if (fingerprints?.get(namedCheck) !== checkConfigFingerprint) return "CHECK_CONFIG_CHANGED";
    return report.checkGroups.some(group => group.namedCheck === namedCheck &&
      group.checkConfigFingerprint === checkConfigFingerprint) ? "TEST_PASS_MATCHED" : "EVIDENCE_MISMATCH";
  }
  return { receipt, reasonCode: reason() };
}
