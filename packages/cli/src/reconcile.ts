import { isDeepStrictEqual } from "node:util";
import { relative } from "node:path";
import { reconciliationReportSchema, type Checkpoint, type ReconciliationReport } from "@agentmesh/contracts";
import { groupChecks, receivingAttempt, verifyClaims, type VerificationContext } from "@agentmesh/core";
import { GitRepository } from "./git.js";
import { InputError, LocalStore } from "./store.js";
import { readClaimEvidence, readFingerprints, reportText } from "./verify.js";

export type ReconcileOptions = { leftWorktree?: string; rightWorktree?: string; receipt?: string; out?: string };

function sourceRows(checkpoint: Checkpoint, context: VerificationContext): ReconciliationReport["sources"]["left"] {
  return {
    checkpointId: checkpoint.id, authoringAgent: reportText(checkpoint.authoringAgent),
    task: { title: reportText(checkpoint.task.title), goal: reportText(checkpoint.task.goal) },
    sourceCheckout: checkpoint.sourceCheckout, ancestry: context.ancestry,
    results: verifyClaims(checkpoint, context).map((result, index) => {
      const claim = checkpoint.claims[index];
      return { result: { ...result, text: reportText(result.text) },
        ...(claim?.kind === "test-passed" ? { namedCheck: claim.namedCheck } : {}) };
    }),
  };
}

export async function reconcile(repo: GitRepository, leftId: string, rightId: string, options: ReconcileOptions) {
  const common = await repo.commonDirectory();
  const selected = await Promise.all([options.leftWorktree, options.rightWorktree].map(async path => {
    const source = path === undefined ? repo : await GitRepository.open(path);
    if (relative(common, await source.commonDirectory()) !== "") throw new InputError("UNRELATED_WORKTREE");
    return source;
  }));
  // Establish identity for both selections before opening either local store.
  async function load(source: GitRepository, id: string) {
    if (!await source.permitsLocalState()) throw new InputError("Source state must be ignored and untracked.");
    const store = new LocalStore(source.root);
    const checkpoint = await store.readCheckpoint(id);
    return { checkpoint, evidence: await readClaimEvidence(store, checkpoint) };
  }
  const [left, right] = await Promise.all([load(selected[0]!, leftId), load(selected[1]!, rightId)]);
  const paths = [...left.checkpoint.claims, ...right.checkpoint.claims].flatMap(claim =>
    claim.kind === "file-unchanged" ? claim.paths : []);
  if (!await repo.permitsLocalState()) throw new InputError("Receiving state must be ignored and untracked.");
  const receiver = new LocalStore(repo.root);
  const receipt = options.receipt === undefined ? undefined : await receiver.readEvidence(options.receipt);
  const fingerprints = await readFingerprints(receiver);
  const snapshot = await repo.snapshot(paths).catch(() => null);
  const compare = async (checkpoint: Checkpoint): Promise<VerificationContext["ancestry"]> =>
    snapshot ? repo.compare(checkpoint.sourceCheckout.head, snapshot.checkout.head).catch(() => "inspection-failed" as const)
      : "inspection-failed";
  const [leftAncestry, rightAncestry] = await Promise.all([compare(left.checkpoint), compare(right.checkpoint)]);
  const finalSnapshot = await repo.snapshot(paths).catch(() => null);
  const stable = snapshot !== null && isDeepStrictEqual(snapshot, finalSnapshot);
  const target = stable ? snapshot.checkout : { head: null, worktreeState: "unknown" } as const;
  const configStable = fingerprints !== null && isDeepStrictEqual(fingerprints, await readFingerprints(receiver));
  const context = { target, files: new Map(snapshot?.files.map(file => [file.path, file])),
    checkFingerprints: configStable ? fingerprints : null };
  const sources = {
    left: sourceRows(left.checkpoint, { ...context, evidence: left.evidence, ancestry: stable ? leftAncestry : "inspection-failed" }),
    right: sourceRows(right.checkpoint, { ...context, evidence: right.evidence, ancestry: stable ? rightAncestry : "inspection-failed" }),
  };
  const complete = stable && configStable && ![leftAncestry, rightAncestry].some(a =>
    a === "inspection-failed" || a === "history-incomplete");
  const report: ReconciliationReport = {
    kind: "reconciliation-report", schemaVersion: 1, generatedAt: new Date().toISOString(), verifierVersion: "0.1.0",
    inspection: complete ? "complete" : "incomplete", targetCheckout: target, sources,
    checkGroups: complete && target.worktreeState === "clean" ? groupChecks(sources, fingerprints) : [],
  };
  if (receipt !== undefined && options.receipt !== undefined) {
    report.receivingAttempt = receivingAttempt(options.receipt, receipt, report, fingerprints);
  }
  return reconciliationReportSchema.parse(report);
}
