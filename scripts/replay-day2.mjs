import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { argv, execPath, stdout } from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { promisify } from "node:util";
import { checkpointSchema, testEvidenceSchema, verifyReportSchema } from "@agentmesh/contracts";
import { createLimitFixture } from "../fixtures/limit-demo.ts";

const runFile = promisify(execFile);
const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));

async function fixture(name) {
  return JSON.parse(await readFile(new URL(`../packages/contracts/fixtures/v1/${name}.json`, import.meta.url), "utf8"));
}

export async function replayDay2(destination) {
  const { root, commitA, commitB } = await createLimitFixture(destination);
  const git = async (...args) => (await runFile(
    "git", ["--no-optional-locks", ...args], { cwd: root },
  )).stdout;
  const mesh = async (...args) => (await runFile(execPath, [cli, ...args], { cwd: root })).stdout;
  await git("switch", "--detach", commitA);
  await mesh("init");
  const config = { schemaVersion: 1, checks: { unit: { command: "node", args: ["--test", "src/limit.test.mjs"] } } };
  const local = (...segments) => join(root, ".agentmesh", ...segments);
  await writeFile(local("checks.json"), JSON.stringify(config, null, 2) + "\n");
  await mesh("init");
  assert.deepEqual(JSON.parse(await readFile(local("checks.json"), "utf8")), config);
  const receipt = testEvidenceSchema.parse(JSON.parse(await mesh("check", "--name", "unit")));
  assert.equal(receipt.outcome.exitCode, 0);
  assert.equal(receipt.startCheckout.head, commitA);
  assert.equal(receipt.startCheckout.worktreeState, "clean");
  assert.deepEqual(receipt.startCheckout, receipt.endCheckout);
  const sample = checkpointSchema.parse(await fixture("checkpoint.valid"));
  const input = {
    schemaVersion: 1, task: sample.task, authoringAgent: sample.authoringAgent,
    claims: sample.claims.map((claim) => ({ ...claim, evidenceIds: claim.kind === "test-passed" ? [receipt.id] : [] })),
    constraints: sample.constraints, failedAttempts: sample.failedAttempts, nextActions: sample.nextActions,
  };
  await writeFile(local("draft.json"), JSON.stringify(input, null, 2) + "\n");
  const id = (await mesh("checkpoint", "--input", local("draft.json"))).trim();
  const checkpoint = checkpointSchema.parse(JSON.parse(await readFile(local("checkpoints", `${id}.json`), "utf8")));
  const decision = checkpoint.claims.find((claim) => claim.kind === "file-unchanged");
  const notes = [
    "# Finish the limit regression coverage",
    "Authoring agent: Codex",
    `The decision is recorded in docs/limits.md (local evidence ID ${decision?.evidenceIds[0]}).`,
    `The named unit check passed on the source checkout (local evidence ID ${receipt.id}).`,
    "Pending: add a regression test for the upper limit.",
    "Manual happy path validation was mentioned, but there is no receipt for it.",
    "Constraint: preserve existing inputs at the boundary.",
    "Next action: identify which claims apply to the receiving checkout.",
    "",
  ].join("\n");
  await writeFile(local("muse-notes.md"), notes);
  const same = verifyReportSchema.parse(JSON.parse(await mesh("verify", id)));
  assert.equal(same.results[1]?.reasonCode, "TEST_PASS_MATCHED");
  await git("switch", "--detach", commitB);
  const status = await git("status", "--porcelain");
  const index = await readFile(join(root, ".git", "index"));
  const report = verifyReportSchema.parse(JSON.parse(await mesh("verify", id)));
  const golden = verifyReportSchema.parse(await fixture("report.valid"));
  const rows = ({ results }) => results.map(({ claimId, status, reasonCode }) => ({ claimId, status, reasonCode }));
  assert.deepEqual(rows(report), rows(golden));
  assert.equal(report.targetCheckout.head, commitB);
  const artifacts = { report: local("report.json"), packet: local("RESUME.md") };
  await mesh("verify", id, "--out", artifacts.report);
  await mesh("resume", id, "--out", artifacts.packet);
  const exported = verifyReportSchema.parse(JSON.parse(await readFile(artifacts.report, "utf8")));
  assert.deepEqual(rows(exported), rows(report));
  const stale = report.results.find(({ claimId }) => claimId === "claim-unit-pass");
  const packet = await readFile(artifacts.packet, "utf8");
  assert.ok(stale?.nextAction);
  assert.ok(packet.includes(stale.nextAction));
  assert.ok(packet.includes(receipt.id));
  assert.equal(await git("status", "--porcelain"), status);
  assert.deepEqual(await readFile(join(root, ".git", "index")), index);
  return { root, commitA, commitB, checkpoint, receipt, report, artifacts };
}

if (argv[1] && import.meta.url === pathToFileURL(resolve(argv[1])).href) {
  if (argv.length > 3) throw new Error("Usage: pnpm demo:replay [new-directory]");
  stdout.write(JSON.stringify(await replayDay2(argv[2]), null, 2) + "\n");
}
