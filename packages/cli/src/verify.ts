import { verifyClaims, type VerificationContext, type EvidenceLookup } from "@agentmesh/core";
import { SCHEMA_VERSION, verifyReportSchema, type ReportCheckout } from "@agentmesh/contracts";
import { ZodError } from "zod";
import { checkFingerprint } from "./capture.js";
import type { GitRepository } from "./git.js";
import { InputError, hasCode, type LocalStore } from "./store.js";

function reportText(value: string): string {
  return value
    .replace(/\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*)(\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/g, "$1$2[redacted]")
    .replace(/(^|[\s"'=(])(?:[A-Za-z]:[\\/]|\\\\|\/(?!\/))[^\s"'<>|,;]+/gm, "$1[local path]")
    .trim().slice(0, 8_000);
}

export async function verifyCheckpoint(repo: GitRepository, store: LocalStore, id: string) {
  const checkpoint = await store.readCheckpoint(id);
  const paths = checkpoint.claims.flatMap((claim) => claim.kind === "file-unchanged" ? claim.paths : []);
  const evidence = new Map<string, EvidenceLookup>();
  for (const id of new Set(checkpoint.claims.flatMap((claim) => claim.evidenceIds))) {
    evidence.set(id, await store.readEvidence(id));
  }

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

  let checkFingerprints: VerificationContext["checkFingerprints"];
  try {
    checkFingerprints = new Map([...await store.checks()].map(([name, config]) => [name, checkFingerprint(config)]));
  } catch (error) {
    if (hasCode(error, "ENOENT")) checkFingerprints = new Map();
    else if (error instanceof InputError || error instanceof ZodError) checkFingerprints = null;
    else throw error;
  }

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
