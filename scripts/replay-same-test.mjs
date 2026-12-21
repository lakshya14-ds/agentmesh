import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { log } from "node:console";
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { sameTestReplaySchema } from "@agentmesh/contracts";
import { createSameTestReplayFixture, expectedTest, replayTestPath } from "../fixtures/same-test-replay-demo.ts";

const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), "AgentMesh AM-28 replay "));
const fixture = await createSameTestReplayFixture(join(temporary, "source checkout"));
const { root, git, fail, pass, testAt, missingArtifact, unrelated, setupError, slow, skipped,
  premature, fakeAssertion, unsupportedOutput, interrupted, mutation } = fixture;
const exports = join(temporary, "JSON receipts");
await mkdir(exports);

function invoke(args, code) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8", windowsHide: true, timeout: 40_000 });
  assert.ifError(result.error);
  assert.equal(result.status, code, args.join(" ") + "\n" + result.stderr + "\n" + result.stdout);
  return result.stdout;
}

invoke(["init"], 0);
await writeFile(join(root, ".agentmesh", "checks.json"), JSON.stringify({
  schemaVersion: 1, checks: {
    unit: { command: "node", args: ["--test", replayTestPath] },
    quick: { command: "node", args: ["--test", replayTestPath], timeoutMs: 1_500 },
    unsupported: { command: "node", args: ["-e", "process.exit(0)"] },
  },
}));

// Seed ordinary evidence at the artifact commit and leave a dirty, unrelated source file.
invoke(["check", "--name", "unit"], 0);
await writeFile(join(root, "unrelated local note.txt"), "Keep this source edit.\n");
const scope = await snapshotSource();
const baseArgs = (left, right, check, selected, at) => [
  "same-test-replay", "--base", left, "--head", right, "--test-at", at,
  "--test-path", replayTestPath, "--name", check, "--expect-failure", selected,
];
async function snapshotSource() {
  const state = join(root, ".agentmesh");
  const logs = await readdir(join(state, "logs"));
  const evidence = await readdir(join(state, "evidence"));
  return {
    head: await git("rev-parse", "HEAD"),
    branch: await git("rev-parse", "--abbrev-ref", "HEAD"),
    refs: await git("for-each-ref", "--format=%(refname) %(objectname)"),
    status: await git("status", "--porcelain=v1"),
    index: await readFile(join(root, ".git", "index")),
    tests: await readFile(join(root, replayTestPath)),
    localNote: await readFile(join(root, "unrelated local note.txt")),
    checkConfig: await readFile(join(state, "checks.json")),
    evidence: await Promise.all(evidence.sort().map(async (name) => [name, await readFile(join(state, "evidence", name))])),
    logs: await Promise.all(logs.sort().map(async (name) => [name, await readFile(join(state, "logs", name))])),
  };
}

const results = [];
async function replay(label, left, right, verdict, options = {}) {
  const { check = "unit", selected = expectedTest, at = testAt, reason, side = "base", expectedCleanup = ["removed", "removed"] } = options;
  const path = join(exports, label + ".json");
  const args = baseArgs(left, right, check, selected, at);
  invoke([...args, "--out", path], verdict === "inconclusive" ? 3 : 0);
  const json = await readFile(path, "utf8");
  const report = sameTestReplaySchema.parse(JSON.parse(json));
  assert.equal(report.comparison.verdict, verdict, json);
  assert.deepEqual([report.base.cleanup, report.head.cleanup], expectedCleanup, json);
  assert.ok(!json.includes("localLogRef") && !json.includes("stack") && !json.includes(temporary));
  if (reason) assert.equal(report[side].reasonCode, reason, json);
  assert.deepEqual(await snapshotSource(), scope);
  results.push({ label, path, verdict, base: report.base.reasonCode, head: report.head.reasonCode,
    cleanup: [report.base.cleanup, report.head.cleanup] });
  return { report, json, path, args };
}

const success = await replay("expected failure to pass", fail, pass, "expected-fail-to-pass");
for (const side of [success.report.base, success.report.head]) {
  assert.equal(side.artifactBefore, success.report.artifact.sha256);
  assert.equal(side.artifactAfter, success.report.artifact.sha256);
}
assert.notEqual(await git("rev-parse", `${fail}:${replayTestPath}`), await git("rev-parse", `${pass}:${replayTestPath}`));
assert.notEqual(success.report.artifact.blob, await git("rev-parse", `${fail}:${replayTestPath}`));
assert.notEqual(success.report.artifact.blob, await git("rev-parse", `${pass}:${replayTestPath}`));
await replay("pass to pass", pass, testAt, "pass-to-pass");
await replay("fail to fail", fail, fail, "fail-to-fail");
await replay("unrelated failure", unrelated, pass, "inconclusive", { reason: "UNRELATED_ASSERTION" });
await replay("import setup error", setupError, pass, "inconclusive", { reason: "TEST_SETUP_OR_EXECUTION_FAILED" });
await replay("selected test skipped", skipped, pass, "inconclusive", { reason: "TEST_SKIPPED" });
await replay("selected test missing", pass, pass, "inconclusive", { selected: "absent test", reason: "TEST_NOT_DISCOVERED" });
await replay("untrusted stdout", premature, pass, "inconclusive", { reason: "TEST_SETUP_OR_EXECUTION_FAILED" });
await replay("assertion-shaped error", fakeAssertion, pass, "inconclusive", { reason: "TEST_SETUP_OR_EXECUTION_FAILED" });
await replay("unsupported nested observations", unsupportedOutput, pass, "inconclusive", { reason: "UNTRUSTWORTHY_OUTPUT" });
await replay("timeout", slow, pass, "inconclusive", { check: "quick", reason: "TEST_TIMEOUT" });
await replay("scratch mutation", mutation, pass, "inconclusive", { reason: "SNAPSHOT_CHANGED" });
if (process.platform !== "win32") {
  await replay("interrupted child", interrupted, pass, "inconclusive", { reason: "TEST_INTERRUPTED" });
}
await replay("missing endpoint", "a".repeat(40), pass, "inconclusive", {
  reason: "COMMIT_UNAVAILABLE", expectedCleanup: ["not-created", "removed"],
});
await replay("missing artifact commit", fail, pass, "inconclusive", {
  at: "a".repeat(40), reason: "ARTIFACT_COMMIT_UNAVAILABLE", expectedCleanup: ["not-created", "not-created"],
});
await replay("missing artifact path", fail, pass, "inconclusive", {
  at: missingArtifact, reason: "ARTIFACT_MISSING", expectedCleanup: ["not-created", "not-created"],
});
await replay("unsupported invocation", fail, pass, "inconclusive", {
  check: "unsupported", reason: "UNSUPPORTED_CHECK", expectedCleanup: ["not-created", "not-created"],
});
invoke([...success.args, "--out", success.path], 2);
assert.equal(await readFile(success.path, "utf8"), success.json);
invoke([...success.args, "--out", join(root, ".agentmesh", "protected.json")], 2);
invoke([...success.args, "--test-path", "../outside.mjs"], 2);
assert.deepEqual(await snapshotSource(), scope);

log(JSON.stringify({
  root, exports,
  commits: { fail, pass, testAt, missingArtifact, unrelated, setupError, slow, skipped,
    premature, fakeAssertion, unsupportedOutput, interrupted, mutation },
  results,
}, null, 2));
