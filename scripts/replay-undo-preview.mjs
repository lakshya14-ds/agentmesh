import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import console from "node:console";
import { createHash } from "node:crypto";
import { access, appendFile, cp, mkdir, mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import {
  createUndoPreviewFixture,
  UNDO_PREVIEW_CONFIG_PATH,
  UNDO_PREVIEW_LATIN1_BASE_BYTES,
  UNDO_PREVIEW_LATIN1_PATH,
  UNDO_PREVIEW_SPACED_PATH,
} from "../fixtures/undo-preview-demo.ts";

const runFile = promisify(execFile);
const cli = resolve("packages/cli/dist/index.js");
const taskId = "AM29-keep-one-undo-one";

async function runCli(cwd, args) {
  try {
    const { stdout, stderr } = await runFile(process.execPath, [cli, ...args], {
      cwd, windowsHide: true, timeout: 60_000,
    });
    return { code: 0, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (error) {
    return {
      code: typeof error.code === "number" ? error.code : -1,
      stdout: String(error.stdout ?? "").trim(),
      stderr: String(error.stderr ?? "").trim(),
    };
  }
}

async function runGit(cwd, args) {
  const { stdout } = await runFile("git", ["-c", "core.autocrlf=false", ...args], {
    cwd, windowsHide: true, timeout: 30_000,
  });
  return stdout.trim();
}

async function snapshotSource(root) {
  const head = await runGit(root, ["rev-parse", "HEAD"]);
  const refs = await runGit(root, ["show-ref"]);
  const status = await runGit(root, ["--no-optional-locks", "status", "--porcelain=v1", "--untracked-files=all"]);
  const index = await readFile(join(root, ".git", "index"));
  const evidence = (await readdir(join(root, ".agentmesh", "evidence")).catch(() => [])).sort();
  return { head, refs, status, indexHash: index.toString("base64"), evidence };
}

const parent = await mkdtemp(join(tmpdir(), "agentmesh am29 replay "));
const fixture = await createUndoPreviewFixture(join(parent, "source with spaces"));
const outDir = join(parent, "artifacts dir");
const validationRoot = join(parent, "validation checkout");
const shallowRoot = join(parent, "shallow checkout");
await mkdir(outDir, { recursive: true });
await mkdir(validationRoot, { recursive: true });

// 1. Initialize and record two adjacent single-parent commits through the compiled AM-25 CLI.
assert.equal((await runCli(fixture.root, ["init"])).code, 0);
const begin = await runCli(fixture.root, [
  "contribution", "begin", "--task", taskId,
  "--title", "Keep one, undo one fixture",
  "--goal", "Preview reversing commit A while keeping adjacent commit B",
]);
assert.equal(begin.code, 0);

await fixture.git(["switch", "--detach", fixture.commitA]);
const recA = await runCli(fixture.root, [
  "contribution", "record-edit", "--task", taskId, "--tool", "fixture-agent-a", "--role", "implement",
  "--base", fixture.base, "--head", fixture.commitA,
  "--paths", UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH, "--single-writer",
]);
assert.equal(recA.code, 0, recA.stderr);

await fixture.git(["switch", "--detach", fixture.commitB]);
const recB = await runCli(fixture.root, [
  "contribution", "record-edit", "--task", taskId, "--tool", "fixture-agent-b", "--role", "implement",
  "--base", fixture.commitA, "--head", fixture.commitB,
  "--paths", UNDO_PREVIEW_CONFIG_PATH, "src/adjacent.mjs", "--single-writer",
]);
assert.equal(recB.code, 0, recB.stderr);

await fixture.git(["switch", "--detach", fixture.commitMerge]);
const recMerge = await runCli(fixture.root, [
  "contribution", "record-edit", "--task", taskId, "--tool", "fixture-merge", "--role", "implement",
  "--base", fixture.commitB, "--head", fixture.commitMerge,
]);
assert.equal(recMerge.code, 0, recMerge.stderr);

await fixture.git(["switch", "--detach", fixture.commitLatin1Message]);
const recLatin1Msg = await runCli(fixture.root, [
  "contribution", "record-edit", "--task", taskId, "--tool", "fixture-latin1-msg", "--role", "implement",
  "--base", fixture.base, "--head", fixture.commitLatin1Message,
  "--paths", "src/latin1-msg.mjs", "--single-writer",
]);
assert.equal(recLatin1Msg.code, 0, recLatin1Msg.stderr);

await fixture.git(["switch", "--detach", fixture.commitLatin1Patch]);
const recLatin1Patch = await runCli(fixture.root, [
  "contribution", "record-edit", "--task", taskId, "--tool", "fixture-latin1-patch", "--role", "implement",
  "--base", fixture.commitLatin1PatchBase, "--head", fixture.commitLatin1Patch,
  "--paths", UNDO_PREVIEW_LATIN1_PATH, "--single-writer",
]);
assert.equal(recLatin1Patch.code, 0, recLatin1Patch.stderr);

await fixture.git(["switch", "main"]);
const beforeAll = await snapshotSource(fixture.root);

// 2. Clean preview: undo commit A at commit B.
const cleanJsonPath = join(outDir, "clean-preview.json");
const cleanPatchPath = join(outDir, "undo-commit-a.patch");
const clean = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recA.stdout,
  "--commit", fixture.commitA, "--target", fixture.commitB,
  "--out", cleanJsonPath, "--patch-out", cleanPatchPath,
]);
assert.equal(clean.code, 0, clean.stderr);
const cleanReport = JSON.parse(await readFile(cleanJsonPath, "utf8"));
assert.equal(cleanReport.outcome, "clean");
assert.equal(cleanReport.reasonCode, "REVERSAL_CLEAN");
assert.equal(cleanReport.parentCommit, fixture.base);
assert.deepEqual(cleanReport.patch.affectedPaths, [UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH]);
assert.deepEqual(cleanReport.cleanup, { preview: "removed", validation: "removed" });
assert.ok(!JSON.stringify(cleanReport).includes(fixture.root), "portable report leaked local fixture root");
assert.deepEqual(await snapshotSource(fixture.root), beforeAll);

// Verify the patch ONLY in a separate validation checkout at target B.
await runGit(validationRoot, ["init", "--template=", "--object-format=sha1"]);
await runGit(validationRoot, ["fetch", "--no-tags", "--", fixture.root, fixture.commitB]);
await runGit(validationRoot, ["checkout", "--detach", fixture.commitB, "--"]);
await runGit(validationRoot, ["apply", "--check", "--index", "--whitespace=nowarn", "--", cleanPatchPath]);
await runGit(validationRoot, ["apply", "--index", "--whitespace=nowarn", "--", cleanPatchPath]);
const validatedConfig = await readFile(join(validationRoot, UNDO_PREVIEW_CONFIG_PATH), "utf8");
const validatedNotes = await readFile(join(validationRoot, UNDO_PREVIEW_SPACED_PATH), "utf8");
const validatedAdjacent = await readFile(join(validationRoot, "src/adjacent.mjs"), "utf8");
assert.match(validatedConfig, /maxSeats:\s*10/u, "selected edit A (maxSeats: 6) was not undone");
assert.match(validatedConfig, /retries:\s*5/u, "adjacent edit B (retries: 5) did not survive");
assert.equal(validatedNotes, "# Feature notes\n\nBaseline summary.\n");
assert.equal(validatedAdjacent, "export const adjacentFeature = true;\n");

// 3. Conflict preview: undo commit A at overlapping conflict commit C (patch withheld).
const conflictJsonPath = join(outDir, "conflict-preview.json");
const conflictPatchPath = join(outDir, "conflict-withheld.patch");
const conflict = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recA.stdout,
  "--commit", fixture.commitA, "--target", fixture.commitConflict,
  "--out", conflictJsonPath, "--patch-out", conflictPatchPath,
]);
assert.equal(conflict.code, 0, conflict.stderr);
const conflictReport = JSON.parse(await readFile(conflictJsonPath, "utf8"));
assert.equal(conflictReport.outcome, "conflict");
assert.equal(conflictReport.reasonCode, "REVERSAL_CONFLICT");
assert.deepEqual(conflictReport.conflictPaths, [UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH]);
assert.equal(conflictReport.patch, null);
await assert.rejects(access(conflictPatchPath), { code: "ENOENT" });

// 4. Empty reversal: undo commit A after it was already reverted.
const emptyJsonPath = join(outDir, "empty-preview.json");
const empty = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recA.stdout,
  "--commit", fixture.commitA, "--target", fixture.commitAlreadyReverted,
  "--out", emptyJsonPath,
]);
assert.equal(empty.code, 0, empty.stderr);
assert.equal(JSON.parse(await readFile(emptyJsonPath, "utf8")).reasonCode, "REVERSAL_EMPTY");

// 5. Explicit refusals: merge commit, missing commit, unrelated target, mismatched record.
const mergeJsonPath = join(outDir, "merge-refused.json");
const mergeRes = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recMerge.stdout,
  "--commit", fixture.commitMerge, "--target", fixture.commitMerge, "--out", mergeJsonPath,
]);
assert.equal(mergeRes.code, 2);
assert.equal(JSON.parse(await readFile(mergeJsonPath, "utf8")).reasonCode, "MERGE_COMMIT");

const missingJsonPath = join(outDir, "missing-commit.json");
const missingRes = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recA.stdout,
  "--commit", fixture.commitA, "--target", "f".repeat(40), "--out", missingJsonPath,
]);
assert.equal(missingRes.code, 2);
assert.equal(JSON.parse(await readFile(missingJsonPath, "utf8")).reasonCode, "TARGET_UNAVAILABLE");

const divergedJsonPath = join(outDir, "unrelated-target.json");
const divergedRes = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recA.stdout,
  "--commit", fixture.commitA, "--target", fixture.commitDiverged, "--out", divergedJsonPath,
]);
assert.equal(divergedRes.code, 2);
assert.equal(JSON.parse(await readFile(divergedJsonPath, "utf8")).reasonCode, "TARGET_NOT_DESCENDANT");

const mismatchJsonPath = join(outDir, "record-mismatch.json");
const mismatchRes = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recB.stdout,
  "--commit", fixture.commitA, "--target", fixture.commitB, "--out", mismatchJsonPath,
]);
assert.equal(mismatchRes.code, 2);
assert.equal(JSON.parse(await readFile(mismatchJsonPath, "utf8")).reasonCode, "RECORD_COMMIT_MISMATCH");

// 6. Shallow clone: parent of commit B missing -> HISTORY_INCOMPLETE (exit 3).
await runGit(parent, ["clone", "--no-local", "--depth=1", "--branch", "fixture-b", fixture.root, shallowRoot]);
await mkdir(join(shallowRoot, ".git", "info"), { recursive: true });
await appendFile(join(shallowRoot, ".git", "info", "exclude"), "\n.agentmesh/\n");
await cp(join(fixture.root, ".agentmesh"), join(shallowRoot, ".agentmesh"), { recursive: true });
const shallowJsonPath = join(outDir, "shallow-history.json");
const shallowRes = await runCli(shallowRoot, [
  "undo-preview", "--task", taskId, "--record", recB.stdout,
  "--commit", fixture.commitB, "--target", fixture.commitB, "--out", shallowJsonPath,
]);
assert.equal(shallowRes.code, 3);
assert.equal(JSON.parse(await readFile(shallowJsonPath, "utf8")).reasonCode, "HISTORY_INCOMPLETE");

// 7. Existing --out refusal preserves original file and source state.
const originalCleanBytes = await readFile(cleanJsonPath, "utf8");
const overwrite = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recA.stdout,
  "--commit", fixture.commitA, "--target", fixture.commitB, "--out", cleanJsonPath,
]);
assert.equal(overwrite.code, 2);
assert.equal(await readFile(cleanJsonPath, "utf8"), originalCleanBytes);

// 8. Legacy ISO-8859-1 commit message regression (raw byte 0xE9 in commit object).
const { stdout: rawLatin1CommitObj } = await runFile(
  "git", ["--no-optional-locks", "cat-file", "commit", fixture.commitLatin1Message],
  { cwd: fixture.root, encoding: "buffer", windowsHide: true },
);
assert.ok(rawLatin1CommitObj.includes(Buffer.from("encoding ISO-8859-1\n", "ascii")), "missing encoding header");
assert.ok(rawLatin1CommitObj.includes(0xe9), "missing raw 0xE9 byte in commit message");
const latin1MsgJsonPath = join(outDir, "latin1-commit-msg.json");
const latin1MsgPatchPath = join(outDir, "latin1-commit-msg.patch");
const latin1MsgRes = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recLatin1Msg.stdout,
  "--commit", fixture.commitLatin1Message, "--target", fixture.commitLatin1MessageTarget,
  "--out", latin1MsgJsonPath, "--patch-out", latin1MsgPatchPath,
]);
assert.equal(latin1MsgRes.code, 0, latin1MsgRes.stderr);
const latin1MsgReport = JSON.parse(await readFile(latin1MsgJsonPath, "utf8"));
assert.equal(latin1MsgReport.outcome, "clean");
assert.equal(latin1MsgReport.reasonCode, "REVERSAL_CLEAN");
assert.equal(latin1MsgReport.parentCommit, fixture.base);
assert.deepEqual(latin1MsgReport.cleanup, { preview: "removed", validation: "removed" });
assert.deepEqual(await snapshotSource(fixture.root), beforeAll);

// 9. Raw Latin-1 text edit patch regression (byte 0xE9 preserved through export and validation).
const latin1PatchJsonPath = join(outDir, "latin1-patch.json");
const latin1PatchPath = join(outDir, "latin1-patch.patch");
const latin1PatchRes = await runCli(fixture.root, [
  "undo-preview", "--task", taskId, "--record", recLatin1Patch.stdout,
  "--commit", fixture.commitLatin1Patch, "--target", fixture.commitLatin1PatchTarget,
  "--out", latin1PatchJsonPath, "--patch-out", latin1PatchPath,
]);
assert.equal(latin1PatchRes.code, 0, latin1PatchRes.stderr);
const latin1PatchReport = JSON.parse(await readFile(latin1PatchJsonPath, "utf8"));
assert.equal(latin1PatchReport.outcome, "clean");
assert.equal(latin1PatchReport.reasonCode, "REVERSAL_CLEAN");
assert.equal(latin1PatchReport.parentCommit, fixture.commitLatin1PatchBase);
const latin1PatchBuf = await readFile(latin1PatchPath);
assert.ok(!latin1PatchBuf.includes(Buffer.from("GIT binary patch", "ascii")), "expected an ordinary text diff");
assert.ok(latin1PatchBuf.includes(0xe9), "exported patch dropped Latin-1 byte 0xE9");
assert.equal(latin1PatchBuf.length, latin1PatchReport.patch.byteLength);
assert.equal(createHash("sha256").update(latin1PatchBuf).digest("hex"), latin1PatchReport.patch.sha256);

const latin1ValidationRoot = join(parent, "validation latin1 checkout");
await mkdir(latin1ValidationRoot, { recursive: true });
await runGit(latin1ValidationRoot, ["init", "--template=", "--object-format=sha1"]);
await runGit(latin1ValidationRoot, ["fetch", "--no-tags", "--", fixture.root, fixture.commitLatin1PatchTarget]);
await runGit(latin1ValidationRoot, ["checkout", "--detach", fixture.commitLatin1PatchTarget, "--"]);
await runGit(latin1ValidationRoot, ["apply", "--check", "--index", "--whitespace=nowarn", "--", latin1PatchPath]);
await runGit(latin1ValidationRoot, ["apply", "--index", "--whitespace=nowarn", "--", latin1PatchPath]);
assert.deepEqual(await readFile(join(latin1ValidationRoot, UNDO_PREVIEW_LATIN1_PATH)), UNDO_PREVIEW_LATIN1_BASE_BYTES);
assert.equal(await readFile(join(latin1ValidationRoot, "src/latin1-patch-keep.mjs"), "utf8"), "export const keepLatin1Adjacent = true;\n");

// Confirm receiving checkout, refs, index bytes, status, and evidence never changed.
assert.deepEqual(await snapshotSource(fixture.root), beforeAll);

console.log(JSON.stringify({
  root: fixture.root,
  validationRoot,
  latin1ValidationRoot,
  outDir,
  commits: {
    base: fixture.base,
    commitA: fixture.commitA,
    commitB: fixture.commitB,
    commitConflict: fixture.commitConflict,
    commitAlreadyReverted: fixture.commitAlreadyReverted,
    commitDiverged: fixture.commitDiverged,
    commitMerge: fixture.commitMerge,
    commitLatin1Message: fixture.commitLatin1Message,
    commitLatin1MessageTarget: fixture.commitLatin1MessageTarget,
    commitLatin1PatchBase: fixture.commitLatin1PatchBase,
    commitLatin1Patch: fixture.commitLatin1Patch,
    commitLatin1PatchTarget: fixture.commitLatin1PatchTarget,
  },
  taskId,
  records: {
    commitA: recA.stdout,
    commitB: recB.stdout,
    commitMerge: recMerge.stdout,
    commitLatin1Message: recLatin1Msg.stdout,
    commitLatin1Patch: recLatin1Patch.stdout,
  },
  artifacts: {
    cleanJson: cleanJsonPath,
    cleanPatch: cleanPatchPath,
    conflictJson: conflictJsonPath,
    emptyJson: emptyJsonPath,
    mergeJson: mergeJsonPath,
    missingJson: missingJsonPath,
    divergedJson: divergedJsonPath,
    mismatchJson: mismatchJsonPath,
    shallowJson: shallowJsonPath,
    latin1MsgJson: latin1MsgJsonPath,
    latin1MsgPatch: latin1MsgPatchPath,
    latin1PatchJson: latin1PatchJsonPath,
    latin1PatchFile: latin1PatchPath,
  },
  validatedResult: {
    maxSeatsRestoredTo10: /maxSeats:\s*10/u.test(validatedConfig),
    retriesKeptAt5: /retries:\s*5/u.test(validatedConfig),
    adjacentModuleIntact: validatedAdjacent === "export const adjacentFeature = true;\n",
    spacedNotesRestored: validatedNotes === "# Feature notes\n\nBaseline summary.\n",
    latin1MsgParentMatched: latin1MsgReport.parentCommit === fixture.base,
    latin1PatchByte0xE9Preserved: latin1PatchBuf.includes(0xe9),
    latin1PatchOrdinaryTextDiff: !latin1PatchBuf.includes(Buffer.from("GIT binary patch", "ascii")),
    latin1PatchDigestMatched: createHash("sha256").update(latin1PatchBuf).digest("hex") === latin1PatchReport.patch.sha256,
  },
}, null, 2));
