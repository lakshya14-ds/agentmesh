import { randomUUID } from "node:crypto";
import { link, mkdir, open, readdir, realpath, unlink } from "node:fs/promises";
import { join, relative } from "node:path";
import { z } from "zod";
import {
  CLI_DEFAULTS,
  CONTRIBUTION_RECEIPT_VERSION,
  MAX_CONTRIBUTION_RECEIPT_BYTES,
  contributionReceiptSchema,
  contributionRecordSchema,
  contributionReviewActionSchema,
  contributionSessionSchema,
  gitObjectIdSchema,
  recordIdSchema,
  repoPathSchema,
  taskSchema,
  textSchema,
  type ContributionCheckReceipt,
  type ContributionEditObservation,
  type ContributionReceipt,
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

const sessionFileSchema = contributionSessionSchema.extend({
  task: taskSchema,
  createdAt: z.iso.datetime(),
});

type SessionFile = z.infer<typeof sessionFileSchema>;

function stateDirectory(root: string): string {
  return join(root, CLI_DEFAULTS.stateDirectory);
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
    await link(temp, path);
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
  const directory = join(stateDirectory(repo.root), RECORDS_DIRECTORY, session.taskId);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await publishNewFile(join(directory, `${record.id}.json`), jsonBytes(record, MAX_CONTRIBUTION_RECEIPT_BYTES, "Contribution record"));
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

/** Resolve the existing AM-25 task binding without creating or updating a session. */
export async function readContributionSession(repo: GitRepository, taskId: string): Promise<ContributionSession> {
  return scopeOf(await readSession(repo, taskId));
}

/** Read one contribution from the selected task's local records. */
export async function readContributionRecord(repo: GitRepository, taskId: string, recordId: string): Promise<ContributionRecord> {
  recordIdSchema.parse(taskId);
  recordIdSchema.parse(recordId);
  const directory = join(stateDirectory(repo.root), RECORDS_DIRECTORY, taskId);
  try {
    if (relative(directory, await realpath(directory)) !== "") {
      throw new InputError("CONTRIBUTION_RECORD_INVALID: expected a local task record.");
    }
    const parsed = contributionRecordSchema.safeParse(await readJson(join(directory, `${recordId}.json`)));
    if (!parsed.success || parsed.data.id !== recordId) {
      throw new InputError("CONTRIBUTION_RECORD_INVALID: the stored record is malformed.");
    }
    return parsed.data;
  } catch (error) {
    if (hasCode(error, "ENOENT")) {
      throw new InputError("CONTRIBUTION_RECORD_UNKNOWN: the record ID was not found for this task.");
    }
    throw error;
  }
}

function requireRole(role: string, expected: "implement" | "review" | "check-run"): void {
  if (role !== expected) throw new InputError(`This command records the ${expected} role, not ${role || "an empty role"}.`);
}

const UNKNOWN_REASONS: Record<ContributionEditObservation["reason"], string> = {
  RANGE_CONFIRMED: "the operator did not declare a single writer",
  RANGE_UNAVAILABLE: "the Git range could not be read",
  RANGE_NOT_LINEAR: "the range is not a linear descendant path",
  RANGE_MIXED_AUTHORS: "the range mixes Git author metadata",
  RANGE_EMPTY: "the range holds no edits",
  CHECKOUT_CHANGED: "the selected or observed checkout differs from the declared HEAD",
  CHECKOUT_DIRTY: "the checkout is dirty",
  PATH_SCOPE_MISMATCH: "the declared paths do not match the observed changes",
};

function renderMarkdown(receipt: ContributionReceipt): string {
  const { taskId, task, sessionId, exportedAt, records, checkReceipts, checkpointIds } = receipt;
  const byId = new Map(checkReceipts.map((check) => [check.receiptId, check]));
  const lines = [
    `# Contribution receipt - ${taskId}`,
    "",
    `Task: ${task.title} - ${task.goal}`,
    `Session: ${sessionId}`,
    `Exported: ${exportedAt}`,
    "",
    "Tool labels and roles are operator declarations.",
    "",
    "## Implement",
  ];
  const edits = records.filter((record) => record.role === "implement");
  if (!edits.length) lines.push("No implement records.");
  for (const record of edits) {
    const git = record.gitObservation;
    lines.push(
      `- ${record.tool} declared an edit from ${record.baseHead} to ${record.head}.`,
      `  Declared paths: ${record.repoPaths.join(", ") || "none"}.`,
      `  Git observation (${git.reason}): ${git.changedPaths.join(", ") || "no paths observed"}.`,
      `  Observed checkout: ${git.checkout.head ?? "Unknown"} (${git.checkout.worktreeState}); commit count: ${git.commitCount ?? "Unknown"}.`,
      record.attribution === "declared"
        ? `  Attribution: ${record.tool} (declared by operator with a single-writer attestation and a Git-confirmed range).`
        : `  Attribution: Unknown (${UNKNOWN_REASONS[git.reason]}).`,
    );
  }
  lines.push("", "## Review");
  const reviews = records.filter((record) => record.role === "review");
  if (!reviews.length) lines.push("No review records.");
  for (const record of reviews) {
    lines.push(`- ${record.tool} declared "${record.reviewAction}" at pinned checkout ${record.atHead}.`);
  }
  lines.push("", "## Check runs");
  const checks = records.filter((record) => record.role === "check-run");
  if (!checks.length) lines.push("No check records.");
  for (const record of checks) {
    const check = byId.get(record.receiptId);
    if (!check) throw new InputError(`CHECK_RECEIPT_UNEXPORTABLE ${record.receiptId}`);
    lines.push(
      `- ${record.tool} / ${check.namedCheck}: ${check.outcome.status} (historical; receipt ${check.receiptId}).`,
      `  Start: ${check.startCheckout.head} (${check.startCheckout.worktreeState}). End: ${check.endCheckout.head ?? "Unknown"} (${check.endCheckout.worktreeState}).`,
    );
  }
  if (checks.length) {
    lines.push("", "Current applicability: Unknown in this standalone receipt. Use a matching verify or reconcile report for the receiving checkout.");
  }
  lines.push("", "## Checkpoints");
  if (!checkpointIds.length) lines.push("No linked checkpoints.");
  for (const id of checkpointIds) lines.push(`- ${id}`);
  return `${lines.join("\n")}\n`;
}

export const contributionHandlers: ContributionHandlers = {
  async begin({ repo }: Workspace, options): Promise<string> {
    recordIdSchema.parse(options.task);
    const task = taskSchema.parse({ title: options.title, goal: options.goal });
    const directory = join(stateDirectory(repo.root), SESSION_DIRECTORY);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, `${options.task}.json`);
    const session: SessionFile = {
      taskId: options.task,
      sessionId: randomUUID(),
      task,
      createdAt: new Date().toISOString(),
    };
    sessionFileSchema.parse(session);
    try {
      await publishNewFile(path, jsonBytes(session, MAX_CONTRIBUTION_RECEIPT_BYTES, "Contribution session"));
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
      throw new InputError("CONTRIBUTION_SESSION_EXISTS: this task already has a local session.");
    }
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
    const tool = textSchema.parse(options.tool);
    const session = await readSession(repo, options.task);
    const guard: CheckGuard = {};
    if (options.expectHead !== undefined) guard.expectHead = options.expectHead;
    if (options.expectConfig !== undefined) guard.expectConfig = options.expectConfig;
    const receipt = await captureContributionCheck(repo, store, scopeOf(session), options.name, guard);
    const record: ContributionRecord = contributionRecordSchema.parse({
      id: randomUUID(),
      role: "check-run",
      tool,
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
    const checkpointIds = [...new Set((options.checkpoint ?? []).map((id) => recordIdSchema.parse(id)))];
    for (const id of checkpointIds) {
      await store.readCheckpoint(id);
    }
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
    const markdown = renderMarkdown(receipt);
    await publishNewFile(options.out, jsonBytes(receipt, MAX_CONTRIBUTION_RECEIPT_BYTES, "Contribution receipt"));
    try {
      await publishNewFile(options.mdOut, markdown);
    } catch (error) {
      await unlink(options.out);
      throw error;
    }
  },
};
