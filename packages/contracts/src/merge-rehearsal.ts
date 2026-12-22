import { z } from "zod";
import { testEvidenceSchema } from "./evidence.js";
import { gitObjectIdSchema, namedCheckSchema, repoPathSchema, utcTimestampSchema } from "./shared.js";

export const MERGE_REHEARSAL_VERSION = 1;
export const MAX_MERGE_REHEARSAL_BYTES = 2 * 1024 * 1024;

const scratchSchema = z.strictObject({
  status: z.enum(["not-attempted", "setup-failed", "operation-failed", "completed"]),
  failure: z.enum(["timeout", "interrupted", "error"]).nullable(),
  cleanup: z.enum(["removed", "failed", "not-created"]),
}).refine(({ status, failure, cleanup }) =>
  (failure !== null) === (status === "setup-failed" || status === "operation-failed") &&
  (status !== "completed" || cleanup !== "not-created") &&
  (status !== "operation-failed" || cleanup !== "not-created") &&
  (status !== "not-attempted" || cleanup === "not-created"),
"Scratch stage, failure and cleanup must agree");

const processReason = {
  passed: "CHECK_PASSED",
  failed: "CHECK_NONZERO_EXIT",
  "timed-out": "CHECK_TIMEOUT",
  "spawn-error": "CHECK_SPAWN_FAILED",
  interrupted: "CHECK_INTERRUPTED",
} as const;

export function mergeCheckReason(outcome: z.infer<typeof testEvidenceSchema.shape.outcome>) {
  return processReason[outcome.status];
}

const observationSchema = z.strictObject({
  commit: gitObjectIdSchema.nullable(),
  startHead: gitObjectIdSchema.nullable(),
  endHead: gitObjectIdSchema.nullable(),
  process: testEvidenceSchema.shape.outcome.nullable(),
  reasonCode: z.enum([
    "COMMIT_UNAVAILABLE", "COMMIT_INSPECTION_FAILED", "SCRATCH_FAILED", "MERGE_NOT_CREATED",
    "CHECK_INVOCATION_FAILED", "CHECK_PRECONDITION_FAILED", "CHECK_CONFIG_CHANGED", "CHECKOUT_CHANGED", "CHECKOUT_INSPECTION_FAILED",
    "CHECK_PASSED", "CHECK_NONZERO_EXIT", "CHECK_TIMEOUT", "CHECK_SPAWN_FAILED", "CHECK_INTERRUPTED",
  ]),
}).superRefine((row, context) => {
  const issue = (message: string) => context.addIssue({ code: "custom", message });
  if (row.process === null) {
    if (row.endHead !== null || Object.values(processReason).some((reason) => reason === row.reasonCode) ||
        row.reasonCode === "CHECKOUT_CHANGED") issue("Process evidence is required");
    return;
  }
  if (row.commit === null || row.startHead !== row.commit) issue("A process requires a verified starting pin");
  if (row.reasonCode === mergeCheckReason(row.process)) {
    if (row.endHead !== row.commit) issue("A stable observation requires the same ending pin");
  } else if (row.reasonCode !== "CHECKOUT_CHANGED" && row.reasonCode !== "CHECKOUT_INSPECTION_FAILED" &&
      row.reasonCode !== "CHECK_CONFIG_CHANGED") {
    issue("Process outcome and check conclusion disagree");
  }
});

const sortedUnique = (values: string[]) => values.every((value, i) => i === 0 || values[i - 1]! < value);
const historySchema = z.strictObject({
  status: z.enum(["common", "unrelated", "incomplete", "input-unavailable", "unreadable"]),
  bases: z.array(gitObjectIdSchema).refine(sortedUnique),
}).refine(({ status, bases }) => status === "incomplete" || (bases.length > 0) === (status === "common"));

const trialSchema = z.strictObject({
  outcome: z.enum(["clean", "conflict", "already-integrated", "not-attempted", "failed"]),
  reasonCode: z.enum([
    "MERGE_CREATED", "MERGE_CONFLICT", "RIGHT_ALREADY_IN_LEFT", "INPUT_UNAVAILABLE", "HISTORY_INCOMPLETE",
    "HISTORY_UNRELATED", "HISTORY_INSPECTION_FAILED", "SCRATCH_FAILED", "RIGHT_IMPORT_FAILED",
    "MERGE_TIMEOUT", "MERGE_INTERRUPTED", "MERGE_GIT_FAILED", "MERGE_INSPECTION_FAILED",
  ]),
  process: z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("exited"), exitCode: z.int().nonnegative() }),
    z.strictObject({ status: z.enum(["timeout", "interrupted", "error"]), exitCode: z.null() }),
  ]).nullable(),
  synthetic: z.strictObject({
    commit: gitObjectIdSchema, parents: z.tuple([gitObjectIdSchema, gitObjectIdSchema]), tree: gitObjectIdSchema,
  }).nullable(),
  conflictPaths: z.array(repoPathSchema).refine(sortedUnique),
  scratch: scratchSchema,
});

const trialOutcome = {
  MERGE_CREATED: "clean", MERGE_CONFLICT: "conflict", RIGHT_ALREADY_IN_LEFT: "already-integrated",
  INPUT_UNAVAILABLE: "not-attempted", HISTORY_INCOMPLETE: "not-attempted", HISTORY_UNRELATED: "not-attempted",
  HISTORY_INSPECTION_FAILED: "not-attempted", SCRATCH_FAILED: "failed", RIGHT_IMPORT_FAILED: "failed",
  MERGE_TIMEOUT: "failed", MERGE_INTERRUPTED: "failed", MERGE_GIT_FAILED: "failed", MERGE_INSPECTION_FAILED: "failed",
} as const;

const blockedReason = {
  "input-unavailable": "INPUT_UNAVAILABLE",
  incomplete: "HISTORY_INCOMPLETE",
  unrelated: "HISTORY_UNRELATED",
  unreadable: "HISTORY_INSPECTION_FAILED",
} as const;

export const mergeRehearsalSchema = z.strictObject({
  kind: z.literal("merge-rehearsal"),
  schemaVersion: z.literal(MERGE_REHEARSAL_VERSION),
  generatedAt: utcTimestampSchema,
  inputs: z.strictObject({ left: gitObjectIdSchema, right: gitObjectIdSchema, direction: z.literal("right-into-left") }),
  history: historySchema,
  check: z.strictObject({
    name: namedCheckSchema,
    configFingerprint: testEvidenceSchema.shape.checkConfigFingerprint,
    cwd: z.literal("checkout-root"),
    timeoutMs: z.int().min(1).max(300_000),
  }),
  left: z.strictObject({ observation: observationSchema, scratch: scratchSchema }),
  right: z.strictObject({ observation: observationSchema, scratch: scratchSchema }),
  trial: trialSchema,
  combined: observationSchema,
}).superRefine(({ inputs, history, trial, combined, left, right }, context) => {
  const issue = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
  for (const [role, side] of [["left", left], ["right", right]] as const) {
    if (side.observation.commit !== inputs[role] || (side.observation.process && side.scratch.status !== "completed")) {
      issue(role, "Side observation must use its input pin and completed scratch operation");
    }
  }
  if (trialOutcome[trial.reasonCode] !== trial.outcome ||
      (history.status !== "common" && trial.reasonCode !== blockedReason[history.status]) ||
      (trial.outcome === "not-attempted") !== (trial.scratch.status === "not-attempted")) {
    issue("trial", "Trial outcome, reason, history and scratch attempt must agree");
  }
  if (trial.outcome === "clean") {
    const merge = trial.synthetic;
    if (!merge || merge.parents[0] !== inputs.left || merge.parents[1] !== inputs.right ||
        merge.commit === inputs.left || merge.commit === inputs.right || combined.commit !== merge.commit ||
        trial.process?.exitCode !== 0 || trial.scratch.status !== "completed") {
      issue("trial", "A clean merge requires its actual two ordered parents, successful Git process and combined pin");
    }
  } else if (trial.synthetic !== null || combined.commit !== null || combined.reasonCode !== "MERGE_NOT_CREATED") {
    issue("combined", "Combined checks require a verified synthetic merge");
  }
  if ((trial.outcome === "conflict" && (trial.conflictPaths.length === 0 || trial.process?.exitCode !== 1 ||
      trial.scratch.status !== "completed")) ||
      (trial.conflictPaths.length > 0 && trial.outcome !== "conflict" && trial.outcome !== "failed")) {
    issue("trial", "Conflict paths must come from an observed merge attempt");
  }
  if (trial.outcome === "already-integrated" &&
      (trial.process?.exitCode !== 0 || !history.bases.includes(inputs.right) || trial.scratch.status !== "completed")) {
    issue("trial", "No-new-commit result requires successful Git execution and right-side ancestry");
  }
  if (trial.outcome === "not-attempted" && trial.process !== null) issue("trial", "Git merge was unattempted");
});

export type MergeRehearsal = z.infer<typeof mergeRehearsalSchema>;

export function isMergeRehearsalComplete(receipt: MergeRehearsal): boolean {
  const observed = ({ reasonCode }: MergeRehearsal["combined"]) =>
    reasonCode === "CHECK_PASSED" || reasonCode === "CHECK_NONZERO_EXIT";
  return [receipt.left.scratch, receipt.right.scratch, receipt.trial.scratch].every(({ cleanup }) => cleanup === "removed") &&
    observed(receipt.left.observation) && observed(receipt.right.observation) &&
    (receipt.trial.outcome === "conflict" || receipt.trial.outcome === "already-integrated" ||
      (receipt.trial.outcome === "clean" && observed(receipt.combined)));
}
