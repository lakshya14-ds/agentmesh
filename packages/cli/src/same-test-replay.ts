import { createHash } from "node:crypto";
import { lstat, mkdir, open, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  SAME_TEST_REPLAY_VERSION, classifySameTestReplay, gitObjectIdSchema, namedCheckSchema,
  replayTestIdSchema, repoPathSchema, sameTestReplaySchema, type ReplaySide, type SameTestReplay,
} from "@agentmesh/contracts";
import { checkFingerprint, runCheck } from "./capture.js";
import { withDisposableCheckout, type DisposableCheckout } from "./disposable-git.js";
import { GitInspectionError, type GitRepository } from "./git.js";
import { hasCode, InputError, type CheckDefinition, type LocalStore } from "./store.js";

const maxArtifactBytes = 1024 * 1024;
const maxObservationBytes = 128 * 1024;
const testReporter = new URL("./replay-reporter.js", import.meta.url).href;
const observationSchema = z.strictObject({
  complete: z.strictObject({ success: z.boolean(), count: z.int().nonnegative() }).nullable(),
  unsupported: z.boolean(),
  executionFailure: z.boolean(),
  tests: z.array(z.strictObject({
    name: z.string().max(128),
    status: z.enum(["passed", "skipped", "assertion-failed", "failed"]),
  })).max(128),
});

export type SameTestReplayOptions = {
  base: string;
  head: string;
  testAt: string;
  testPath: string;
  name: string;
  expectFailure: string;
};

function artifactPath(path: string) {
  const literal = repoPathSchema.parse(path);
  if (!/\.(?:js|cjs|mjs)$/u.test(literal) || literal.split("/").some((part) =>
    /^(?:\.git|\.agentmesh)$/iu.test(part) || /[<>:"|?*]/u.test(part) || /[. ]$/u.test(part) ||
    /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part))) {
    throw new InputError("UNSUPPORTED_TEST_PATH: use a portable literal .js, .cjs or .mjs file outside Git and AgentMesh state.");
  }
  return literal;
}

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readBoundedFile(path: string, limit: number): Promise<Buffer> {
  const entry = await lstat(path);
  if (!entry.isFile() || entry.size > limit || await realpath(path) !== path) throw new Error("Invalid scratch file");
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, null);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > limit) throw new Error("Scratch file exceeds its byte limit");
    return buffer.subarray(0, length);
  } finally {
    await file.close();
  }
}

async function overlayTarget(root: string, path: string, create: boolean) {
  const segments = path.split("/");
  let current = root;
  for (const part of segments.slice(0, -1)) {
    current = join(current, part);
    let directory;
    try {
      directory = await lstat(current);
    } catch (error) {
      if (!create || !hasCode(error, "ENOENT")) throw error;
      await mkdir(current);
      continue;
    }
    if (!directory.isDirectory() || await realpath(current) !== current) {
      throw new Error("Overlay parent is not a literal regular directory");
    }
  }
  return join(current, segments.at(-1)!);
}

async function state({ git }: DisposableCheckout) {
  const head = gitObjectIdSchema.parse((await git(["rev-parse", "--verify", "HEAD^{commit}"])).trim());
  const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  const status = await git(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching",
    "--no-renames", "--ignore-submodules=none"]);
  const index = await git(["ls-files", "--stage", "-z"]);
  const refs = await git(["for-each-ref", "--format=%(refname) %(objectname)"]);
  return { head, branch, status, index, refs };
}

function freshSide(commit: string): ReplaySide {
  return {
    commit, status: "not-run", reasonCode: "CHECKOUT_INSPECTION_FAILED", process: null,
    selectedTest: "unobserved", assertionFailures: [], startHead: null, endHead: null,
    artifactBefore: null, artifactAfter: null, cleanup: "not-created",
  };
}

type Artifact = { blob: string; bytes: Buffer; sha256: string };

async function findArtifact(repo: GitRepository, at: string, path: string):
Promise<Artifact | { blob: string | null; reasonCode: ReplaySide["reasonCode"] }> {
  try {
    if (!await repo.hasCommit(at)) return { blob: null, reasonCode: "ARTIFACT_COMMIT_UNAVAILABLE" };
    const file = await repo.inspectFileAt(at, path);
    if (file.kind === "missing") return { blob: null, reasonCode: "ARTIFACT_MISSING" };
    if (file.kind === "unsupported") return { blob: null, reasonCode: "ARTIFACT_UNSUPPORTED" };
    const bytes = await repo.readBlobBytes(file.blob, maxArtifactBytes);
    if (bytes === null) return { blob: file.blob, reasonCode: "ARTIFACT_OVERSIZED" };
    return { blob: file.blob, bytes, sha256: sha256(bytes) };
  } catch (error) {
    if (error instanceof GitInspectionError) return { blob: null, reasonCode: "ARTIFACT_INSPECTION_FAILED" };
    throw error;
  }
}

async function observeProcess(side: ReplaySide, path: string, expected: string): Promise<ReplaySide> {
  const process = side.process;
  if (process?.status === "timed-out") return { ...side, reasonCode: "TEST_TIMEOUT" };
  if (process?.status === "interrupted") return { ...side, reasonCode: "TEST_INTERRUPTED" };
  if (process?.status === "spawn-error") return { ...side, reasonCode: "TEST_SPAWN_FAILED" };

  let observation: z.infer<typeof observationSchema>;
  try {
    observation = observationSchema.parse(JSON.parse((await readBoundedFile(path, maxObservationBytes)).toString("utf8")));
  } catch {
    return { ...side, reasonCode: "UNTRUSTWORTHY_OUTPUT" };
  }
  const { complete, unsupported, executionFailure, tests } = observation;
  const ids = tests.map(({ name }) => name);
  const failures = tests.filter(({ status }) => status === "assertion-failed").map(({ name }) => name)
    .filter((name) => replayTestIdSchema.safeParse(name).success).sort();
  const selected = tests.filter(({ name }) => name === expected);
  const selectedStatus = selected[0]?.status;
  const observed: ReplaySide = {
    ...side, assertionFailures: [...new Set(failures)],
    selectedTest: selected.length === 1 && selectedStatus && selectedStatus !== "failed" ? selectedStatus : "unobserved",
  };
  if (executionFailure) return { ...observed, reasonCode: "TEST_SETUP_OR_EXECUTION_FAILED" };
  if (unsupported || !complete || complete.count !== tests.length || new Set(ids).size !== ids.length ||
      !ids.every((name) => replayTestIdSchema.safeParse(name).success) ||
      (complete.success ? process?.status !== "passed" || failures.length > 0 : process?.status !== "failed" || !failures.length)) {
    return { ...observed, reasonCode: "UNTRUSTWORTHY_OUTPUT" };
  }
  if (selected.length === 0) return { ...observed, selectedTest: "missing", reasonCode: "TEST_NOT_DISCOVERED" };
  if (observed.selectedTest === "skipped") return { ...observed, reasonCode: "TEST_SKIPPED" };
  return complete.success
    ? { ...observed, status: "passed", reasonCode: "TEST_PASSED" }
    : { ...observed, status: "assertion-failed",
      reasonCode: failures.length === 1 && failures[0] === expected ? "ASSERTION_FAILED" : "UNRELATED_ASSERTION" };
}

async function runSide(
  repo: GitRepository, commit: string, artifact: Artifact, path: string, expected: string, check: CheckDefinition,
): Promise<ReplaySide> {
  const side = freshSide(commit);
  try {
    if (!await repo.hasCommit(commit)) return { ...side, reasonCode: "COMMIT_UNAVAILABLE" };
  } catch (error) {
    if (error instanceof GitInspectionError) return side;
    throw error;
  }
  const result = await withDisposableCheckout(repo.root, commit, async (scratch): Promise<ReplaySide> => {
    const before = await state(scratch);
    if (before.head !== commit || before.branch !== "HEAD" || before.status) {
      return { ...side, startHead: before.head, reasonCode: "SNAPSHOT_CHANGED" };
    }
    let target: string;
    try {
      const treeEntry = await scratch.git(["ls-tree", "-z", "--full-tree", commit, "--", path]);
      if (treeEntry && !/^100(?:644|755) blob /u.test(treeEntry)) throw new Error("Unsupported artifact entry");
      target = await overlayTarget(scratch.root, path, true);
      const entry = await lstat(target).catch((error: unknown) => {
        if (hasCode(error, "ENOENT")) return null;
        throw error;
      });
      if (entry && (!entry.isFile() || await realpath(target) !== target)) throw new Error("Overlay target is not a literal regular file");
      await writeFile(target, artifact.bytes, entry ? { flag: "w" } : { flag: "wx", mode: 0o600 });
      side.artifactBefore = sha256(await readBoundedFile(target, maxArtifactBytes));
    } catch {
      return { ...side, startHead: before.head, reasonCode: "OVERLAY_UNSAFE" };
    }
    const ready = await state(scratch);
    const permittedOverlay = ready.status.split("\0").filter(Boolean).every((row) => row.slice(3) === path);
    side.startHead = ready.head;
    if (ready.head !== commit || ready.branch !== before.branch || ready.refs !== before.refs ||
        ready.index !== before.index || !permittedOverlay || side.artifactBefore !== artifact.sha256) {
      return { ...side, reasonCode: "SNAPSHOT_CHANGED" };
    }

    const observation = join(scratch.privateDirectory, "test-observation.json");
    const args = ["--test", "--test-isolation=none", `--test-reporter=${testReporter}`, `./${path}`];
    const { outcome } = await runCheck(scratch.root, { ...check, args }, {
      ...scratch.env, AGENTMESH_REPLAY_OBSERVATION: observation, AGENTMESH_REPLAY_TEST_FILE: target,
    });
    let recorded = await observeProcess({ ...side, status: "inconclusive", process: outcome }, observation, expected);
    try {
      const after = await state(scratch);
      recorded = { ...recorded, endHead: after.head };
      const endTarget = await overlayTarget(scratch.root, path, false);
      recorded = { ...recorded, artifactAfter: sha256(await readBoundedFile(endTarget, maxArtifactBytes)) };
      if (ready.head === after.head && ready.branch === after.branch && ready.index === after.index &&
          ready.refs === after.refs && ready.status === after.status && recorded.artifactAfter === artifact.sha256) return recorded;
    } catch {
      // Keep the actual process and any structured test results when final inspection fails.
    }
    return { ...recorded, status: "inconclusive", reasonCode: "SNAPSHOT_CHANGED" };
  });
  if (result.status === "completed") return { ...result.value, cleanup: result.cleanup };
  return {
    ...side,
    reasonCode: result.reason === "timeout" ? "SCRATCH_TIMEOUT" : result.reason === "interrupted" ? "SCRATCH_INTERRUPTED" :
      result.status === "setup-failed" ? "SCRATCH_SETUP_FAILED" : "CHECKOUT_INSPECTION_FAILED",
    cleanup: result.cleanup,
  };
}

export async function sameTestReplay(repo: GitRepository, store: LocalStore, options: SameTestReplayOptions): Promise<SameTestReplay> {
  const base = gitObjectIdSchema.parse(options.base);
  const head = gitObjectIdSchema.parse(options.head);
  const at = gitObjectIdSchema.parse(options.testAt);
  const path = artifactPath(options.testPath);
  const name = namedCheckSchema.parse(options.name);
  const expected = replayTestIdSchema.parse(options.expectFailure);
  if (!await repo.permitsLocalState()) throw new InputError("Keep .agentmesh/ ignored and untracked before replaying a local check.");
  const definition = (await store.checks()).get(name);
  if (!definition) throw new InputError("Unknown named check. Configure it in local .agentmesh/checks.json.");
  const check = { ...definition, args: [...definition.args] };
  const supported = check.command === "node" && check.args.length === 2 && check.args[0] === "--test" &&
    (check.args[1] === path || check.args[1] === `./${path}`);
  const artifact = await findArtifact(repo, at, path);
  const compareSide = (commit: string): Promise<ReplaySide> => {
    if (!supported) return Promise.resolve({ ...freshSide(commit), reasonCode: "UNSUPPORTED_CHECK" });
    if ("reasonCode" in artifact) return Promise.resolve({ ...freshSide(commit), reasonCode: artifact.reasonCode });
    return runSide(repo, commit, artifact, path, expected, check);
  };
  const left = await compareSide(base);
  const right = await compareSide(head);
  return sameTestReplaySchema.parse({
    kind: "same-test-replay", schemaVersion: SAME_TEST_REPLAY_VERSION, generatedAt: new Date().toISOString(),
    artifact: { path, sourceCommit: at, blob: artifact.blob, sha256: "sha256" in artifact ? artifact.sha256 : null },
    check: { name, configFingerprint: checkFingerprint(check), expectedFailure: expected },
    base: left, head: right, comparison: classifySameTestReplay(left, right, expected),
  });
}
