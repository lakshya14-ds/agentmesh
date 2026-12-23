import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import {
  contributionEditObservationSchema,
  gitObjectIdSchema,
  recordIdSchema,
  repoPathSchema,
  textSchema,
  type ContributionRecord,
} from "@agentmesh/contracts";
import { readContributionRecord, readContributionSession } from "./contribution.js";
import { withDisposableCheckout, type ScratchCleanup, type ScratchResult } from "./disposable-git.js";
import { GitInspectionError, GitTargetUnavailableError, type GitRepository } from "./git.js";
import { gitInspectionEnvironment } from "./git-environment.js";
import { InputError } from "./store.js";

const runFile = promisify(execFile);

export const UNDO_PREVIEW_VERSION = 1;
export const MAX_UNDO_PREVIEW_BYTES = 2 * 1024 * 1024;
export const MAX_UNDO_PREVIEW_PATCH_BYTES = 1 * 1024 * 1024;

const cleanupSchema = z.enum(["removed", "failed", "not-created"]);
const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const uniqueSortedPathsSchema = z.array(repoPathSchema).refine(
  (paths) => paths.length === new Set(paths).size,
  "Repository paths must be unique",
);

const contributionSummarySchema = z.strictObject({
  taskId: recordIdSchema,
  sessionId: z.uuidv4(),
  recordId: recordIdSchema,
  declaredTool: textSchema,
  declaredBy: z.literal("operator"),
  attribution: z.enum(["declared", "Unknown"]),
  recordBaseHead: gitObjectIdSchema,
  recordHead: gitObjectIdSchema,
  gitObservationReason: contributionEditObservationSchema.shape.reason,
});

const patchSummarySchema = z.strictObject({
  sha256: sha256Schema,
  byteLength: z.int().positive().max(MAX_UNDO_PREVIEW_PATCH_BYTES),
  affectedPaths: uniqueSortedPathsSchema.min(1),
  validated: z.literal(true),
  exported: z.boolean(),
});

export const undoPreviewReasonSchema = z.enum([
  "REVERSAL_CLEAN",
  "REVERSAL_CONFLICT",
  "REVERSAL_EMPTY",
  "RECORD_COMMIT_MISMATCH",
  "COMMIT_UNAVAILABLE",
  "TARGET_UNAVAILABLE",
  "ROOT_COMMIT",
  "MERGE_COMMIT",
  "TARGET_NOT_DESCENDANT",
  "HISTORY_INCOMPLETE",
  "SCRATCH_SETUP_FAILED",
  "SCRATCH_TIMEOUT",
  "SCRATCH_INTERRUPTED",
  "REVERSAL_FAILED",
  "PATCH_VALIDATION_FAILED",
  "PATCH_OVERSIZED",
  "INSPECTION_FAILED",
]);

const OUTCOME_BY_REASON = {
  REVERSAL_CLEAN: "clean",
  REVERSAL_CONFLICT: "conflict",
  REVERSAL_EMPTY: "empty-reversal",
  RECORD_COMMIT_MISMATCH: "refused",
  COMMIT_UNAVAILABLE: "refused",
  TARGET_UNAVAILABLE: "refused",
  ROOT_COMMIT: "refused",
  MERGE_COMMIT: "refused",
  TARGET_NOT_DESCENDANT: "refused",
  HISTORY_INCOMPLETE: "refused",
  SCRATCH_SETUP_FAILED: "inspection-failed",
  SCRATCH_TIMEOUT: "inspection-failed",
  SCRATCH_INTERRUPTED: "inspection-failed",
  REVERSAL_FAILED: "inspection-failed",
  PATCH_VALIDATION_FAILED: "inspection-failed",
  PATCH_OVERSIZED: "inspection-failed",
  INSPECTION_FAILED: "inspection-failed",
} as const satisfies Record<z.infer<typeof undoPreviewReasonSchema>, string>;

export const undoPreviewReportSchema = z.strictObject({
  kind: z.literal("undo-preview"),
  schemaVersion: z.literal(UNDO_PREVIEW_VERSION),
  generatedAt: z.iso.datetime(),
  contribution: contributionSummarySchema,
  selectedCommit: gitObjectIdSchema,
  selectedParents: z.array(gitObjectIdSchema),
  parentCommit: gitObjectIdSchema.nullable(),
  targetCommit: gitObjectIdSchema,
  ancestry: z.enum([
    "same",
    "descendant",
    "target-not-descendant",
    "source-unavailable",
    "history-incomplete",
    "unavailable",
  ]),
  outcome: z.enum(["clean", "conflict", "empty-reversal", "refused", "inspection-failed"]),
  reasonCode: undoPreviewReasonSchema,
  conflictPaths: uniqueSortedPathsSchema,
  patch: patchSummarySchema.nullable(),
  cleanup: z.strictObject({
    preview: cleanupSchema,
    validation: cleanupSchema,
  }),
}).superRefine((report, context) => {
  if (OUTCOME_BY_REASON[report.reasonCode] !== report.outcome) {
    context.addIssue({ code: "custom", path: ["reasonCode"], message: "Reason code does not match outcome" });
  }
  const singleParent = report.selectedParents.length === 1 ? report.selectedParents[0]! : null;
  if (report.parentCommit !== singleParent) {
    context.addIssue({ code: "custom", path: ["parentCommit"], message: "parentCommit must match the sole selected parent" });
  }
  if ((report.outcome === "conflict") !== (report.conflictPaths.length > 0)) {
    context.addIssue({ code: "custom", path: ["conflictPaths"], message: "Conflict paths are required only for conflict outcomes" });
  }
  if ((report.outcome === "clean") !== (report.patch !== null)) {
    context.addIssue({ code: "custom", path: ["patch"], message: "Patch metadata is required only for clean reversals" });
  }
  if (report.outcome === "clean" && (
    (report.ancestry !== "same" && report.ancestry !== "descendant") ||
    report.parentCommit === null ||
    report.cleanup.preview === "not-created" ||
    report.cleanup.validation === "not-created"
  )) {
    context.addIssue({ code: "custom", path: ["outcome"], message: "Clean reversal requires validated single-parent scratch execution" });
  }
  if (report.outcome === "conflict" && report.cleanup.preview === "not-created") {
    context.addIssue({ code: "custom", path: ["cleanup", "preview"], message: "Conflict requires an observed scratch reversal attempt" });
  }
});

export type UndoPreviewReport = z.infer<typeof undoPreviewReportSchema>;
export type UndoPreviewReason = z.infer<typeof undoPreviewReasonSchema>;
export type UndoPreviewOptions = {
  task: string;
  record: string;
  commit: string;
  target: string;
  patchExported?: boolean;
};

export type UndoPreviewDependencies = {
  withCheckout?: typeof withDisposableCheckout;
  readCommitParents?: (repoRoot: string, commit: string) => Promise<string[]>;
};

export type UndoPreviewResult = {
  report: UndoPreviewReport;
  patchBytes: Buffer | null;
};

type ScratchAttempt =
  | { kind: "candidate"; patch: Buffer; affectedPaths: string[]; expectedTree: string }
  | { kind: "conflict"; conflictPaths: string[] }
  | { kind: "empty-reversal" }
  | { kind: "failed"; reasonCode: "SCRATCH_TIMEOUT" | "SCRATCH_INTERRUPTED" | "REVERSAL_FAILED" | "PATCH_OVERSIZED" | "INSPECTION_FAILED" };

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function errorReason(error: unknown): "timeout" | "interrupted" | "error" {
  if (typeof error === "object" && error !== null && "reason" in error) {
    if (error.reason === "timeout") return "timeout";
    if (error.reason === "interrupted") return "interrupted";
  }
  return "error";
}

function stderrFromCause(error: unknown): string {
  if (typeof error !== "object" || error === null || !("cause" in error)) return "";
  const cause = error.cause;
  if (typeof cause !== "object" || cause === null || !("stderr" in cause)) return "";
  const raw = cause.stderr;
  if (Buffer.isBuffer(raw)) return raw.toString("utf8");
  return typeof raw === "string" ? raw : "";
}

function exitCodeFromCause(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("cause" in error)) return undefined;
  const cause = error.cause;
  if (typeof cause !== "object" || cause === null || !("code" in cause)) return undefined;
  return typeof cause.code === "number" ? cause.code : undefined;
}

function isMaxBufferError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("cause" in error)) return false;
  const cause = error.cause;
  return typeof cause === "object" && cause !== null && "code" in cause &&
    cause.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
}

function parsePathNames(output: string): string[] | null {
  if (!output) return [];
  if (!output.endsWith("\0")) return null;
  const paths: string[] = [];
  for (const name of output.slice(0, -1).split("\0")) {
    if (!repoPathSchema.safeParse(name).success) return null;
    paths.push(name);
  }
  return [...new Set(paths)].sort(compareCodeUnits);
}

/** Read literal unmerged index paths from NUL-terminated `git ls-files -u -z`. */
export function parseUnmergedPaths(output: string): string[] | null {
  if (!output) return [];
  if (!output.endsWith("\0")) return null;
  const paths = new Set<string>();
  for (const record of output.slice(0, -1).split("\0")) {
    const tab = record.indexOf("\t");
    if (tab < 0) return null;
    const header = record.slice(0, tab).split(" ");
    if (header.length !== 3 || !/^[0-7]{6}$/.test(header[0] ?? "") || !/^[123]$/.test(header[2] ?? "")) {
      return null;
    }
    const path = record.slice(tab + 1);
    if (!repoPathSchema.safeParse(path).success) return null;
    paths.add(path);
  }
  return [...paths].sort(compareCodeUnits);
}

const PARENT_HEADER_PREFIX = Buffer.from("parent ", "ascii");

/** Parse raw commit header parent lines without decoding non-parent bytes (unaffected by shallow grafts or legacy encodings). */
export function parseCommitHeaderParents(rawCommit: Buffer): string[] {
  const parents: string[] = [];
  let offset = 0;
  while (offset < rawCommit.length) {
    const newline = rawCommit.indexOf(0x0a, offset);
    const end = newline === -1 ? rawCommit.length : newline;
    let line = rawCommit.subarray(offset, end);
    if (line.length > 0 && line[line.length - 1] === 0x0d) {
      line = line.subarray(0, line.length - 1);
    }
    if (line.length === 0) break;
    if (line.length >= PARENT_HEADER_PREFIX.length && line.subarray(0, PARENT_HEADER_PREFIX.length).equals(PARENT_HEADER_PREFIX)) {
      const tokenBytes = line.subarray(PARENT_HEADER_PREFIX.length);
      for (const byte of tokenBytes) {
        if (!((byte >= 0x30 && byte <= 0x39) || (byte >= 0x61 && byte <= 0x66))) {
          throw new Error("Malformed parent object ID in commit header");
        }
      }
      parents.push(gitObjectIdSchema.parse(tokenBytes.toString("latin1")));
    }
    if (newline === -1) break;
    offset = newline + 1;
  }
  return parents;
}

async function defaultReadCommitParents(repoRoot: string, commit: string): Promise<string[]> {
  gitObjectIdSchema.parse(commit);
  try {
    const { stdout } = await runFile(
      "git",
      ["--no-optional-locks", "-c", "core.fsmonitor=false", "cat-file", "commit", commit],
      {
        cwd: repoRoot,
        env: gitInspectionEnvironment(repoRoot),
        encoding: "buffer",
        maxBuffer: 4 * 1024 * 1024,
        timeout: 15_000,
        windowsHide: true,
      },
    );
    return parseCommitHeaderParents(stdout);
  } catch (error) {
    throw new GitInspectionError("Unable to read commit object parents", { cause: error });
  }
}

function contributionSummary(
  taskId: string,
  sessionId: string,
  record: Extract<ContributionRecord, { role: "implement" }>,
): UndoPreviewReport["contribution"] {
  return {
    taskId,
    sessionId,
    recordId: record.id,
    declaredTool: record.tool,
    declaredBy: record.declaredBy,
    attribution: record.attribution,
    recordBaseHead: record.baseHead,
    recordHead: record.head,
    gitObservationReason: record.gitObservation.reason,
  };
}

function mapScratchFailure(result: Exclude<ScratchResult<unknown>, { status: "completed" }>): UndoPreviewReason {
  if (result.reason === "timeout") return "SCRATCH_TIMEOUT";
  if (result.reason === "interrupted") return "SCRATCH_INTERRUPTED";
  return result.status === "setup-failed" ? "SCRATCH_SETUP_FAILED" : "INSPECTION_FAILED";
}

function buildReport(fields: {
  contribution: UndoPreviewReport["contribution"];
  selectedCommit: string;
  selectedParents: string[];
  targetCommit: string;
  ancestry: UndoPreviewReport["ancestry"];
  reasonCode: UndoPreviewReason;
  conflictPaths?: string[];
  patch?: UndoPreviewReport["patch"];
  cleanup: { preview: ScratchCleanup; validation: ScratchCleanup };
  generatedAt?: string;
}): UndoPreviewReport {
  return undoPreviewReportSchema.parse({
    kind: "undo-preview",
    schemaVersion: UNDO_PREVIEW_VERSION,
    generatedAt: fields.generatedAt ?? new Date().toISOString(),
    contribution: fields.contribution,
    selectedCommit: fields.selectedCommit,
    selectedParents: fields.selectedParents,
    parentCommit: fields.selectedParents.length === 1 ? fields.selectedParents[0]! : null,
    targetCommit: fields.targetCommit,
    ancestry: fields.ancestry,
    outcome: OUTCOME_BY_REASON[fields.reasonCode],
    reasonCode: fields.reasonCode,
    conflictPaths: fields.conflictPaths ?? [],
    patch: fields.patch ?? null,
    cleanup: fields.cleanup,
  });
}

export async function createUndoPreview(
  repo: GitRepository,
  options: UndoPreviewOptions,
  deps: UndoPreviewDependencies = {},
): Promise<UndoPreviewResult> {
  const taskId = recordIdSchema.parse(options.task);
  const recordId = recordIdSchema.parse(options.record);
  const selectedCommit = gitObjectIdSchema.parse(options.commit);
  const targetCommit = gitObjectIdSchema.parse(options.target);
  const withCheckout = deps.withCheckout ?? withDisposableCheckout;
  const readParents = deps.readCommitParents ?? defaultReadCommitParents;

  const session = await readContributionSession(repo, taskId);
  const record = await readContributionRecord(repo, taskId, recordId);
  if (record.role !== "implement") {
    throw new InputError("CONTRIBUTION_RECORD_ROLE_INVALID: undo-preview requires an implement contribution record.");
  }
  const contribution = contributionSummary(session.taskId, session.sessionId, record);
  const noScratch = { preview: "not-created" as const, validation: "not-created" as const };

  if (record.head !== selectedCommit) {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents: [],
        targetCommit,
        ancestry: "unavailable",
        reasonCode: "RECORD_COMMIT_MISMATCH",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }

  let hasSelected: boolean;
  let hasTarget: boolean;
  try {
    hasSelected = await repo.hasCommit(selectedCommit);
    hasTarget = await repo.hasCommit(targetCommit);
  } catch (error) {
    if (!(error instanceof GitInspectionError)) throw error;
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents: [],
        targetCommit,
        ancestry: "unavailable",
        reasonCode: "INSPECTION_FAILED",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }
  if (!hasSelected) {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents: [],
        targetCommit,
        ancestry: hasTarget ? "source-unavailable" : "unavailable",
        reasonCode: "COMMIT_UNAVAILABLE",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }
  if (!hasTarget) {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents: [],
        targetCommit,
        ancestry: "unavailable",
        reasonCode: "TARGET_UNAVAILABLE",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }

  let selectedParents: string[];
  try {
    selectedParents = await readParents(repo.root, selectedCommit);
  } catch (error) {
    if (!(error instanceof GitInspectionError)) throw error;
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents: [],
        targetCommit,
        ancestry: "unavailable",
        reasonCode: "INSPECTION_FAILED",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }

  if (selectedParents.length === 0) {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry: "unavailable",
        reasonCode: "ROOT_COMMIT",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }
  if (selectedParents.length > 1) {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry: "unavailable",
        reasonCode: "MERGE_COMMIT",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }

  let ancestry: UndoPreviewReport["ancestry"];
  try {
    ancestry = await repo.compare(selectedCommit, targetCommit);
  } catch (error) {
    if (error instanceof GitTargetUnavailableError) {
      return {
        report: buildReport({
          contribution,
          selectedCommit,
          selectedParents,
          targetCommit,
          ancestry: "unavailable",
          reasonCode: "TARGET_UNAVAILABLE",
          cleanup: noScratch,
        }),
        patchBytes: null,
      };
    }
    if (!(error instanceof GitInspectionError)) throw error;
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry: "unavailable",
        reasonCode: "INSPECTION_FAILED",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }

  if (ancestry === "source-unavailable") {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: "COMMIT_UNAVAILABLE",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }
  if (ancestry === "history-incomplete") {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: "HISTORY_INCOMPLETE",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }
  if (ancestry === "target-not-descendant") {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: "TARGET_NOT_DESCENDANT",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }

  const parentCommit = selectedParents[0]!;
  let hasParent: boolean;
  try {
    hasParent = await repo.hasCommit(parentCommit);
  } catch (error) {
    if (!(error instanceof GitInspectionError)) throw error;
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: "INSPECTION_FAILED",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }
  if (!hasParent) {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry: "history-incomplete",
        reasonCode: "HISTORY_INCOMPLETE",
        cleanup: noScratch,
      }),
      patchBytes: null,
    };
  }

  const previewRun = await withCheckout(repo.root, targetCommit, async (scratch): Promise<ScratchAttempt> => {
    try {
      await scratch.git(["revert", "--no-commit", selectedCommit]);
    } catch (error) {
      const reason = errorReason(error);
      if (reason === "timeout") return { kind: "failed", reasonCode: "SCRATCH_TIMEOUT" };
      if (reason === "interrupted") return { kind: "failed", reasonCode: "SCRATCH_INTERRUPTED" };

      const headAfter = (await scratch.git(["rev-parse", "--verify", "HEAD^{commit}"])).trim();
      if (headAfter !== targetCommit) return { kind: "failed", reasonCode: "INSPECTION_FAILED" };

      const unmerged = parseUnmergedPaths(await scratch.git(["ls-files", "-u", "-z"]));
      if (unmerged === null) return { kind: "failed", reasonCode: "INSPECTION_FAILED" };
      if (unmerged.length > 0) return { kind: "conflict", conflictPaths: unmerged };

      const status = await scratch.git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
      const stderr = stderrFromCause(error);
      const code = exitCodeFromCause(error);
      if (code === 1 && status === "" && /is now empty|nothing to commit/iu.test(stderr)) {
        return { kind: "empty-reversal" };
      }
      return { kind: "failed", reasonCode: "REVERSAL_FAILED" };
    }

    const headAfter = (await scratch.git(["rev-parse", "--verify", "HEAD^{commit}"])).trim();
    if (headAfter !== targetCommit) return { kind: "failed", reasonCode: "INSPECTION_FAILED" };

    const unmerged = parseUnmergedPaths(await scratch.git(["ls-files", "-u", "-z"]));
    if (unmerged === null) return { kind: "failed", reasonCode: "INSPECTION_FAILED" };
    if (unmerged.length > 0) return { kind: "conflict", conflictPaths: unmerged };

    const unstaged = await scratch.gitBytes(["diff", "--no-ext-diff", "--no-textconv"]);
    const untracked = await scratch.git(["ls-files", "--others", "--exclude-standard", "-z"]);
    if (unstaged.length !== 0 || untracked !== "") return { kind: "failed", reasonCode: "INSPECTION_FAILED" };

    const affectedPaths = parsePathNames(await scratch.git(["diff", "--cached", "--name-only", "-z"]));
    if (affectedPaths === null) return { kind: "failed", reasonCode: "INSPECTION_FAILED" };

    let patch: Buffer;
    try {
      patch = await scratch.gitBytes([
        "diff", "--cached", "--binary", "--full-index", "--no-ext-diff", "--no-color", "--no-textconv",
      ]);
    } catch (error) {
      const reason = errorReason(error);
      if (reason === "timeout") return { kind: "failed", reasonCode: "SCRATCH_TIMEOUT" };
      if (reason === "interrupted") return { kind: "failed", reasonCode: "SCRATCH_INTERRUPTED" };
      if (isMaxBufferError(error)) return { kind: "failed", reasonCode: "PATCH_OVERSIZED" };
      return { kind: "failed", reasonCode: "INSPECTION_FAILED" };
    }
    if (affectedPaths.length === 0 || patch.length === 0) return { kind: "empty-reversal" };
    if (patch.length > MAX_UNDO_PREVIEW_PATCH_BYTES) {
      return { kind: "failed", reasonCode: "PATCH_OVERSIZED" };
    }

    const expectedTree = (await scratch.git(["write-tree"])).trim();
    if (!gitObjectIdSchema.safeParse(expectedTree).success) {
      return { kind: "failed", reasonCode: "INSPECTION_FAILED" };
    }
    return { kind: "candidate", patch, affectedPaths, expectedTree };
  });

  if (previewRun.status !== "completed") {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: mapScratchFailure(previewRun),
        cleanup: { preview: previewRun.cleanup, validation: "not-created" },
      }),
      patchBytes: null,
    };
  }

  const attempt = previewRun.value;
  if (attempt.kind === "conflict") {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: "REVERSAL_CONFLICT",
        conflictPaths: attempt.conflictPaths,
        cleanup: { preview: previewRun.cleanup, validation: "not-created" },
      }),
      patchBytes: null,
    };
  }
  if (attempt.kind === "empty-reversal") {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: "REVERSAL_EMPTY",
        cleanup: { preview: previewRun.cleanup, validation: "not-created" },
      }),
      patchBytes: null,
    };
  }
  if (attempt.kind === "failed") {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: attempt.reasonCode,
        cleanup: { preview: previewRun.cleanup, validation: "not-created" },
      }),
      patchBytes: null,
    };
  }

  const validationRun = await withCheckout(repo.root, targetCommit, async (scratch): Promise<boolean> => {
    const patchFile = join(scratch.privateDirectory, "undo-preview.patch");
    await writeFile(patchFile, attempt.patch, { flag: "wx", mode: 0o600 });
    await scratch.git(["apply", "--check", "--index", "--whitespace=nowarn", "--", patchFile]);
    await scratch.git(["apply", "--index", "--whitespace=nowarn", "--", patchFile]);
    const headAfter = (await scratch.git(["rev-parse", "--verify", "HEAD^{commit}"])).trim();
    const treeAfter = (await scratch.git(["write-tree"])).trim();
    return headAfter === targetCommit && treeAfter === attempt.expectedTree;
  });

  if (validationRun.status !== "completed") {
    const reasonCode = validationRun.reason === "timeout"
      ? "SCRATCH_TIMEOUT"
      : validationRun.reason === "interrupted"
        ? "SCRATCH_INTERRUPTED"
        : validationRun.status === "setup-failed"
          ? "SCRATCH_SETUP_FAILED"
          : "PATCH_VALIDATION_FAILED";
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode,
        cleanup: { preview: previewRun.cleanup, validation: validationRun.cleanup },
      }),
      patchBytes: null,
    };
  }

  if (!validationRun.value) {
    return {
      report: buildReport({
        contribution,
        selectedCommit,
        selectedParents,
        targetCommit,
        ancestry,
        reasonCode: "PATCH_VALIDATION_FAILED",
        cleanup: { preview: previewRun.cleanup, validation: validationRun.cleanup },
      }),
      patchBytes: null,
    };
  }

  const byteLength = attempt.patch.length;
  const sha256 = createHash("sha256").update(attempt.patch).digest("hex");
  return {
    report: buildReport({
      contribution,
      selectedCommit,
      selectedParents,
      targetCommit,
      ancestry,
      reasonCode: "REVERSAL_CLEAN",
      patch: {
        sha256,
        byteLength,
        affectedPaths: attempt.affectedPaths,
        validated: true,
        exported: options.patchExported === true,
      },
      cleanup: { preview: previewRun.cleanup, validation: validationRun.cleanup },
    }),
    patchBytes: attempt.patch,
  };
}
