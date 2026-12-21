import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  CONTRIBUTION_RECEIPT_VERSION, SCHEMA_VERSION, checkpointInputSchema, checkpointSchema,
  contributionCheckReceiptSchema, contributionSessionSchema, gitObjectIdSchema, namedCheckSchema, testEvidenceSchema,
  type ContributionCheckReceipt, type ContributionSession, type TestEvidence,
} from "@agentmesh/contracts";
import type { GitRepository } from "./git.js";
import { InputError, type CheckDefinition, type LocalStore } from "./store.js";

export async function captureCheckpoint(repo: GitRepository, store: LocalStore, draft: unknown) {
  const input = checkpointInputSchema.parse(draft);
  const paths = input.claims.flatMap((claim) => claim.kind === "file-unchanged" ? claim.paths : []);
  const snapshot = await repo.snapshot(paths);
  const idsByPath = new Map<string, string>();
  for (const file of snapshot.files) {
    if (file.kind !== "file") continue;
    const id = randomUUID();
    await store.saveEvidence({
      schemaVersion: SCHEMA_VERSION, kind: "file", id, sourceHead: snapshot.checkout.head,
      path: file.path, blob: file.blob, mode: file.mode, pathDirty: file.pathDirty,
    });
    idsByPath.set(file.path, id);
  }
  const checkpoint = checkpointSchema.parse({
    ...input,
    claims: input.claims.map((claim) => {
      if (claim.kind !== "file-unchanged") return claim;
      const newIds = claim.paths.flatMap((path) => {
        const id = idsByPath.get(path);
        return id ? [id] : [];
      });
      return { ...claim, evidenceIds: [...new Set([...claim.evidenceIds, ...newIds])] };
    }),
    schemaVersion: SCHEMA_VERSION,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    sourceCheckout: snapshot.checkout,
  });
  await store.saveCheckpoint(checkpoint);
  return checkpoint;
}

export function checkFingerprint(definition: CheckDefinition): string {
  const { command, args, timeoutMs } = definition;
  return createHash("sha256").update(JSON.stringify({ command, args, timeoutMs })).digest("hex");
}

export function runCheck(root: string, { command, args, timeoutMs }: CheckDefinition, env?: NodeJS.ProcessEnv) {
  return new Promise<{ outcome: TestEvidence["outcome"]; output: string }>((resolve) => {
    const maxBytes = 64 * 1024;
    const chunks: Buffer[] = [];
    let bytes = 0;
    let truncated = false;
    let timedOut = false;
    const child = spawn(command === "node" ? process.execPath : command, args, {
      cwd: root, env, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    });
    const collect = (chunk: Buffer) => {
      const part = chunk.subarray(0, maxBytes - bytes);
      if (part.length) chunks.push(part);
      bytes += part.length;
      truncated ||= part.length !== chunk.length;
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      child.stdout.destroy();
      child.stderr.destroy();
    }, timeoutMs);
    const finish = (outcome: TestEvidence["outcome"]) => {
      clearTimeout(timer);
      resolve({ outcome, output: Buffer.concat(chunks).toString("utf8") + (truncated ? "\n[local output truncated]\n" : "") });
    };
    child.once("error", (error: NodeJS.ErrnoException) => {
      collect(Buffer.from(`Could not start the named check (${error.code ?? "unknown error"})\n`));
      finish({ status: "spawn-error", exitCode: null });
    });
    child.once("close", (code) => {
      if (timedOut) return finish({ status: "timed-out", exitCode: null });
      if (code === null) return finish({ status: "interrupted", exitCode: null });
      finish(code === 0 ? { status: "passed", exitCode: 0 } : { status: "failed", exitCode: code });
    });
  });
}

export type CheckGuard = { expectHead?: string; expectConfig?: string };

export async function captureCheck(repo: GitRepository, store: LocalStore, name: string,
  guard: CheckGuard = {},
): Promise<TestEvidence> {
  const namedCheck = namedCheckSchema.parse(name);
  if ((guard.expectHead === undefined) !== (guard.expectConfig === undefined)) {
    throw new InputError("GUARD_INCOMPLETE: supply both --expect-head and --expect-config.");
  }
  if (guard.expectHead !== undefined) {
    gitObjectIdSchema.parse(guard.expectHead);
    testEvidenceSchema.shape.checkConfigFingerprint.parse(guard.expectConfig);
  }
  const definition = (await store.checks()).get(namedCheck);
  // Observe HEAD after all asynchronous configuration reads, immediately before the guarded run.
  const start = await repo.snapshot();
  if (guard.expectHead !== undefined) {
    if (start.checkout.head !== guard.expectHead) throw new InputError("TEST_COMMIT_CHANGED");
    if (start.checkout.worktreeState !== "clean") throw new InputError("CHECKOUT_DIRTY");
    if (!definition || checkFingerprint(definition) !== guard.expectConfig) throw new InputError("CHECK_CONFIG_CHANGED");
  }
  if (!definition) throw new InputError("Unknown named check. Configure it in local .agentmesh/checks.json.");
  const { outcome, output } = await runCheck(repo.root, definition);
  let endCheckout: TestEvidence["endCheckout"];
  try {
    endCheckout = (await repo.snapshot()).checkout;
  } catch {
    endCheckout = { head: null, worktreeState: "unknown" };
  }
  const id = randomUUID();
  const evidence: TestEvidence = {
    id, schemaVersion: SCHEMA_VERSION, kind: "test-run", namedCheck,
    checkConfigFingerprint: checkFingerprint(definition),
    startCheckout: start.checkout, endCheckout, outcome, observedAt: new Date().toISOString(),
    localLogRef: await store.writeLog(id, output),
  };
  await store.saveEvidence(evidence);
  return evidence;
}

function contributionCheckReceipt(session: ContributionSession, evidence: TestEvidence): ContributionCheckReceipt {
  const { id, namedCheck, checkConfigFingerprint, startCheckout, endCheckout, outcome, observedAt } = evidence;
  return contributionCheckReceiptSchema.parse({
    ...session, receiptId: id, namedCheck, checkConfigFingerprint, startCheckout, endCheckout, outcome, observedAt,
  });
}

export async function captureContributionCheck(
  repo: GitRepository, store: LocalStore, session: ContributionSession, name: string, guard: CheckGuard = {},
): Promise<ContributionCheckReceipt> {
  const scope = contributionSessionSchema.parse(session);
  const evidence = await captureCheck(repo, store, name, guard);
  await store.saveContributionCheckBinding({
    ...scope, schemaVersion: CONTRIBUTION_RECEIPT_VERSION, receiptId: evidence.id,
  });
  return contributionCheckReceipt(scope, evidence);
}

export async function readContributionCheckReceipt(
  store: LocalStore, session: ContributionSession, receiptId: string,
): Promise<ContributionCheckReceipt> {
  const scope = contributionSessionSchema.parse(session);
  const binding = await store.readContributionCheckBinding(receiptId);
  if (binding === "missing") throw new InputError("CHECK_SESSION_UNBOUND: this receipt has no task-session binding.");
  if (binding === "unsupported") throw new InputError("CHECK_BINDING_INVALID: the local binding is malformed.");
  if (binding.taskId !== scope.taskId || binding.sessionId !== scope.sessionId) {
    throw new InputError("CHECK_SESSION_MISMATCH: this receipt belongs to another task session.");
  }
  const evidence = await store.readEvidence(receiptId);
  if (typeof evidence === "string" || evidence.kind !== "test-run") {
    throw new InputError("CHECK_EVIDENCE_UNAVAILABLE: the binding needs an observed local named-check receipt.");
  }
  return contributionCheckReceipt(scope, evidence);
}
