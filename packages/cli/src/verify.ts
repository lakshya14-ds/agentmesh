import { verifyClaims, type VerificationContext, type EvidenceLookup } from "@agentmesh/core";
import { SCHEMA_VERSION, verifyReportSchema, type Checkpoint, type ReportCheckout } from "@agentmesh/contracts";
import { ZodError } from "zod";
import { checkFingerprint } from "./capture.js";
import type { GitRepository } from "./git.js";
import { InputError, hasCode, type LocalStore } from "./store.js";

export function reportText(value: string): string {
  return value
    .replace(/\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*)(\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/g, "$1$2[redacted]")
    .replace(/(^|[\s"'=(])(?:[A-Za-z]:[\\/]|\\\\|\/(?!\/))[^\s"'<>|,;]+/gm, "$1[local path]")
    .trim().slice(0, 8_000);
}

export async function readClaimEvidence(store: LocalStore, checkpoint: Checkpoint) {
  const evidence = new Map<string, EvidenceLookup>();
  for (const id of new Set(checkpoint.claims.flatMap((claim) => claim.evidenceIds))) {
    evidence.set(id, await store.readEvidence(id));
  }

  return evidence;
}

export async function readFingerprints(store: LocalStore) {
  try {
    return new Map([...await store.checks()].map(([name, config]) => [name, checkFingerprint(config)]));
  } catch (error) {
    if (hasCode(error, "ENOENT")) return new Map<string, string>();
    if (error instanceof InputError || error instanceof ZodError) return null;
    throw error;
  }
}

export async function verifyCheckpoint(repo: GitRepository, store: LocalStore, id: string) {
  const checkpoint = await store.readCheckpoint(id);
  const paths = checkpoint.claims.flatMap((claim) => claim.kind === "file-unchanged" ? claim.paths : []);
  const evidence = await readClaimEvidence(store, checkpoint);
  let target: ReportCheckout = { head: null, worktreeState: "unknown" };
  let ancestry: VerificationContext["ancestry"] = "inspection-failed";
  let files: VerificationContext["files"] = new Map();
  try {
    const snapshot = await repo.snapshot(paths);
    target = snapshot.checkout;
    files = new Map(snapshot.files.map((file) => [file.path, file]));
    ancestry = await repo.compare(checkpoint.sourceCheckout.head, target.head);
  } catch {
    // Preserve local workflow and evidence-gap results if Git cannot establish the relationship.
  }

  const checkFingerprints = await readFingerprints(store);
  const results = verifyClaims(checkpoint, { target, ancestry, files, evidence, checkFingerprints });
  const report = verifyReportSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    checkpointId: checkpoint.id,
    generatedAt: new Date().toISOString(),
    task: { title: reportText(checkpoint.task.title), goal: reportText(checkpoint.task.goal) },
    sourceCheckout: checkpoint.sourceCheckout,
    targetCheckout: target,
    verifierVersion: "0.1.0",
    providerMode: "none",
    results: results.map((item) => ({ ...item, text: reportText(item.text) })),
  });
  return { report, inspectionFailed: ancestry === "inspection-failed" };
}
