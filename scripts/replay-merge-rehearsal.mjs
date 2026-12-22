import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { mergeRehearsalSchema } from "@agentmesh/contracts";
import { createReconciliationFixture } from "../fixtures/reconciliation-demo.ts";

const exec = promisify(execFile);
const root = await mkdtemp(join(tmpdir(), "agentmesh merge rehearsal "));
const scratchParent = await realpath(await mkdir(join(root, "scratch space"), { recursive: true }));
const auditFile = join(root, "invocations.jsonl");
const auditor = join(root, "seat check auditor.mjs");
const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));
const fixture = await createReconciliationFixture(join(root, "Seats fixture"));
const { base, a, b, c } = fixture.commits;
const { receiving, left: source } = fixture.worktrees;
const checkName = "seat-policy";

const gitEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/iu.test(key))),
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(root, "empty-config"), GIT_ALLOW_PROTOCOL: "file",
  GIT_AUTHOR_DATE: "2026-12-21T05:05:00Z", GIT_COMMITTER_DATE: "2026-12-21T05:05:00Z",
};

async function git(cwd, ...args) {
  const { stdout } = await exec("git", ["--no-optional-locks", "-c", "core.autocrlf=false",
    "-c", "user.name=AgentMesh Fixture", "-c", "user.email=fixture@agentmesh.invalid", ...args],
  { cwd, env: gitEnv, timeout: 20_000, windowsHide: true });
  return stdout.replace(/\r?\n$/u, "");
}

async function invoke(cwd, args, expectedExit = 0) {
  const result = await exec(process.execPath, [cli, ...args], {
    cwd, env: { ...gitEnv, TMP: scratchParent, TEMP: scratchParent, TMPDIR: scratchParent },
    timeout: 90_000, windowsHide: true,
  }).then((value) => ({ ...value, code: 0 }), (error) => error);
  assert.equal(result.code, expectedExit, result.stderr || result.message);
  assert.deepEqual(await readdir(scratchParent), [], "Scratch roots must be removed after each command");
  return result;
}

await writeFile(auditFile, "");
await writeFile(auditor, [
  'import { appendFileSync } from "node:fs";',
  'import { execFileSync, spawnSync } from "node:child_process";',
  'const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();',
  'const tested = spawnSync(process.execPath, ["--test", "--test-isolation=none", "--test-reporter=tap", "src/seat-policy.test.mjs"], { encoding: "utf8" });',
  'const line = tested.stdout?.split(/\\r?\\n/).find((row) => /^(?:not )?ok 1 - the default fits within the maximum$/.test(row));',
  'if (!line || tested.error || tested.status === null) throw new Error("Expected actual seat-policy test result");',
  'appendFileSync(process.argv[2], JSON.stringify({ commit: git("rev-parse", "HEAD"),',
  '  parents: git("show", "-s", "--format=%P").split(" ").filter(Boolean), tree: git("rev-parse", "HEAD^{tree}"),',
  '  result: line.startsWith("ok ") ? "passed" : "failed", assertion: tested.stdout.includes("Default 8 exceeds maximum 6."),',
  '  root: process.cwd() }) + "\\n");',
  'process.exitCode = tested.status;',
].join("\n"));

async function configure(cwd) {
  await invoke(cwd, ["init"]);
  await writeFile(join(cwd, ".agentmesh", "checks.json"), JSON.stringify({
    schemaVersion: 1,
    checks: {
      [checkName]: { command: "node", args: [auditor, auditFile], timeoutMs: 10_000 },
      timeout: { command: "node", args: ["-e", "setInterval(() => {}, 1000)"], timeoutMs: 100 },
    },
  }));
}

await git(receiving, "switch", "--detach", base);
await writeFile(join(receiving, "src", "max-seats.mjs"), "export const maxSeats = 9;\n");
await git(receiving, "commit", "-am", "Competing maximum");
const conflicting = await git(receiving, "rev-parse", "HEAD");
await git(receiving, "switch", "--detach", base);
await writeFile(join(receiving, "src", "default-seats.mjs"), "export const defaultSeats = 5;\n");
await git(receiving, "commit", "-am", "Compatible default");
const passing = await git(receiving, "rev-parse", "HEAD");
await git(receiving, "branch", "compatible-tip", passing);
const unrelated = await git(receiving, "commit-tree", `${base}^{tree}`, "-m", "Unrelated root");
const expectedPassingTree = await git(receiving, "merge-tree", "--write-tree", a, passing);

await configure(source);
await writeFile(join(source, "docs", "seats.md"), "Staged change\n");
await git(source, "add", "--", "docs/seats.md");
await writeFile(join(source, "docs", "seats.md"), "Unstaged change\n");
await writeFile(join(source, "untracked notes.txt"), "Local note\n");
await writeFile(join(source, ".agentmesh", "evidence", "private.txt"), "Private evidence\n");
const indexPath = await git(source, "rev-parse", "--path-format=absolute", "--git-path", "index");
const commonDir = await git(source, "rev-parse", "--path-format=absolute", "--git-common-dir");

async function bytesUnder(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map(({ parentPath, name }) => join(parentPath, name)).sort();
  return Promise.all(files.map(async (file) => [file, await readFile(file)]));
}

async function sourceState() {
  return {
    head: await git(source, "rev-parse", "HEAD"),
    refs: await git(source, "for-each-ref", "--format=%(refname) %(objectname)"),
    status: await git(source, "status", "--porcelain=v1", "-z", "--untracked-files=all"),
    objects: await git(source, "count-objects", "-v"),
    index: await readFile(indexPath),
    tracked: await bytesUnder(join(source, "src")),
    notes: await readFile(join(source, "docs", "seats.md")),
    untracked: await readFile(join(source, "untracked notes.txt")),
    state: await bytesUnder(join(source, ".agentmesh")),
  };
}
const original = await sourceState();

async function run(cwd, left, right, { exit = 0, name = checkName, output, observed } = {}) {
  await writeFile(auditFile, "");
  const args = ["merge-rehearsal", "--left", left, "--right", right, "--name", name];
  if (output) args.push("--out", output);
  const result = await invoke(cwd, args, exit);
  if (output) assert.equal(result.stdout, "");
  const receipt = mergeRehearsalSchema.parse(JSON.parse(output ? await readFile(output, "utf8") : result.stdout));
  const runs = (await readFile(auditFile, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
  assert.deepEqual(receipt.inputs, { left, right, direction: "right-into-left" });
  assert.deepEqual(runs.map(({ commit }) => commit), observed.map((side) =>
    side === "combined" ? receipt.trial.synthetic.commit : receipt.inputs[side]));
  assert.equal(new Set(runs.map((row) => row.root)).size, runs.length, "Each check must run in a different scratch");
  for (const [i, row] of runs.entries()) {
    const role = observed[i];
    const observation = role === "combined" ? receipt.combined : receipt[role].observation;
    assert.equal(observation.process.status, row.result);
    assert.equal(observation.startHead, row.commit);
    assert.equal(observation.endHead, row.commit);
    if (role === "combined") {
      assert.deepEqual(row.parents, [left, right]);
      assert.deepEqual(receipt.trial.synthetic, { commit: row.commit, parents: row.parents, tree: row.tree });
    }
  }
  return { receipt, runs };
}

try {
  const sample = join(root, "combined failure.json");
  const failed = await run(source, a, b, { output: sample, observed: ["left", "right", "combined"] });
  assert.equal(failed.receipt.trial.outcome, "clean");
  assert.equal(failed.receipt.trial.synthetic.tree, await git(source, "rev-parse", `${c}^{tree}`));
  assert.notEqual(failed.receipt.trial.synthetic.commit, c);
  assert.deepEqual(failed.receipt.history, { status: "common", bases: [base] });
  assert.deepEqual(failed.runs.map(({ result }) => result), ["passed", "passed", "failed"]);
  assert.equal(failed.runs[2].assertion, true);

  const conflict = await run(source, a, conflicting, { observed: ["left", "right"] });
  assert.equal(conflict.receipt.trial.outcome, "conflict");
  assert.deepEqual(conflict.receipt.trial.conflictPaths, ["src/max-seats.mjs"]);
  assert.equal(conflict.receipt.combined.process, null);
  assert.deepEqual(conflict.runs.map(({ result }) => result), ["passed", "passed"]);

  const passed = await run(source, a, passing, { observed: ["left", "right", "combined"] });
  assert.equal(passed.receipt.trial.outcome, "clean");
  assert.equal(passed.receipt.trial.synthetic.tree, expectedPassingTree);
  assert.deepEqual(passed.runs.map(({ result }) => result), ["passed", "passed", "passed"]);

  const integrated = await run(source, c, a, { observed: ["left", "right"] });
  assert.equal(integrated.receipt.trial.reasonCode, "RIGHT_ALREADY_IN_LEFT");
  assert.equal(integrated.receipt.trial.synthetic, null);

  const missing = await run(source, a, "a".repeat(40), { exit: 3, observed: ["left"] });
  assert.equal(missing.receipt.trial.reasonCode, "INPUT_UNAVAILABLE");
  assert.equal(missing.receipt.right.observation.reasonCode, "COMMIT_UNAVAILABLE");
  const disconnected = await run(source, a, unrelated, { exit: 3, observed: ["left", "right"] });
  assert.equal(disconnected.receipt.trial.reasonCode, "HISTORY_UNRELATED");

  const shallow = join(root, "Shallow checkout");
  await git(root, "clone", "--no-local", "--depth", "1", "--branch", "agent-seat-limit", receiving, shallow);
  await git(shallow, "fetch", "--depth", "1", "origin", "refs/heads/agent-seat-default:refs/heads/incoming");
  await configure(shallow);
  const incomplete = await run(shallow, a, b, { exit: 3, observed: ["left", "right"] });
  assert.equal(incomplete.receipt.trial.reasonCode, "HISTORY_INCOMPLETE");

  const timed = await run(source, a, passing, { exit: 3, name: "timeout", observed: [] });
  assert.equal(timed.receipt.trial.outcome, "clean");
  for (const check of [timed.receipt.left.observation, timed.receipt.right.observation, timed.receipt.combined]) {
    assert.deepEqual(check.process, { status: "timed-out", exitCode: null });
    assert.equal(check.reasonCode, "CHECK_TIMEOUT");
  }

  const args = ["merge-rehearsal", "--left", a, "--right", b];
  await writeFile(auditFile, "");
  const unknown = await invoke(source, [...args, "--name", "unknown"], 2);
  assert.match(unknown.stderr, /CHECK_UNKNOWN/);
  const invalid = await invoke(source, [...args, "--name", "Invalid!"], 2);
  assert.match(invalid.stderr, /name/);
  await writeFile(join(shallow, ".agentmesh", "checks.json"), "{");
  const invalidConfig = await invoke(shallow, [...args, "--name", checkName], 2);
  assert.match(invalidConfig.stderr, /CHECK_CONFIG_INVALID/);
  for (const output of [sample, join(commonDir, "protected.json"), join(source, ".agentmesh", "protected.json"),
    join(source, "src", "seat-policy.test.mjs"), join(source, "untracked output.json")]) {
    const rejected = await invoke(source, [...args, "--name", checkName, "--out", output], 2);
    assert.match(rejected.stderr, /RECEIPT_OUTPUT_(?:EXISTS|PROTECTED|WOULD_DIRTY)/);
  }
  assert.equal(await readFile(auditFile, "utf8"), "", "Refused invocations must run zero checks");
  assert.deepEqual(await sourceState(), original);
  process.stdout.write(JSON.stringify({
    sample, fixture: fixture.commits, scenarios: {
      combinedFailure: { ...failed.receipt.inputs, merge: failed.receipt.trial.synthetic, checks: ["passed", "passed", "failed"] },
      conflict: { ...conflict.receipt.inputs, paths: conflict.receipt.trial.conflictPaths, checks: ["passed", "passed"] },
      combinedPass: { ...passed.receipt.inputs, merge: passed.receipt.trial.synthetic, checks: ["passed", "passed", "passed"] },
      integrated: integrated.receipt.trial.reasonCode, missing: missing.receipt.trial.reasonCode,
      unrelated: disconnected.receipt.trial.reasonCode, shallow: incomplete.receipt.trial.reasonCode,
      timeout: timed.receipt.combined.reasonCode,
    },
    preservation: "dirty linked source HEAD, refs, status, object counts, index bytes, files and .agentmesh state unchanged",
    outputRefusals: 5, scratchCleanup: "verified after every invocation",
  }, null, 2) + "\n");
} catch (error) {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
  throw error;
}
