import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const [worktree, stage] = process.argv.slice(2);
assert.ok(worktree && ["AM-25", "AM-26"].includes(stage));
const project = resolve(worktree);
const { createLimitFixture } = await import(pathToFileURL(join(project, "fixtures/limit-demo.ts")).href);
const cli = join(project, "packages/cli/dist/index.js");
const { root, commitA, commitB } = await createLimitFixture();
const artifacts = await mkdtemp(join(tmpdir(), "agentmesh contribution review exports "));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/iu.test(key)));
const call = async (file, args) => (await run(file, args, { cwd: root, timeout: 30_000, env })).stdout.trim();
const mesh = (...args) => call(process.execPath, [cli, ...args]);
const git = (...args) => call("git", ["--no-optional-locks", "-c", "user.name=AgentMesh Fixture",
  "-c", "user.email=fixture@agentmesh.invalid", ...args]);
const local = (name) => join(root, ".agentmesh", name);
const task = "AM31-" + stage;

await git("switch", "--detach", commitA);
await mesh("init");
await writeFile(local("checks.json"), JSON.stringify({
  schemaVersion: 1, checks: { unit: { command: "node", args: ["--test", "src/limit.test.mjs"] } },
}));
const session = await mesh("contribution", "begin", "--task", task, "--title", "AM-31 fixture", "--goal", "Verify the compiled route");
const check = JSON.parse(await mesh("contribution", "run-check", "--task", task, "--tool", "fixture runner", "--role", "check-run", "--name", "unit"));
assert.equal(check.outcome.status, "passed");
assert.equal(check.startCheckout.head, commitA);

async function checkpoint() {
  const sample = JSON.parse(await readFile(join(project, "packages/contracts/fixtures/v1/checkpoint.valid.json"), "utf8"));
  const input = { schemaVersion: 1, task: sample.task, authoringAgent: sample.authoringAgent,
    claims: sample.claims.filter(({ kind }) => kind === "test-passed").map((claim) => ({ ...claim, evidenceIds: [check.receiptId] })),
    constraints: [], failedAttempts: [], nextActions: ["Check freshness on the receiving checkout."] };
  const path = local("draft.json");
  await writeFile(path, JSON.stringify(input));
  return mesh("checkpoint", "--input", path);
}

if (stage === "AM-25") {
  const checkpointId = await checkpoint();
  await git("switch", "--detach", commitB);
  const edit = async (tool, ...flags) => mesh("contribution", "record-edit", "--task", task, "--tool", tool,
    "--role", "implement", "--base", commitA, "--head", commitB, "--paths", "src/limit.mjs", ...flags);
  await edit("fixture contributor", "--single-writer");
  await edit("unconfirmed fixture tool");
  await mesh("contribution", "record-review", "--task", task, "--tool", "fixture reviewer", "--role", "review", "--at", commitB, "--action", "inspected");
  const json = join(artifacts, "contribution.v1.json");
  const md = join(artifacts, "contribution.md");
  const exportArgs = ["contribution", "export", "--task", task, "--out", json, "--md-out", md, "--checkpoint", checkpointId];
  await mesh(...exportArgs);
  const exported = await readFile(json, "utf8");
  const receipt = JSON.parse(exported);
  assert.equal(receipt.kind, "contribution-receipt");
  assert.equal(receipt.sessionId, session);
  assert.equal(receipt.records.length, 4);
  assert.deepEqual(receipt.records.flatMap((record) => record.attribution ? [record.attribution] : []).sort(), ["Unknown", "declared"]);
  assert.deepEqual([...new Set(receipt.records.map((record) => record.role))].sort(), ["check-run", "implement", "review"]);
  assert.equal(receipt.checkReceipts.length, 1);
  assert.equal(receipt.checkReceipts[0].receiptId, check.receiptId);
  assert.match(await readFile(md, "utf8"), /AM-31 fixture/);
  await assert.rejects(mesh(...exportArgs), (error) => error.code === 3 && /EEXIST/u.test(error.stderr));
  await edit("second unconfirmed fixture tool");
  const secondJson = join(artifacts, "contribution-second.json");
  await mesh("contribution", "export", "--task", task, "--out", secondJson, "--md-out", join(artifacts, "contribution-second.md"));
  assert.equal(JSON.parse(await readFile(secondJson, "utf8")).records.length, 5);
  assert.equal(await readFile(json, "utf8"), exported);
  const verify = JSON.parse(await mesh("verify", checkpointId));
  assert.equal(verify.results[0].reasonCode, "TEST_COMMIT_CHANGED");
  console.log(JSON.stringify({ stage, records: 4, secondExportRecords: 5, boundChecks: 1, roles: ["check-run", "implement", "review"],
    attribution: ["declared", "Unknown"], repeatedExport: "refused without overwrite", receivingCheck: verify.results[0].reasonCode }));
} else {
  const checkpointId = await checkpoint();
  const marker = await mesh("review-delta", "mark", "--task", task, "--at", commitA, "--reviewer", "fixture reviewer",
    "--paths", "docs/limits.md", "src/limit.mjs", "src/limit.test.mjs", "--checkpoint", checkpointId);
  const compare = async () => JSON.parse(await mesh("review-delta", "compare", marker));
  const fresh = await compare();
  assert.equal(fresh.checkpointVerification.testResults[0].reasonCode, "TEST_PASS_MATCHED");
  await git("switch", "--detach", commitB);
  await git("rm", "--", "src/limit.test.mjs");
  await writeFile(join(root, "new notes.md"), "New path outside review scope.\n");
  await git("add", "--", "new notes.md");
  await git("commit", "--no-gpg-sign", "-m", "Fixture C: remove a reviewed path and add an unreviewed path");
  const delta = await compare();
  assert.equal(delta.ancestry, "descendant");
  assert.deepEqual(delta.paths.map(({ reasonCode }) => reasonCode).sort(), ["FILE_UNCHANGED", "PATH_CHANGED", "PATH_REMOVED"]);
  assert.deepEqual(delta.newPathsOutsideScope, ["new notes.md"]);
  assert.equal(delta.checkpointVerification.testResults[0].reasonCode, "TEST_COMMIT_CHANGED");

  const unrelatedPin = await git("commit-tree", commitA + "^{tree}", "-m", "Unrelated fixture root");
  await git("switch", "--detach", unrelatedPin);
  const unrelated = await compare();
  assert.equal(unrelated.ancestry, "target-not-descendant");
  assert.ok(unrelated.paths.every(({ reasonCode }) => reasonCode === "TARGET_NOT_DESCENDANT"));
  assert.equal(unrelated.newPathsOutsideScope, null);
  console.log(JSON.stringify({ stage, fresh: fresh.checkpointVerification.testResults[0].reasonCode,
    stale: delta.checkpointVerification.testResults[0].reasonCode, paths: delta.paths.map(({ reasonCode }) => reasonCode),
    newPathsOutsideScope: delta.newPathsOutsideScope, unrelated: unrelated.ancestry }));
}
assert.equal(await git("status", "--porcelain"), "");
