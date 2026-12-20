import { compareAtMerge } from "../bench/compare-reconciliation.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import console from "node:console";
import { fileURLToPath, URL } from "node:url";
import { reconciliationReportSchema } from "@agentmesh/contracts";
import { createReconciliationFixture } from "../fixtures/reconciliation-demo.ts";

const { root, worktrees: { left, right, receiving }, commits } = await createReconciliationFixture(process.argv[2]);
const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));
const gold = JSON.parse(readFileSync(new URL("../fixtures/reconciliation-golden.json", import.meta.url)));
assert.deepEqual(commits, gold.commits);
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
env.GIT_CONFIG_NOSYSTEM = "1";
env.GIT_CONFIG_GLOBAL = join(root, "no-global-config");
const git = (cwd, ...args) => execFileSync("git", ["--no-optional-locks", ...args], { cwd, env, encoding: "utf8" }).trim();
const local = (cwd, ...parts) => join(cwd, ".agentmesh", ...parts);
function mesh(cwd, args, expected = 0, diagnostic) {
  const run = spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: "utf8", timeout: 30000 });
  assert.equal(run.status, expected, run.stderr || String(run.error));
  if (diagnostic) assert.ok(run.stderr.includes(diagnostic), run.stderr);
  return run.stdout.trim();
}
const definition = { command: "node", args: [".agentmesh/unit.mjs"] };
for (const cwd of [left, right, receiving]) {
  mesh(cwd, ["init"]);
  writeFileSync(local(cwd, "checks.json"), JSON.stringify({ schemaVersion: 1, checks: { unit: definition, syntax: { command: "node", args: ["--check", "src/default-seats.mjs"] } } }));
  writeFileSync(local(cwd, "invocations"), "");
  writeFileSync(local(cwd, "unit.mjs"), [
    'import { appendFileSync } from "node:fs";',
    'appendFileSync(".agentmesh/invocations", "unit\\n");',
    'await import("../src/seat-policy.test.mjs");',
  ].join("\n"));
}
function capture(cwd, slot) {
  const receipt = JSON.parse(mesh(cwd, ["check", "--name", "unit"]));
  assert.equal(receipt.outcome.status, "passed");
  const claims = [
    { id: "unit", kind: "test-passed", text: "Unit passed", namedCheck: "unit", evidenceIds: [receipt.id] },
    { id: "decision", kind: "file-unchanged", text: "Seat policy", paths: ["docs/seats.md"], evidenceIds: [] },
    { id: "pending", kind: "workflow", text: "Add a regression", workflowState: "pending", evidenceIds: [] },
    { id: "manual", kind: "assertion", text: "Manual validation", evidenceIds: [] },
  ];
  writeFileSync(local(cwd, "draft.json"), JSON.stringify({ schemaVersion: 1, task: { title: "Seats", goal: "Review seats" },
    authoringAgent: slot, claims, constraints: [], failedAttempts: [], nextActions: [] }));
  return mesh(cwd, ["checkpoint", "--input", local(cwd, "draft.json")]);
}
const ids = [capture(left, "left"), capture(right, "right")];
// The default source is the receiving store. Exercise a second checkpoint there
// with a missing local receipt while retaining the first checkpoint's valid pass.
const draftPath = local(left, "draft.json");
const additionalDraft = JSON.parse(readFileSync(draftPath));
const syntax = JSON.parse(mesh(left, ["check", "--name", "syntax"]));
additionalDraft.claims.push({ id: "syntax", kind: "test-passed", text: "Syntax passed", namedCheck: "syntax", evidenceIds: [syntax.id] });
const additionalPath = local(left, "additional-draft.json");
writeFileSync(additionalPath, JSON.stringify(additionalDraft));
const additionalId = mesh(left, ["checkpoint", "--input", additionalPath]);
const missingDraft = JSON.parse(readFileSync(draftPath));
missingDraft.claims[0].evidenceIds = ["missing-receipt"];
const missingPath = local(left, "missing-draft.json");
writeFileSync(missingPath, JSON.stringify(missingDraft));
const secondId = mesh(left, ["checkpoint", "--input", missingPath]);
const sameStore = JSON.parse(mesh(left, ["reconcile", ids[0], secondId]));
assert.equal(sameStore.sources.left.results[0].result.reasonCode, "TEST_PASS_MATCHED");
assert.equal(sameStore.sources.right.results[0].result.reasonCode, "EVIDENCE_MISSING");
function records(cwd, dir) {
  return readdirSync(local(cwd, dir)).sort().map(name => [name, readFileSync(local(cwd, dir, name))]);
}
const sourceBytes = () => [left, right].map(cwd => [records(cwd, "checkpoints"), records(cwd, "evidence")]);
const originals = sourceBytes();
const command = ["reconcile", ...ids, "--left-worktree", left, "--right-worktree", right];
const unrelated = join(root, "Unrelated clone");
git(receiving, "clone", "--quiet", "--local", receiving, unrelated);
mesh(receiving, ["reconcile", ...ids, "--left-worktree", unrelated], 2, "UNRELATED_WORKTREE");
const artifacts = {};
function review(stage, receipt) {
  const output = local(receiving, stage + ".json");
  const index = join(receiving, ".git", "index");
  const before = readFileSync(index);
  const status = git(receiving, "status", "--porcelain");
  mesh(receiving, [...command, "--out", output, ...(receipt ? ["--receipt", receipt] : [])]);
  assert.deepEqual(readFileSync(index), before);
  assert.equal(git(receiving, "status", "--porcelain"), status);
  const report = reconciliationReportSchema.parse(JSON.parse(readFileSync(output)));
  const expected = gold.reviews[stage];
  assert.equal(report.targetCheckout.head, commits[expected.target]);
  assert.equal(report.checkGroups.length, expected.checkGroups);
  if (expected.checkGroups) assert.equal(report.checkGroups[0].members.length, 2);
  for (const slot of ["left", "right"]) {
    assert.deepEqual(report.sources[slot].results.map(row => row.result.reasonCode),
      [expected.testReasons[slot], expected.testReasons[slot] === "TARGET_NOT_DESCENDANT"
        ? "TARGET_NOT_DESCENDANT" : gold.retainedReasons[0], ...gold.retainedReasons.slice(1)]);
  }
  assert.equal(report.receivingAttempt?.reasonCode ?? null, expected.receivingReason);
  artifacts[stage] = output;
  return report;
}
git(receiving, "switch", "--detach", commits.a);
review("beforeIntegration");
git(receiving, "switch", "--detach", commits.c);
const integrated = review("integrated");
const configPath = local(receiving, "checks.json");
const originalConfig = readFileSync(configPath);
writeFileSync(configPath, JSON.stringify({ schemaVersion: 1, checks: { unit: { ...definition, timeoutMs: 1000 } } }));
const changedConfig = JSON.parse(mesh(receiving, command));
assert.deepEqual(changedConfig.checkGroups, []);
assert.deepEqual(changedConfig.sources.right.results[0].result.additionalReasonCodes, ["CHECK_CONFIG_CHANGED"]);
writeFileSync(configPath, originalConfig);
const guarded = head => ["check", "--name", "unit", "--expect-head", head, "--expect-config",
  integrated.checkGroups[0].checkConfigFingerprint];
const failed = JSON.parse(mesh(receiving, guarded(commits.c), 1));
assert.equal(failed.outcome.status, "failed");
assert.match(readFileSync(join(receiving, failed.localLogRef), "utf8"), /Default 8 exceeds maximum 6/);
const afterFailure = review("integratedAfterCheck", failed.id);
const comparison = compareAtMerge({ baseline: unrelated, receiving, left, right, ids, commits, git, mesh, report: afterFailure });
artifacts.comparison = local(receiving, "comparison.json");
writeFileSync(artifacts.comparison, JSON.stringify(comparison, null, 2) + "\n");
git(receiving, "switch", "--detach", commits.d);
const beforeRefusal = records(receiving, "evidence");
mesh(receiving, guarded(commits.c), 2, "TEST_COMMIT_CHANGED");
mesh(receiving, ["check", "--name", "unit", "--expect-head", commits.d], 2, "GUARD_INCOMPLETE");
const wrongConfig = guarded(commits.d);
wrongConfig[wrongConfig.length - 1] = "0".repeat(64);
mesh(receiving, wrongConfig, 2, "CHECK_CONFIG_CHANGED");
const dirtyFile = join(receiving, "dirty");
writeFileSync(dirtyFile, "dirty");
mesh(receiving, guarded(commits.d), 2, "CHECKOUT_DIRTY");
const dirty = JSON.parse(mesh(receiving, command));
assert.deepEqual(dirty.checkGroups, []);
assert.deepEqual(dirty.sources.left.results[0].result.additionalReasonCodes, ["CHECKOUT_DIRTY"]);
unlinkSync(dirtyFile);
assert.deepEqual(records(receiving, "evidence"), beforeRefusal);
assert.equal(readFileSync(local(receiving, "invocations"), "utf8"), "unit\n");
const corrected = reconciliationReportSchema.parse(JSON.parse(mesh(receiving, command)));
const fresh = JSON.parse(mesh(receiving, ["check", "--name", "unit", "--expect-head", corrected.targetCheckout.head,
  "--expect-config", corrected.checkGroups[0].checkConfigFingerprint]));
review("correctedAfterCheck", fresh.id);
assert.equal(readFileSync(local(receiving, "invocations"), "utf8"), "unit\nunit\n");
const independentPath = local(receiving, "independent-check.json");
mesh(receiving, ["reconcile", additionalId, ids[1], "--left-worktree", left, "--right-worktree", right,
  "--receipt", fresh.id, "--out", independentPath]);
const independent = reconciliationReportSchema.parse(JSON.parse(readFileSync(independentPath)));
assert.deepEqual(independent.checkGroups.map(group => [group.namedCheck, group.members.length]), [["unit", 2], ["syntax", 1]]);
assert.equal(independent.receivingAttempt.reasonCode, "TEST_PASS_MATCHED");
assert.equal(independent.receivingAttempt.receipt.namedCheck, "unit");
artifacts.independentCheck = independentPath;
assert.deepEqual(sourceBytes(), originals);
console.log(JSON.stringify({ root, commits, artifacts, receivingInvocations: 2, staleGuardInvocations: 0 }, null, 2));
