import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, appendFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Command } from "commander";
import { expect, onTestFinished, test } from "vitest";
import {
  createUndoPreviewFixture,
  UNDO_PREVIEW_CONFIG_PATH,
  UNDO_PREVIEW_LATIN1_BASE_BYTES,
  UNDO_PREVIEW_LATIN1_PATH,
  UNDO_PREVIEW_SPACED_PATH,
} from "../../../fixtures/undo-preview-demo.js";
import { contributionHandlers } from "../src/contribution.js";
import { withDisposableCheckout } from "../src/disposable-git.js";
import { GitRepository } from "../src/git.js";
import { LocalStore } from "../src/store.js";
import { registerUndoPreviewCommand, undoPreviewExitCode } from "../src/undo-preview-command.js";
import {
  createUndoPreview,
  parseCommitHeaderParents,
  parseUnmergedPaths,
  undoPreviewReportSchema,
} from "../src/undo-preview.js";

const runFile = promisify(execFile);

async function setup() {
  const temp = await mkdtemp(join(tmpdir(), "agentmesh am29 test "));
  onTestFinished(() => rm(temp, { recursive: true, force: true, maxRetries: 3 }));
  const fixture = await createUndoPreviewFixture(join(temp, "source with spaces"));
  const repo = await GitRepository.open(fixture.root);
  const store = new LocalStore(fixture.root);
  await store.init();
  const taskId = "AM29-test-task";
  await contributionHandlers.begin({ repo, store }, {
    task: taskId, title: "AM-29 test", goal: "Preview reversing one commit while preserving the other",
  });
  await fixture.git(["switch", "--detach", fixture.commitA]);
  const recA = await contributionHandlers.recordEdit({ repo, store }, {
    task: taskId, tool: "fixture-agent-a", role: "implement",
    base: fixture.base, head: fixture.commitA,
    paths: [UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH], singleWriter: true,
  });
  await fixture.git(["switch", "--detach", fixture.commitB]);
  const recB = await contributionHandlers.recordEdit({ repo, store }, {
    task: taskId, tool: "fixture-agent-b", role: "implement",
    base: fixture.commitA, head: fixture.commitB,
    paths: [UNDO_PREVIEW_CONFIG_PATH, "src/adjacent.mjs"], singleWriter: true,
  });
  await fixture.git(["switch", "--detach", fixture.commitMerge]);
  const recMerge = await contributionHandlers.recordEdit({ repo, store }, {
    task: taskId, tool: "fixture-merge", role: "implement",
    base: fixture.commitB, head: fixture.commitMerge,
  });
  await fixture.git(["switch", "--detach", fixture.base]);
  const recRoot = await contributionHandlers.recordEdit({ repo, store }, {
    task: taskId, tool: "fixture-root", role: "implement",
    base: fixture.base, head: fixture.base,
  });
  await fixture.git(["switch", "main"]);
  return { temp, fixture, repo, store, taskId, recA, recB, recMerge, recRoot };
}

async function snapshotState(root: string, git: (args: string[]) => Promise<string>) {
  return {
    head: await git(["rev-parse", "HEAD"]),
    refs: await git(["show-ref"]),
    status: await git(["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=all"]),
    index: await readFile(join(root, ".git", "index")),
    evidence: (await readdir(join(root, ".agentmesh", "evidence"))).sort(),
  };
}

test("validates the representative report fixture and pure Git parsers", async () => {
  const sample = JSON.parse(await readFile(new URL("../../../fixtures/undo-preview-report.valid.json", import.meta.url), "utf8"));
  expect(undoPreviewReportSchema.parse(sample).outcome).toBe("clean");

  expect(parseCommitHeaderParents(Buffer.from(`tree ${"a".repeat(40)}\nauthor A\n\nparent ${"b".repeat(40)}\n`))).toEqual([]);
  expect(parseCommitHeaderParents(Buffer.from(`tree ${"a".repeat(40)}\nparent ${"b".repeat(40)}\nparent ${"c".repeat(40)}\n\nmsg`)))
    .toEqual(["b".repeat(40), "c".repeat(40)]);
  expect(parseCommitHeaderParents(Buffer.concat([
    Buffer.from(`tree ${"a".repeat(40)}\nparent ${"b".repeat(40)}\nauthor Ren`, "ascii"),
    Buffer.from([0xe9]),
    Buffer.from(` <r@example.invalid>\nencoding ISO-8859-1\n\nCaf`, "ascii"),
    Buffer.from([0xe9]),
    Buffer.from(`\nparent ${"c".repeat(40)}\n`, "ascii"),
  ]))).toEqual(["b".repeat(40)]);
  expect(() => parseCommitHeaderParents(Buffer.from("parent abc\n\n"))).toThrow();
  expect(() => parseCommitHeaderParents(Buffer.concat([
    Buffer.from("parent "),
    Buffer.alloc(40, 0xe1),
    Buffer.from("\n\n"),
  ]))).toThrow();
  expect(() => parseCommitHeaderParents(Buffer.from(`parent ${"b".repeat(40)} \n\n`))).toThrow();

  const unmerged = [
    `100644 ${"1".repeat(40)} 1\tdocs/feature notes.md`,
    `100644 ${"2".repeat(40)} 2\tdocs/feature notes.md`,
    `100644 ${"3".repeat(40)} 3\tsrc/config.mjs`,
    "",
  ].join("\0");
  expect(parseUnmergedPaths(unmerged)).toEqual(["docs/feature notes.md", "src/config.mjs"]);
  expect(parseUnmergedPaths("")).toEqual([]);
  expect(parseUnmergedPaths("100644 abc 1\t../escape\0")).toBeNull();
  expect(parseUnmergedPaths("incomplete")).toBeNull();
});

test("previews a clean reversal, validates the patch independently, and preserves receiving state", { timeout: 60_000 }, async () => {
  const { temp, fixture, repo, taskId, recA } = await setup();
  const before = await snapshotState(fixture.root, fixture.git);
  const { report, patchBytes } = await createUndoPreview(repo, {
    task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitB, patchExported: true,
  });
  expect(report.outcome).toBe("clean");
  expect(report.reasonCode).toBe("REVERSAL_CLEAN");
  expect(report.parentCommit).toBe(fixture.base);
  expect(report.patch?.affectedPaths).toEqual([UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH]);
  expect(report.patch?.validated).toBe(true);
  expect(report.patch?.exported).toBe(true);
  expect(report.cleanup).toEqual({ preview: "removed", validation: "removed" });
  expect(undoPreviewExitCode(report)).toBe(0);
  expect(JSON.stringify(report)).not.toContain(fixture.root);
  expect(await snapshotState(fixture.root, fixture.git)).toEqual(before);

  const patchPath = join(temp, "undo-a.patch");
  await writeFile(patchPath, patchBytes!);
  const checkRoot = join(temp, "apply check");
  await mkdir(checkRoot);
  await runFile("git", ["init", "--template=", "--object-format=sha1"], { cwd: checkRoot, windowsHide: true });
  await runFile("git", ["fetch", "--no-tags", "--", fixture.root, fixture.commitB], { cwd: checkRoot, windowsHide: true });
  await runFile("git", ["checkout", "--detach", fixture.commitB, "--"], { cwd: checkRoot, windowsHide: true });
  await runFile("git", ["apply", "--check", "--index", "--whitespace=nowarn", "--", patchPath], { cwd: checkRoot, windowsHide: true });
  await runFile("git", ["apply", "--index", "--whitespace=nowarn", "--", patchPath], { cwd: checkRoot, windowsHide: true });
  expect(await readFile(join(checkRoot, UNDO_PREVIEW_CONFIG_PATH), "utf8")).toContain("maxSeats: 10");
  expect(await readFile(join(checkRoot, UNDO_PREVIEW_CONFIG_PATH), "utf8")).toContain("retries: 5");
  expect(await readFile(join(checkRoot, UNDO_PREVIEW_SPACED_PATH), "utf8")).toBe("# Feature notes\n\nBaseline summary.\n");
  expect(await readFile(join(checkRoot, "src/adjacent.mjs"), "utf8")).toBe("export const adjacentFeature = true;\n");
  expect(await snapshotState(fixture.root, fixture.git)).toEqual(before);
});

test("reports conflicts with literal unmerged paths, empty reversals, and explicit refusals", { timeout: 60_000 }, async () => {
  const { temp, fixture, repo, taskId, recA, recB, recMerge, recRoot } = await setup();
  const before = await snapshotState(fixture.root, fixture.git);

  const conflict = await createUndoPreview(repo, {
    task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitConflict,
  });
  expect(conflict.report.outcome).toBe("conflict");
  expect(conflict.report.reasonCode).toBe("REVERSAL_CONFLICT");
  expect(conflict.report.conflictPaths).toEqual([UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH]);
  expect(conflict.report.patch).toBeNull();
  expect(conflict.patchBytes).toBeNull();
  expect(undoPreviewExitCode(conflict.report)).toBe(0);

  const empty = await createUndoPreview(repo, {
    task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitAlreadyReverted,
  });
  expect(empty.report.outcome).toBe("empty-reversal");
  expect(empty.report.reasonCode).toBe("REVERSAL_EMPTY");
  expect(empty.patchBytes).toBeNull();

  const mergeRefused = await createUndoPreview(repo, {
    task: taskId, record: recMerge, commit: fixture.commitMerge, target: fixture.commitMerge,
  });
  expect(mergeRefused.report.outcome).toBe("refused");
  expect(mergeRefused.report.reasonCode).toBe("MERGE_COMMIT");
  expect(mergeRefused.report.selectedParents).toHaveLength(2);
  expect(undoPreviewExitCode(mergeRefused.report)).toBe(2);

  const rootRefused = await createUndoPreview(repo, {
    task: taskId, record: recRoot, commit: fixture.base, target: fixture.commitB,
  });
  expect(rootRefused.report.outcome).toBe("refused");
  expect(rootRefused.report.reasonCode).toBe("ROOT_COMMIT");
  expect(undoPreviewExitCode(rootRefused.report)).toBe(2);

  const unrelated = await createUndoPreview(repo, {
    task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitDiverged,
  });
  expect(unrelated.report.reasonCode).toBe("TARGET_NOT_DESCENDANT");
  expect(undoPreviewExitCode(unrelated.report)).toBe(2);

  const mismatch = await createUndoPreview(repo, {
    task: taskId, record: recB, commit: fixture.commitA, target: fixture.commitB,
  });
  expect(mismatch.report.reasonCode).toBe("RECORD_COMMIT_MISMATCH");
  expect(undoPreviewExitCode(mismatch.report)).toBe(2);

  const missingTarget = await createUndoPreview(repo, {
    task: taskId, record: recA, commit: fixture.commitA, target: "f".repeat(40),
  });
  expect(missingTarget.report.reasonCode).toBe("TARGET_UNAVAILABLE");
  expect(undoPreviewExitCode(missingTarget.report)).toBe(2);

  // Shallow clone where commit B's parent is absent -> HISTORY_INCOMPLETE (exit 3).
  const shallowRoot = join(temp, "shallow clone");
  await runFile("git", ["clone", "--no-local", "--depth=1", "--branch", "fixture-b", fixture.root, shallowRoot], { windowsHide: true });
  await mkdir(join(shallowRoot, ".git", "info"), { recursive: true });
  await appendFile(join(shallowRoot, ".git", "info", "exclude"), "\n.agentmesh/\n");
  await cp(join(fixture.root, ".agentmesh"), join(shallowRoot, ".agentmesh"), { recursive: true });
  const shallowRepo = await GitRepository.open(shallowRoot);
  const shallow = await createUndoPreview(shallowRepo, {
    task: taskId, record: recB, commit: fixture.commitB, target: fixture.commitB,
  });
  expect(shallow.report.ancestry).toBe("history-incomplete");
  expect(shallow.report.reasonCode).toBe("HISTORY_INCOMPLETE");
  expect(undoPreviewExitCode(shallow.report)).toBe(3);

  expect(await snapshotState(fixture.root, fixture.git)).toEqual(before);
});

test("distinguishes generic Git, setup, timeout, validation, and cleanup failures from conflicts", { timeout: 45_000 }, async () => {
  const { fixture, repo, taskId, recA } = await setup();

  const setupFailed = await createUndoPreview(
    repo,
    { task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitB },
    {
      withCheckout: async () => ({ status: "setup-failed", reason: "error", cleanup: "removed" }),
    },
  );
  expect(setupFailed.report.outcome).toBe("inspection-failed");
  expect(setupFailed.report.reasonCode).toBe("SCRATCH_SETUP_FAILED");
  expect(setupFailed.report.conflictPaths).toEqual([]);
  expect(undoPreviewExitCode(setupFailed.report)).toBe(3);

  const timedOut = await createUndoPreview(
    repo,
    { task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitB },
    {
      withCheckout: async () => ({ status: "operation-failed", reason: "timeout", cleanup: "removed" }),
    },
  );
  expect(timedOut.report.reasonCode).toBe("SCRATCH_TIMEOUT");
  expect(timedOut.report.conflictPaths).toEqual([]);

  const genericGitError = await createUndoPreview(
    repo,
    { task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitB },
    {
      withCheckout: async (sourceRoot, revision, operation) => withDisposableCheckout(sourceRoot, revision, (scratch) =>
        operation({
          ...scratch,
          git: async (args) => {
            if (args[0] === "revert") {
              throw Object.assign(new Error("revert failed"), {
                reason: "error",
                cause: { code: 128, stderr: Buffer.from("fatal: synthetic git error") },
              });
            }
            return scratch.git(args);
          },
        }),
      ),
    },
  );
  expect(genericGitError.report.outcome).toBe("inspection-failed");
  expect(genericGitError.report.reasonCode).toBe("REVERSAL_FAILED");
  expect(genericGitError.report.conflictPaths).toEqual([]);
  expect(JSON.stringify(genericGitError.report)).not.toContain("synthetic git error");

  const oversizedBuffer = await createUndoPreview(
    repo,
    { task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitB },
    {
      withCheckout: (sourceRoot, revision, operation) => withDisposableCheckout(
        sourceRoot,
        revision,
        (scratch) => operation({
          ...scratch,
          gitBytes: (args) => {
            if (args[0] === "diff" && args.includes("--cached") && args.includes("--binary")) {
              return Promise.reject({
                reason: "error",
                cause: Object.assign(new Error("stdout maxBuffer length exceeded"), {
                  code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
                }),
              });
            }
            return scratch.gitBytes(args);
          },
        }),
      ),
    },
  );
  expect(oversizedBuffer.report.outcome).toBe("inspection-failed");
  expect(oversizedBuffer.report.reasonCode).toBe("PATCH_OVERSIZED");
  expect(oversizedBuffer.report.patch).toBeNull();
  expect(oversizedBuffer.patchBytes).toBeNull();
  expect(undoPreviewExitCode(oversizedBuffer.report)).toBe(3);

  let call = 0;
  const cleanupFailed = await createUndoPreview(
    repo,
    { task: taskId, record: recA, commit: fixture.commitA, target: fixture.commitB },
    {
      withCheckout: async (sourceRoot, revision, operation) => {
        const res = await withDisposableCheckout(sourceRoot, revision, operation);
        return ++call === 1 ? { ...res, cleanup: "failed" as const } : res;
      },
    },
  );
  expect(cleanupFailed.report.outcome).toBe("clean");
  expect(cleanupFailed.report.cleanup).toEqual({ preview: "failed", validation: "removed" });
  expect(undoPreviewExitCode(cleanupFailed.report)).toBe(3);

  await expect(createUndoPreview(repo, {
    task: "AM29-missing-task", record: recA, commit: fixture.commitA, target: fixture.commitB,
  })).rejects.toThrow("CONTRIBUTION_UNKNOWN_TASK");
  await expect(createUndoPreview(repo, {
    task: taskId, record: "no-such-record", commit: fixture.commitA, target: fixture.commitB,
  })).rejects.toThrow("CONTRIBUTION_RECORD_UNKNOWN");
});

test("enforces protected outputs, collision checks, and non-overwrite on CLI registration", { timeout: 45_000 }, async () => {
  const { temp, fixture, repo, taskId, recA } = await setup();
  const outDir = join(temp, "cli out");
  await mkdir(outDir);
  const reportOut = join(outDir, "preview.json");
  const patchOut = join(outDir, "preview.patch");

  const makeProgram = () => {
    const command = new Command().exitOverride();
    registerUndoPreviewCommand(command, async () => ({ repo }));
    return command;
  };
  const baseArgs = [
    "undo-preview", "--task", taskId, "--record", recA,
    "--commit", fixture.commitA, "--target", fixture.commitB,
  ];

  // Protected .git/ and .agentmesh/ outputs and colliding paths are rejected before scratch runs.
  await expect(makeProgram().parseAsync([...baseArgs, "--out", join(fixture.root, ".agentmesh", "out.json")], { from: "user" }))
    .rejects.toThrow("RECEIPT_OUTPUT_PROTECTED");
  await expect(makeProgram().parseAsync([...baseArgs, "--patch-out", join(fixture.root, ".git", "out.patch")], { from: "user" }))
    .rejects.toThrow("RECEIPT_OUTPUT_PROTECTED");
  await expect(makeProgram().parseAsync([...baseArgs, "--out", reportOut, "--patch-out", reportOut], { from: "user" }))
    .rejects.toThrow("OUTPUT_PATHS_COLLIDE");

  // Clean export writes both JSON and patch; conflict export withholds patch; overwrite is refused.
  await makeProgram().parseAsync([...baseArgs, "--out", reportOut, "--patch-out", patchOut], { from: "user" });
  const savedReport = await readFile(reportOut, "utf8");
  expect(undoPreviewReportSchema.parse(JSON.parse(savedReport)).patch?.exported).toBe(true);
  await expect(access(patchOut)).resolves.toBeUndefined();
  await expect(makeProgram().parseAsync([...baseArgs, "--out", reportOut], { from: "user" }))
    .rejects.toThrow("RECEIPT_OUTPUT_EXISTS");
  await expect(makeProgram().parseAsync([...baseArgs, "--patch-out", patchOut], { from: "user" }))
    .rejects.toThrow("PATCH_OUTPUT_EXISTS");
  expect(await readFile(reportOut, "utf8")).toBe(savedReport);

  const conflictPatch = join(outDir, "conflict.patch");
  const conflictJson = join(outDir, "conflict.json");
  await makeProgram().parseAsync([
    "undo-preview", "--task", taskId, "--record", recA,
    "--commit", fixture.commitA, "--target", fixture.commitConflict,
    "--out", conflictJson, "--patch-out", conflictPatch,
  ], { from: "user" });
  await expect(access(conflictPatch)).rejects.toMatchObject({ code: "ENOENT" });
});

test("handles legacy ISO-8859-1 commit messages and raw Latin-1 text patches without corruption", { timeout: 60_000 }, async () => {
  const { temp, fixture, repo, store, taskId } = await setup();

  // Regression 1: ISO-8859-1 commit message with literal byte 0xE9.
  const { stdout: rawMsgCommit } = await runFile(
    "git",
    ["--no-optional-locks", "cat-file", "commit", fixture.commitLatin1Message],
    { cwd: fixture.root, encoding: "buffer", windowsHide: true },
  );
  expect(rawMsgCommit.includes(Buffer.from("encoding ISO-8859-1\n", "ascii"))).toBe(true);
  expect(rawMsgCommit.includes(0xe9)).toBe(true);

  await fixture.git(["switch", "--detach", fixture.commitLatin1Message]);
  const recLatin1Msg = await contributionHandlers.recordEdit({ repo, store }, {
    task: taskId, tool: "fixture-latin1-msg", role: "implement",
    base: fixture.base, head: fixture.commitLatin1Message,
    paths: ["src/latin1-msg.mjs"], singleWriter: true,
  });

  // Regression 2: ordinary text edit containing raw Latin-1 byte 0xE9.
  await fixture.git(["switch", "--detach", fixture.commitLatin1Patch]);
  const recLatin1Patch = await contributionHandlers.recordEdit({ repo, store }, {
    task: taskId, tool: "fixture-latin1-patch", role: "implement",
    base: fixture.commitLatin1PatchBase, head: fixture.commitLatin1Patch,
    paths: [UNDO_PREVIEW_LATIN1_PATH], singleWriter: true,
  });

  await fixture.git(["switch", "main"]);
  const before = await snapshotState(fixture.root, fixture.git);

  const msgPreview = await createUndoPreview(repo, {
    task: taskId, record: recLatin1Msg, commit: fixture.commitLatin1Message, target: fixture.commitLatin1MessageTarget,
  });
  expect(msgPreview.report.outcome).toBe("clean");
  expect(msgPreview.report.reasonCode).toBe("REVERSAL_CLEAN");
  expect(msgPreview.report.parentCommit).toBe(fixture.base);
  expect(msgPreview.report.cleanup).toEqual({ preview: "removed", validation: "removed" });
  expect(undoPreviewExitCode(msgPreview.report)).toBe(0);

  const patchPreview = await createUndoPreview(repo, {
    task: taskId, record: recLatin1Patch, commit: fixture.commitLatin1Patch, target: fixture.commitLatin1PatchTarget,
    patchExported: true,
  });
  expect(patchPreview.report.outcome).toBe("clean");
  expect(patchPreview.report.reasonCode).toBe("REVERSAL_CLEAN");
  expect(patchPreview.report.parentCommit).toBe(fixture.commitLatin1PatchBase);
  expect(undoPreviewExitCode(patchPreview.report)).toBe(0);
  const patchBuf = patchPreview.patchBytes!;
  expect(patchBuf.includes(Buffer.from("GIT binary patch", "ascii"))).toBe(false);
  expect(patchBuf.includes(0xe9)).toBe(true);
  expect(patchPreview.report.patch?.byteLength).toBe(patchBuf.length);
  expect(patchPreview.report.patch?.sha256).toBe(createHash("sha256").update(patchBuf).digest("hex"));

  const patchFile = join(temp, "latin1.patch");
  await writeFile(patchFile, patchBuf);
  const checkRoot = join(temp, "latin1 apply check");
  await mkdir(checkRoot);
  await runFile("git", ["init", "--template=", "--object-format=sha1"], { cwd: checkRoot, windowsHide: true });
  await runFile("git", ["fetch", "--no-tags", "--", fixture.root, fixture.commitLatin1PatchTarget], { cwd: checkRoot, windowsHide: true });
  await runFile("git", ["checkout", "--detach", fixture.commitLatin1PatchTarget, "--"], { cwd: checkRoot, windowsHide: true });
  await runFile("git", ["apply", "--check", "--index", "--whitespace=nowarn", "--", patchFile], { cwd: checkRoot, windowsHide: true });
  await runFile("git", ["apply", "--index", "--whitespace=nowarn", "--", patchFile], { cwd: checkRoot, windowsHide: true });
  expect(await readFile(join(checkRoot, UNDO_PREVIEW_LATIN1_PATH))).toEqual(UNDO_PREVIEW_LATIN1_BASE_BYTES);
  expect(await readFile(join(checkRoot, "src/latin1-patch-keep.mjs"), "utf8")).toBe("export const keepLatin1Adjacent = true;\n");

  expect(await snapshotState(fixture.root, fixture.git)).toEqual(before);
});
