import {
  STATUS_BY_REASON, type Checkpoint, type Claim, type ClaimResult, type Evidence, type FileEvidence,
  type ReasonCode, type ReportCheckout, type TestEvidence,
} from "@agentmesh/contracts";

export type EvidenceLookup = Evidence | "missing" | "unsupported";

export type VerificationContext = {
  ancestry: "same" | "descendant" | "target-not-descendant" | "source-unavailable" | "history-incomplete" | "inspection-failed";
  target: ReportCheckout;
  files: ReadonlyMap<string, { kind: "file"; blob: string; mode: string; pathDirty: boolean } |
    { kind: "missing" | "unsupported"; pathDirty: boolean }>;
  evidence: ReadonlyMap<string, EvidenceLookup>;
  checkFingerprints: ReadonlyMap<string, string> | null;
};

const nextActions: Partial<Record<ReasonCode, string>> = {
  EVIDENCE_MISSING: "Provide a local receipt or recapture the evidence.",
  EVIDENCE_MISMATCH: "Link local evidence that matches the claim and source checkout.",
  EVIDENCE_UNSUPPORTED: "Capture supported evidence in a clean source checkout.",
  SOURCE_UNAVAILABLE: "Use a checkout with the source commit available.",
  INSPECTION_FAILED: "Inspect the checkout or configuration and verify again.",
  TARGET_NOT_DESCENDANT: "Check the intended branch before carrying the claim forward.",
  PATH_CHANGED: "Inspect the affected path and recapture its evidence.",
  TEST_COMMIT_CHANGED: "Rerun the approved named check on the receiving checkout.",
  CHECKOUT_DIRTY: "Use a clean checkout before rerunning the approved named check.",
  CHECK_CONFIG_CHANGED: "Review the check configuration and rerun the approved named check.",
  NO_VALID_PASS: "Record an observed passing run on a clean checkout.",
  SNAPSHOT_CHANGED: "Repeat the approved check with a stable checkout.",
};

function result(claim: Claim, reasonCode: ReasonCode, ids: string[] = [], extra: ReasonCode[] = []): ClaimResult {
  const nextAction = nextActions[reasonCode];
  return {
    claimId: claim.id, kind: claim.kind, text: claim.text, reasonCode,
    status: STATUS_BY_REASON[reasonCode], supportingEvidenceIds: [...new Set(ids)],
    ...(extra.length ? { additionalReasonCodes: extra } : {}),
    ...(nextAction ? { nextAction } : {}),
  };
}

function evidenceGap(ctx: VerificationContext, claim: Claim, found: Evidence[]): ReasonCode {
  if (claim.evidenceIds.some((id) => ctx.evidence.get(id) === "unsupported")) return "EVIDENCE_UNSUPPORTED";
  return found.length === 0 ? "EVIDENCE_MISSING" : "EVIDENCE_MISMATCH";
}

function checkoutIssue(ctx: VerificationContext): ReasonCode | undefined {
  if (ctx.ancestry === "source-unavailable") return "SOURCE_UNAVAILABLE";
  if (ctx.ancestry === "inspection-failed" || ctx.ancestry === "history-incomplete" || ctx.target.head === null) {
    return "INSPECTION_FAILED";
  }
  if (ctx.ancestry === "target-not-descendant") return "TARGET_NOT_DESCENDANT";
}

function fileResult(
  claim: Extract<Claim, { kind: "file-unchanged" }>,
  head: string,
  found: Evidence[],
  ctx: VerificationContext,
): ClaimResult {
  const pairs: FileEvidence[] = [];
  for (const path of new Set(claim.paths)) {
    const matches = found.filter((item): item is FileEvidence =>
      item.kind === "file" && item.path === path && item.sourceHead === head);
    const file = matches.find((item) => !item.pathDirty);
    if (!file) {
      const gap = matches.length ? "EVIDENCE_UNSUPPORTED" : evidenceGap(ctx, claim, found);
      return result(claim, gap, pairs.map((item) => item.id));
    }
    pairs.push(file);
  }
  const ids = pairs.map((file) => file.id);
  const issue = checkoutIssue(ctx);
  if (issue) return result(claim, issue, ids);
  let changed = false;
  for (const source of pairs) {
    const target = ctx.files.get(source.path);
    if (!target) return result(claim, "INSPECTION_FAILED", ids);
    if (target.kind === "unsupported") return result(claim, "EVIDENCE_UNSUPPORTED", ids);
    changed ||= target.kind === "missing" || target.pathDirty ||
      (target.kind === "file" && (target.blob !== source.blob || target.mode !== source.mode));
  }
  return result(claim, changed ? "PATH_CHANGED" : "FILE_UNCHANGED", ids);
}

function runIssue(item: TestEvidence): ReasonCode | undefined {
  if (item.outcome.status !== "passed") return "NO_VALID_PASS";
  if (item.endCheckout.head !== item.startCheckout.head || item.endCheckout.branch !== item.startCheckout.branch ||
      item.startCheckout.worktreeState !== item.endCheckout.worktreeState) return "SNAPSHOT_CHANGED";
  if (item.startCheckout.worktreeState !== "clean") return "NO_VALID_PASS";
}

function testResult(
  claim: Extract<Claim, { kind: "test-passed" }>,
  head: string,
  found: Evidence[],
  ctx: VerificationContext,
): ClaimResult {
  const matches = found.filter((item): item is TestEvidence =>
    item.kind === "test-run" && item.namedCheck === claim.namedCheck && item.startCheckout.head === head);
  const first = matches[0];
  if (!first) return result(claim, evidenceGap(ctx, claim, found));

  const valid = matches.filter((item) => !runIssue(item));
  const candidate = valid[0];
  if (!candidate) return result(claim, runIssue(first) ?? "NO_VALID_PASS", [first.id]);
  const issue = checkoutIssue(ctx);
  if (issue) return result(claim, issue, [candidate.id]);
  const fingerprint = ctx.checkFingerprints?.get(claim.namedCheck);
  const run = valid.find((item) => item.checkConfigFingerprint === fingerprint) ?? candidate;
  const stale: ReasonCode[] = [];
  if (ctx.target.head !== run.startCheckout.head) stale.push("TEST_COMMIT_CHANGED");
  if (ctx.target.worktreeState === "dirty") stale.push("CHECKOUT_DIRTY");
  if (ctx.checkFingerprints !== null && fingerprint !== run.checkConfigFingerprint) stale.push("CHECK_CONFIG_CHANGED");
  const [primary, ...extra] = stale;
  if (primary) return result(claim, primary, [run.id], extra);
  if (ctx.checkFingerprints === null || ctx.target.worktreeState === "unknown") return result(claim, "INSPECTION_FAILED", [run.id]);
  return result(claim, "TEST_PASS_MATCHED", [run.id]);
}

export function verifyClaims(checkpoint: Checkpoint, ctx: VerificationContext): ClaimResult[] {
  return checkpoint.claims.map((claim) => {
    if (claim.kind === "workflow") {
      return result(claim, claim.workflowState === "pending" ? "DECLARED_PENDING" : "HISTORY_ONLY");
    }
    if (claim.kind === "assertion") {
      return result(claim, claim.evidenceIds.length ? "EVIDENCE_UNSUPPORTED" : "EVIDENCE_MISSING");
    }
    const found = claim.evidenceIds.flatMap((id) => {
      const item = ctx.evidence.get(id);
      return item && typeof item !== "string" ? [item] : [];
    });
    return claim.kind === "file-unchanged"
      ? fileResult(claim, checkpoint.sourceCheckout.head, found, ctx)
      : testResult(claim, checkpoint.sourceCheckout.head, found, ctx);
  });
}
