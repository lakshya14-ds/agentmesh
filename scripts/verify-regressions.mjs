import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { log } from "node:console";
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execPath } from "node:process";
import { fileURLToPath, URL } from "node:url";
import { promisify } from "node:util";
import { testEvidenceSchema, verifyReportSchema } from "@agentmesh/contracts";
import { replayDay2 } from "./replay-day2.mjs";

const runFile = promisify(execFile);
const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));
const git = async (cwd, ...args) => (await runFile("git", ["--no-optional-locks", ...args], { cwd, windowsHide: true })).stdout;
const mesh = async (cwd, ...args) => (await runFile(execPath, [cli, ...args], { cwd, windowsHide: true })).stdout;

async function verifyWithoutWriting(cwd, id) {
  const status = await git(cwd, "status", "--porcelain");
  const indexPath = join(cwd, ".git", "index");
  const index = await readFile(indexPath);
  const report = verifyReportSchema.parse(JSON.parse(await mesh(cwd, "verify", id)));
  assert.equal(await git(cwd, "status", "--porcelain"), status);
  assert.deepEqual(await readFile(indexPath), index);
  return report;
}

const reasons = (report) => report.results.map(({ reasonCode }) => reasonCode);
const temp = await mkdtemp(join(tmpdir(), "agentmesh regression "));
try {
  const { root, commitA, commitB, checkpoint } = await replayDay2(join(temp, "handoff repo"));
  const local = (...parts) => join(root, ".agentmesh", ...parts);
  const shallow = join(temp, "shallow receiving repo");
  await git(root, "clone", "--no-local", "--depth=1", "--branch", "main", root, shallow);
  assert.equal((await git(shallow, "rev-parse", "--is-shallow-repository")).trim(), "true");
  await assert.rejects(() => git(shallow, "rev-parse", "--verify", "--quiet", `${commitA}^{commit}`), { code: 1 });
  const shallowState = join(shallow, ".agentmesh");
  await mkdir(shallowState);
  for (const name of ["metadata.json", "checks.json", "checkpoints", "evidence"]) {
    await cp(local(name), join(shallowState, name), { recursive: true });
  }
  const missing = await verifyWithoutWriting(shallow, checkpoint.id);
  assert.equal(missing.targetCheckout.head, commitB);
  assert.deepEqual(reasons(missing), ["SOURCE_UNAVAILABLE", "SOURCE_UNAVAILABLE", "DECLARED_PENDING", "EVIDENCE_MISSING"]);
  assert.deepEqual(missing.results.map(({ status }) => status), ["unverified", "unverified", "historical-pending", "unverified"]);
  log("Regression passed: a real shallow checkout without the source object keeps both claims unverified.");

  const definition = { command: "node", args: ["--test", join(root, "src", "limit.test.mjs")] };
  const config = { schemaVersion: 1, checks: { unit: definition } };
  await writeFile(local("checks.json"), JSON.stringify(config));
  const receipt = testEvidenceSchema.parse(JSON.parse(await mesh(root, "check", "--name", "unit")));
  assert.deepEqual(receipt.outcome, { status: "passed", exitCode: 0 });
  assert.equal(receipt.startCheckout.head, commitB);
  assert.equal(receipt.startCheckout.worktreeState, "clean");
  assert.deepEqual(receipt.startCheckout, receipt.endCheckout);
  const draftPath = local("clean B draft.json");
  await writeFile(draftPath, JSON.stringify({
    schemaVersion: 1,
    task: checkpoint.task,
    authoringAgent: checkpoint.authoringAgent,
    claims: checkpoint.claims.map((claim) => ({ ...claim, evidenceIds: claim.kind === "test-passed" ? [receipt.id] : [] })),
    constraints: checkpoint.constraints,
    failedAttempts: checkpoint.failedAttempts,
    nextActions: checkpoint.nextActions,
  }));
  const id = (await mesh(root, "checkpoint", "--input", draftPath)).trim();
  assert.deepEqual(reasons(await verifyWithoutWriting(root, id)), ["FILE_UNCHANGED", "TEST_PASS_MATCHED", "DECLARED_PENDING", "EVIDENCE_MISSING"]);

  const changedConfig = { schemaVersion: 1, checks: { unit: { ...definition, timeoutMs: 45_000 } } };
  await writeFile(local("checks.json"), JSON.stringify(changedConfig));
  assert.equal(reasons(await verifyWithoutWriting(root, id))[1], "CHECK_CONFIG_CHANGED");
  await writeFile(local("checks.json"), JSON.stringify(config));
  log("Regression passed: a real named check accepts a spaced path argument and changes to check configuration invalidate its receipt.");

  await writeFile(join(root, "unrelated notes with spaces.txt"), "Unrelated local change.\n");
  const unrelated = await verifyWithoutWriting(root, id);
  assert.equal(unrelated.targetCheckout.worktreeState, "dirty");
  assert.deepEqual(reasons(unrelated), ["FILE_UNCHANGED", "CHECKOUT_DIRTY", "DECLARED_PENDING", "EVIDENCE_MISSING"]);
  await appendFile(join(root, "docs", "limits.md"), "\nLocal edit to an evidenced file.\n");
  const referenced = await verifyWithoutWriting(root, id);
  assert.deepEqual(reasons(referenced), ["PATH_CHANGED", "CHECKOUT_DIRTY", "DECLARED_PENDING", "EVIDENCE_MISSING"]);
  log("Regression passed: unrelated dirt preserves file continuity, an evidenced edit needs review, and verification preserves status and index.");
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
