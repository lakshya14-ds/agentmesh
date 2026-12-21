import { randomUUID } from "node:crypto";
import { link, mkdir, open, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  CONTRIBUTION_RECEIPT_VERSION,
  MAX_CONTRIBUTION_RECEIPT_BYTES,
  contributionCheckReceiptSchema,
  contributionReceiptSchema,
  contributionRecordSchema,
  contributionReviewActionSchema,
  contributionSessionSchema,
  gitObjectIdSchema,
  recordIdSchema,
  repoPathSchema,
  type ContributionCheckReceipt,
  type ContributionRecord,
  type ContributionSession,
} from "@agentmesh/contracts";
import { captureContributionCheck, readContributionCheckReceipt, type CheckGuard } from "./capture.js";
import type { ContributionHandlers } from "./contribution-commands.js";
import type { GitRepository } from "./git.js";
import { InputError, hasCode, readJson, type LocalStore } from "./store.js";

type Workspace = { repo: GitRepository; store: LocalStore };

const SESSION_DIRECTORY = "contribution-sessions";
const RECORDS_DIRECTORY = "contribution-records";

// Mirrors the text/task shapes in contracts shared.ts and checkpoint.ts, which
// the package index does not re-export. Kept local so the shared contract
// stays untouched.
const textSchema = z.string().min(1).refine((value) => value.trim().length > 0, "Expected non-blank text");
const taskSchema = z.strictObject({ title: textSchema, goal: textSchema });

const sessionFileSchema = contributionSessionSchema.extend({
  task: taskSchema,
  createdAt: z.iso.datetime(),
});

type SessionFile = z.infer<typeof sessionFileSchema>;

function stateDirectory(root: string): string {
  return join(root, ".agentmesh");
}

async function publishNewFile(path: string, data: string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  const file = await open(temp, "wx", 0o600);
  try {
    try {
      await file.writeFile(data, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      await link(temp, path);
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
      throw new InputError("A record with this ID already exists.");
    }
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

function jsonBytes(data: unknown, limit: number, label: string): string {
  const contents = `${JSON.stringify(data, null, 2)}\n`;
  if (Buffer.byteLength(contents) > limit) throw new InputError(`${label} exceeds the portable size limit`);
  return contents;
}

async function readSession(repo: GitRepository, taskId: string): Promise<SessionFile> {
  recordIdSchema.parse(taskId);
  const path = join(stateDirectory(repo.root), SESSION_DIRECTORY, `${taskId}.json`);
  let raw: unknown;
  try {
    raw = await readJson(path);
  } catch (error) {
    if (hasCode(error, "ENOENT")) {
      throw new InputError("CONTRIBUTION_UNKNOWN_TASK: run `contribution begin` for this task first.");
    }
    throw error;
  }
  const parsed = sessionFileSchema.safeParse(raw);
  if (!parsed.success || parsed.data.taskId !== taskId) {
    throw new InputError("CONTRIBUTION_SESSION_INVALID: the stored task session is malformed.");
  }
  return parsed.data;
}

async function appendRecord(repo: GitRepository, session: ContributionSession, record: ContributionRecord): Promise<void> {
  contributionRecordSchema.parse(record);
  if (record.role === "implement" || record.role === "review" || record.role === "check-run") {
    const directory = join(stateDirectory(repo.root), RECORDS_DIRECTORY, session.taskId);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await publishNewFile(join(directory, `${record.id}.json`), jsonBytes(record, MAX_CONTRIBUTION_RECEIPT_BYTES, "Contribution record"));
    return;
  }
  throw new InputError("Unknown contribution role.");
}

async function readRecords(repo: GitRepository, session: ContributionSession): Promise<ContributionRecord[]> {
  const directory = join(stateDirectory(repo.root), RECORDS_DIRECTORY, session.taskId);
  let names: string[];
  try {
    names = await readdir(directory);
  } catch (error) {
    if (hasCode(error, "ENOENT")) return [];
    throw error;
  }
  const records: ContributionRecord[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const parsed = contributionRecordSchema.safeParse(
      await readJson(join(directory, name)),
    );
    if (!parsed.success || parsed.data.id !== name.slice(0, -".json".length)) continue;
    records.push(parsed.data);
  }
  return records.sort((a, b) =>
    a.recordedAt < b.recordedAt ? -1 : a.recordedAt > b.recordedAt ? 1 : a.id < b.id ? -1 : 1,
  );
}

function scopeOf(session: SessionFile): ContributionSession {
  return contributionSessionSchema.parse({ taskId: session.taskId, sessionId: session.sessionId });
}

function requireRole(role: string, expected: "implement" | "review" | "check-run"): void {
  if (role !== expected) throw new InputError(`This command records the ${expected} role, not ${role || "an empty role"}.`);
}

const UNKNOWN_REASONS: Record<string, string> = {
  RANGE_UNAVAILABLE: "the Git range could not be read",
  RANGE_NOT_LINEAR: "the range is not a linear descendant path",
  RANGE_MIXED_AUTHORS: "the range mixes Git author metadata",
  RANGE_EMPTY: "the range holds no edits",
  CHECKOUT_CHANGED: "the checkout moved during inspection",
  CHECKOUT_DIRTY: "the checkout is dirty",
  PATH_SCOPE_MISMATCH: "the declared paths do not match the observed changes",
};

function shortHead(head: string | null): string {
  return head === null ? "unknown" : head.slice(0, 8);
}

function renderMarkdown(
  taskId: string,
  task: { title: string; goal: string },
  sessionId: string,
  exportedAt: string,
  records: ContributionRecord[],
  receipts: ContributionCheckReceipt[],
  checkpointIds: string[],
  currentHead: string | null,
  currentState: string,
): string {
  const byId = new Map(receipts.map((receipt) => [receipt.receiptId, receipt]));
  const lines = [
    `# Contribution receipt - ${taskId}`,
    ``,
    `Task: ${task.title} - ${task.goal}`,
    `Session: ${sessionId} (local; fixture labels below are automated declarations, not observed agents)`,
    `Exported: ${exportedAt}`,
    `Current checkout at export: ${shortHead(currentHead)} (${currentState}; meaning on any other checkout comes from verify/reconcile)`,
    ``,
    `## Implement`,
  ];
  const edits = records.filter((record) => record.role === "implement");
  if (!edits.length) lines.push(`No implement records.`);
  for (const record of edits) {
    if (record.role !== "implement") continue;
    lines.push(
      `- ${record.tool} edited ${record.repoPaths.length} path(s) ${shortHead(record.baseHead)} -> ${shortHead(record.head)}: ${record.repoPaths.join(", ") || "(no paths declared)"}`,
    );
    if (record.attribution === "declared") {
      lines.push(`  Attribution: ${record.tool} (declared by operator, Git-confirmed clean single-writer range).`);
    } else {
      const reason = UNKNOWN_REASONS[record.gitObservation.reason] ?? record.gitObservation.reason;
      const extra = record.singleWriterDeclared ? "" : "; the operator did not declare a single writer";
      lines.push(`  Attribution: Unknown — ${reason}${extra}.`);
      if (record.gitObservation.changedPaths.length) {
        lines.push(`  Observed changes kept: ${record.gitObservation.changedPaths.join(", ")} (${record.gitObservation.commitCount ?? 0} commit(s)).`);
      }
    }
  }
  lines.push(``, `## Review`);
  const reviews = records.filter((record) => record.role === "review");
  if (!reviews.length) lines.push(`No review records.`);
  for (const record of reviews) {
    if (record.role !== "review") continue;
    lines.push(`- ${record.tool} ${record.reviewAction} at ${shortHead(record.atHead)} (declared action at a pinned checkout; no code proof).`);
  }
  lines.push(``, `## Checks`);
  const checks = records.filter((record) => record.role === "check-run");
  if (!checks.length) lines.push(`No check records.`);
  for (const record of checks) {
    if (record.role !== "check-run") continue;
    const receipt = byId.get(record.receiptId);
    if (!receipt) {
      lines.push(`- ${record.tool}: receipt ${record.receiptId} is unlinked (binding broken; see export error).`);
      continue;
    }
    const stale = receipt.startCheckout.head !== currentHead || receipt.endCheckout.head !== currentHead;
    lines.push(
      `- ${record.tool} ran ${receipt.namedCheck}: ${receipt.outcome.status} (receipt ${receipt.receiptId}) at ${shortHead(receipt.startCheckout.head)}.`,
    );
    lines.push(
      stale
        ? `  Stale at export: the checkout moved to ${shortHead(currentHead)} — keep the recorded outcome as history and rerun on the receiving checkout, then confirm with verify.`
        : `  Matches the export-time checkout; confirm current applicability with verify/reconcile.`,
    );
  }
  lines.push(``, `## Checkpoints`);
  if (!checkpointIds.length) lines.push(`No linked checkpoints.`);
  for (const id of checkpointIds) lines.push(`- ${id}`);
  lines.push(
    ``,
    `Note: tool labels are operator declarations. A Git author name alone never identifies the tool.`,
    `What each receipt establishes on a checkout is decided by the existing verifier, not by this file.`,
  );
  return `${lines.join("\n")}\n`;
}

export const contributionHandlers: ContributionHandlers = {
  async begin({ repo }: Workspace, options): Promise<string> {
    recordIdSchema.parse(options.task);
    const task = taskSchema.parse({ title: options.title, goal: options.goal });
    const directory = join(stateDirectory(repo.root), SESSION_DIRECTORY);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, `${options.task}.json`);
    try {
      await readJson(path);
      throw new InputError("CONTRIBUTION_SESSION_EXISTS: this task already has a local session.");
    } catch (error) {
      if (error instanceof InputError && /CONTRIBUTION_SESSION_EXISTS/.test(error.message)) throw error;
      if (!hasCode(error, "ENOENT")) throw error;
    }
    const session: SessionFile = {
      taskId: options.task,
      sessionId: randomUUID(),
      task,
      createdAt: new Date().toISOString(),
    };
    sessionFileSchema.parse(session);
    await publishNewFile(path, jsonBytes(session, MAX_CONTRIBUTION_RECEIPT_BYTES, "Contribution session"));
    return session.sessionId;
  },

  async recordEdit({ repo }: Workspace, options): Promise<string> {
    requireRole(options.role, "implement");
    const tool = textSchema.parse(options.tool);
    const base = gitObjectIdSchema.parse(options.base);
    const head = gitObjectIdSchema.parse(options.head);
    const scope = [...new Set((options.paths ?? []).map((path) => repoPathSchema.parse(path)))];
    const session = await readSession(repo, options.task);
    const observation = await repo.inspectContributionRange(base, head, scope);
    const singleWriterDeclared = options.singleWriter === true;
    const attribution = observation.reason === "RANGE_CONFIRMED" && singleWriterDeclared ? "declared" : "Unknown";
    const record: ContributionRecord = contributionRecordSchema.parse({
      id: randomUUID(),
      role: "implement",
      tool,
      declaredBy: "operator",
      recordedAt: new Date().toISOString(),
      baseHead: base,
      head,
      repoPaths: scope,
      singleWriterDeclared,
      gitObservation: observation,
      attribution,
    });
    await appendRecord(repo, session, record);
    return record.id;
  },

  async recordReview({ repo }: Workspace, options): Promise<string> {
    requireRole(options.role, "review");
    const tool = textSchema.parse(options.tool);
    const at = gitObjectIdSchema.parse(options.at);
    const action = contributionReviewActionSchema.parse(options.action);
    const session = await readSession(repo, options.task);
    const snapshot = await repo.snapshot();
    if (snapshot.checkout.head !== at) {
      throw new InputError("REVIEW_CHECKOUT_MISMATCH: switch to the declared checkout before recording the review.");
    }
    const record: ContributionRecord = contributionRecordSchema.parse({
      id: randomUUID(),
      role: "review",
      tool,
      declaredBy: "operator",
      recordedAt: new Date().toISOString(),
      atHead: at,
      reviewAction: action,
    });
    await appendRecord(repo, session, record);
    return record.id;
  },

  async runCheck({ repo, store }: Workspace, options): Promise<ContributionCheckReceipt> {
    requireRole(options.role, "check-run");
    textSchema.parse(options.tool);
    const session = await readSession(repo, options.task);
    const guard: CheckGuard = {};
    if (options.expectHead !== undefined) guard.expectHead = options.expectHead;
    if (options.expectConfig !== undefined) guard.expectConfig = options.expectConfig;
    const receipt = await captureContributionCheck(repo, store, scopeOf(session), options.name, guard);
    const record: ContributionRecord = contributionRecordSchema.parse({
      id: randomUUID(),
      role: "check-run",
      tool: textSchema.parse(options.tool),
      declaredBy: "operator",
      recordedAt: new Date().toISOString(),
      receiptId: receipt.receiptId,
    });
    await appendRecord(repo, session, record);
    return receipt;
  },

  async exportReceipt({ repo, store }: Workspace, options): Promise<void> {
    recordIdSchema.parse(options.task);
    const session = await readSession(repo, options.task);
    const records = await readRecords(repo, session);
    const receipts: ContributionCheckReceipt[] = [];
    for (const record of records) {
      if (record.role !== "check-run") continue;
      try {
        receipts.push(await readContributionCheckReceipt(store, scopeOf(session), record.receiptId));
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Unknown binding error";
        throw new InputError(`CHECK_RECEIPT_UNEXPORTABLE ${record.receiptId}: ${reason}`);
      }
    }
    contributionCheckReceiptSchema.array().parse(receipts);
    const checkpointIds = [...new Set((options.checkpoint ?? []).map((id) => recordIdSchema.parse(id)))];
    for (const id of checkpointIds) {
      await store.readCheckpoint(id);
    }
    const current = await repo.snapshot().catch(() => null);
    const receipt = contributionReceiptSchema.parse({
      taskId: session.taskId,
      sessionId: session.sessionId,
      kind: "contribution-receipt",
      schemaVersion: CONTRIBUTION_RECEIPT_VERSION,
      task: session.task,
      records,
      checkReceipts: receipts,
      checkpointIds,
      exportedAt: new Date().toISOString(),
    });
    const markdown = renderMarkdown(
      session.taskId,
      session.task,
      session.sessionId,
      receipt.exportedAt,
      records,
      receipts,
      checkpointIds,
      current?.checkout.head ?? null,
      current?.checkout.worktreeState ?? "unknown",
    );
    await writeFile(options.out, jsonBytes(receipt, MAX_CONTRIBUTION_RECEIPT_BYTES, "Contribution receipt"), { flag: "wx", mode: 0o600 });
    await writeFile(options.mdOut, markdown, { flag: "wx", mode: 0o600 });
  },
};
