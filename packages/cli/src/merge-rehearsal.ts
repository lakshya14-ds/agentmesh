import { z, ZodError } from "zod";
import {
  MERGE_REHEARSAL_VERSION, gitObjectIdSchema, mergeCheckReason, mergeRehearsalSchema, namedCheckSchema,
  type MergeRehearsal,
} from "@agentmesh/contracts";
import { checkFingerprint, runCheck } from "./capture.js";
import { ScratchGitError, withDisposableCheckout, type DisposableCheckout, type ScratchResult } from "./disposable-git.js";
import { GitInspectionError, type GitRepository } from "./git.js";
import { InputError, hasCode, type CheckDefinition, type LocalStore } from "./store.js";
import { parseCommitHeaderParents, parseUnmergedPaths } from "./undo-preview.js";

const optionsSchema = z.object({ left: gitObjectIdSchema, right: gitObjectIdSchema, name: namedCheckSchema });
export type MergeRehearsalOptions = z.infer<typeof optionsSchema>;
type Check = { definition: CheckDefinition; fingerprint: string };
type Observation = MergeRehearsal["combined"];
type Trial = MergeRehearsal["trial"];
type TrialResult = { trial: Omit<Trial, "scratch">; combined: Observation };

const noScratch = { status: "not-attempted", failure: null, cleanup: "not-created" } as const;

function scratchStatus<T>(result: ScratchResult<T>): Trial["scratch"] {
  return {
    status: result.status,
    failure: result.status === "completed" ? null : result.reason,
    cleanup: result.cleanup,
  };
}

function unobserved(commit: string | null, reasonCode: Observation["reasonCode"]): Observation {
  return { commit, reasonCode, process: null, startHead: null, endHead: null };
}

async function checkoutState({ git, gitBytes }: DisposableCheckout) {
  const [head, branch, status, index, refs] = await Promise.all([
    git(["rev-parse", "--verify", "HEAD^{commit}"]),
    git(["rev-parse", "--abbrev-ref", "HEAD"]),
    gitBytes(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching", "--no-renames",
      "--ignore-submodules=none"]),
    gitBytes(["ls-files", "-v", "--stage", "-z"]),
    gitBytes(["for-each-ref", "--format=%(refname) %(objectname)"]),
  ]);
  return { head: gitObjectIdSchema.parse(head.trim()), branch: branch.trim(), status, index, refs };
}

async function observeCheck(scratch: DisposableCheckout, commit: string, check: Check): Promise<Observation> {
  const result = unobserved(commit, "CHECKOUT_INSPECTION_FAILED");
  const before = await checkoutState(scratch).catch(() => null);
  if (!before) return result;
  result.startHead = before.head;
  if (before.head !== commit || before.branch !== "HEAD" || before.status.length > 0) {
    return { ...result, reasonCode: "CHECK_PRECONDITION_FAILED" };
  }
  if (checkFingerprint(check.definition) !== check.fingerprint) return { ...result, reasonCode: "CHECK_CONFIG_CHANGED" };

  const execution = await runCheck(scratch.root, check.definition, scratch.env).catch(() => null);
  if (!execution) return { ...result, reasonCode: "CHECK_INVOCATION_FAILED" };
  const { outcome } = execution;
  result.process = outcome;
  const after = await checkoutState(scratch).catch(() => null);
  if (!after) return result;
  result.endHead = after.head;
  if (after.head !== before.head || after.branch !== before.branch || !before.status.equals(after.status) ||
      !before.index.equals(after.index) || !before.refs.equals(after.refs)) {
    return { ...result, reasonCode: "CHECKOUT_CHANGED" };
  }
  return {
    ...result,
    reasonCode: checkFingerprint(check.definition) === check.fingerprint ? mergeCheckReason(outcome) : "CHECK_CONFIG_CHANGED",
  };
}

function trialResult(
  outcome: Trial["outcome"], reasonCode: Trial["reasonCode"], process: Trial["process"] = null,
  conflictPaths: string[] = [],
): TrialResult {
  return { trial: { outcome, reasonCode, process, synthetic: null, conflictPaths },
    combined: unobserved(null, "MERGE_NOT_CREATED") };
}

function gitFailure(error: unknown): NonNullable<Trial["process"]> {
  if (error instanceof ScratchGitError) {
    if (error.reason !== "error") return { status: error.reason, exitCode: null };
    const cause = error.cause;
    if (cause instanceof Error && "code" in cause && typeof cause.code === "number" && cause.code >= 0) {
      return { status: "exited", exitCode: cause.code };
    }
  }
  return { status: "error", exitCode: null };
}

async function mergeInScratch(
  root: string, scratch: DisposableCheckout, left: string, right: string, bases: string[], check: Check,
): Promise<TrialResult> {
  const { git, gitBytes } = scratch;
  try {
    await git(["fetch", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--", root, right]);
    const pinned = await git(["rev-parse", "--verify", `${right}^{commit}`]);
    if (pinned.trim() !== right) return trialResult("failed", "RIGHT_IMPORT_FAILED");
  } catch (error) {
    const failure = gitFailure(error);
    if (failure.status === "timeout" || failure.status === "interrupted") throw error;
    return trialResult("failed", "RIGHT_IMPORT_FAILED");
  }

  let process: NonNullable<Trial["process"]>;
  try {
    const before = await checkoutState(scratch);
    const scratchBases = (await git(["merge-base", "--all", left, right])).trim().split(/\s+/u).sort();
    if (before.head !== left || before.branch !== "HEAD" || before.status.length !== 0 ||
        (await git(["rev-parse", "--is-shallow-repository"])).trim() !== "false" ||
        scratchBases.join(" ") !== bases.join(" ")) return trialResult("failed", "MERGE_INSPECTION_FAILED");
    try {
      await git(["-c", "user.name=AgentMesh Rehearsal", "-c", "user.email=rehearsal@agentmesh.invalid",
        "-c", "rerere.enabled=false", "merge", "--no-ff", "--no-edit", "--no-gpg-sign", "--no-verify",
        "-m", "AgentMesh merge rehearsal", right]);
      process = { status: "exited", exitCode: 0 };
    } catch (error) {
      process = gitFailure(error);
    }
  } catch (error) {
    if (error instanceof ScratchGitError && error.reason !== "error") throw error;
    return trialResult("failed", "MERGE_INSPECTION_FAILED");
  }

  if (process.exitCode !== 0) {
    const paths = await git(["ls-files", "-u", "-z"]).then(parseUnmergedPaths).catch(() => null);
    if (process.status === "timeout") return trialResult("failed", "MERGE_TIMEOUT", process, paths ?? []);
    if (process.status === "interrupted") return trialResult("failed", "MERGE_INTERRUPTED", process, paths ?? []);
    if (process.exitCode === 1 && paths?.length) return trialResult("conflict", "MERGE_CONFLICT", process, paths);
    if (process.exitCode === 1 && paths === null) return trialResult("failed", "MERGE_INSPECTION_FAILED", process);
    return trialResult("failed", "MERGE_GIT_FAILED", process, paths ?? []);
  }

  let synthetic: NonNullable<Trial["synthetic"]>;
  try {
    const after = await checkoutState(scratch);
    if (after.branch !== "HEAD" || after.status.length !== 0) return trialResult("failed", "MERGE_INSPECTION_FAILED", process);
    if (after.head === left && bases.includes(right)) return trialResult("already-integrated", "RIGHT_ALREADY_IN_LEFT", process);
    const parents = parseCommitHeaderParents(await gitBytes(["cat-file", "commit", after.head]));
    if (after.head === right || parents.length !== 2 || parents[0] !== left || parents[1] !== right) {
      return trialResult("failed", "MERGE_INSPECTION_FAILED", process);
    }
    const tree = gitObjectIdSchema.parse((await git(["rev-parse", "--verify", `${after.head}^{tree}`])).trim());
    synthetic = { commit: after.head, parents: [left, right], tree };
  } catch {
    return trialResult("failed", "MERGE_INSPECTION_FAILED", process);
  }
  const result = trialResult("clean", "MERGE_CREATED", process);
  return {
    trial: { ...result.trial, synthetic },
    combined: await observeCheck(scratch, synthetic.commit, check),
  };
}

async function availability(repo: GitRepository, commit: string) {
  try {
    return await repo.hasCommit(commit) ? "available" : "missing";
  } catch (error) {
    if (error instanceof GitInspectionError) return "unreadable";
    throw error;
  }
}

async function runSide(
  repo: GitRepository, commit: string, available: Awaited<ReturnType<typeof availability>>,
  check: Check, withCheckout: typeof withDisposableCheckout,
): Promise<MergeRehearsal["left"]> {
  if (available !== "available") {
    return {
      observation: unobserved(commit, available === "missing" ? "COMMIT_UNAVAILABLE" : "COMMIT_INSPECTION_FAILED"),
      scratch: noScratch,
    };
  }
  const result = await withCheckout(repo.root, commit, (scratch) => observeCheck(scratch, commit, check));
  return {
    observation: result.status === "completed" ? result.value : unobserved(commit, "SCRATCH_FAILED"),
    scratch: scratchStatus(result),
  };
}

async function readHistory(
  repo: GitRepository, left: string, right: string, available: Awaited<ReturnType<typeof availability>>[],
): Promise<MergeRehearsal["history"]> {
  if (available.includes("unreadable")) return { status: "unreadable", bases: [] };
  if (available.includes("missing")) return { status: "input-unavailable", bases: [] };
  try {
    const { bases, shallow } = await repo.mergeBases(left, right);
    return { status: shallow ? "incomplete" : bases.length ? "common" : "unrelated", bases };
  } catch (error) {
    if (error instanceof GitInspectionError) return { status: "unreadable", bases: [] };
    throw error;
  }
}

async function runTrial(
  repo: GitRepository, left: string, right: string, history: MergeRehearsal["history"],
  check: Check, withCheckout: typeof withDisposableCheckout,
) {
  if (history.status !== "common") {
    const reasons = { unrelated: "HISTORY_UNRELATED", incomplete: "HISTORY_INCOMPLETE",
      "input-unavailable": "INPUT_UNAVAILABLE", unreadable: "HISTORY_INSPECTION_FAILED" } as const;
    const result = trialResult("not-attempted", reasons[history.status]);
    return { trial: { ...result.trial, scratch: noScratch }, combined: result.combined };
  }
  const attempt = await withCheckout(repo.root, left, (scratch) =>
    mergeInScratch(repo.root, scratch, left, right, history.bases, check));
  const result = attempt.status === "completed" ? attempt.value : trialResult("failed", "SCRATCH_FAILED");
  return { trial: { ...result.trial, scratch: scratchStatus(attempt) }, combined: result.combined };
}

export async function mergeRehearsal(
  repo: GitRepository, store: LocalStore, options: MergeRehearsalOptions, withCheckout = withDisposableCheckout,
): Promise<MergeRehearsal> {
  const { left, right, name } = optionsSchema.parse(options);
  if (!await repo.permitsLocalState()) throw new InputError("CHECK_CONFIG_INVALID: keep .agentmesh/ ignored and untracked.");
  const definitions = await store.checks().catch((error: unknown) => {
    if (error instanceof ZodError || error instanceof InputError || hasCode(error, "ENOENT")) {
      throw new InputError("CHECK_CONFIG_INVALID: initialize and validate local .agentmesh/checks.json.");
    }
    throw error;
  });
  const selected = definitions.get(name);
  if (!selected) throw new InputError("CHECK_UNKNOWN: choose a named check in local .agentmesh/checks.json.");
  const definition = { ...selected, args: [...selected.args] };
  const fingerprint = checkFingerprint(definition);
  const check = { definition, fingerprint };
  const [leftAvailable, rightAvailable] = await Promise.all([availability(repo, left), availability(repo, right)]);
  const history = await readHistory(repo, left, right, [leftAvailable, rightAvailable]);
  const leftSide = await runSide(repo, left, leftAvailable, check, withCheckout);
  const rightSide = await runSide(repo, right, rightAvailable, check, withCheckout);
  const { trial, combined } = await runTrial(repo, left, right, history, check, withCheckout);
  return mergeRehearsalSchema.parse({
    kind: "merge-rehearsal", schemaVersion: MERGE_REHEARSAL_VERSION, generatedAt: new Date().toISOString(),
    inputs: { left, right, direction: "right-into-left" }, history,
    check: { name, configFingerprint: fingerprint, cwd: "checkout-root", timeoutMs: definition.timeoutMs },
    left: leftSide, right: rightSide, trial, combined,
  });
}
