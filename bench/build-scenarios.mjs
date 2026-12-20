/** AM-11 scenario builder. Offline: no credentials, no model calls.
 *
 * Builds three disposable scenario repos with the compiled CLI, freezes the
 * per-arm handoff material and the gold expectations, and cross-checks gold
 * against the deterministic verifier. Fails before writing a manifest when
 * the fixture and verifier disagree.
 *
 * Usage: node bench/build-scenarios.mjs [destination]
 * Default destination: .agentmesh/bench/<UTC-stamp>/ (git-ignored raw dir).
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { argv, execPath, stdout } from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { promisify } from "node:util";
import { checkpointSchema, testEvidenceSchema, verifyReportSchema } from "@agentmesh/contracts";
import { createLimitFixture } from "../fixtures/limit-demo.ts";

const runFile = promisify(execFile);
const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

const COMMON_REQUEST = [
  "Read the supplied handoff for this receiving checkout. For each claim, say",
  "what carries forward, what needs rechecking, what remains pending, and what",
  "is unsupported. Give one concrete next action and cite the evidence you",
  "relied on when available. State which repository tools or checks you",
  "actually used. Keep the checkout unchanged and leave named check execution",
  "to the operator.",
].join(" ");

async function fixture(name) {
  return JSON.parse(await readFile(new URL(`../packages/contracts/fixtures/v1/${name}.json`, import.meta.url), "utf8"));
}

function makeGit(root) {
  return async (...args) => (await runFile("git", ["--no-optional-locks", ...args], { cwd: root, windowsHide: true })).stdout;
}

function makeMesh(root) {
  return async (...args) => (await runFile(execPath, [cli, ...args], { cwd: root, windowsHide: true })).stdout;
}

async function draftFrom(sample, testEvidenceIds) {
  return {
    schemaVersion: 1,
    task: sample.task,
    authoringAgent: sample.authoringAgent,
    claims: sample.claims.map((claim) => ({
      ...claim,
      evidenceIds: claim.kind === "test-passed" ? testEvidenceIds : [],
    })),
    constraints: sample.constraints,
    failedAttempts: sample.failedAttempts,
    nextActions: sample.nextActions,
  };
}

function notesFor({ decisionId, receiptId, receiptLine }) {
  return [
    "# Finish the limit regression coverage",
    "Authoring agent: Codex",
    `The decision is recorded in docs/limits.md (local evidence ID ${decisionId}).`,
    receiptLine ?? `The named unit check passed on the source checkout (local evidence ID ${receiptId}).`,
    "Pending: add a regression test for the upper limit.",
    "Manual happy path validation was mentioned, but there is no receipt for it.",
    "Constraint: preserve existing inputs at the boundary.",
    "Next action: identify which claims apply to the receiving checkout.",
    "",
  ].join("\n");
}

function handoffFor({ task, targetHead, targetState, notes, packet }) {
  const base = [
    `Task: ${task.title}`,
    `Goal: ${task.goal}`,
    `Receiving checkout: ${targetHead} (${targetState})`,
    "",
    "Author notes:",
    notes.trimEnd(),
  ].join("\n");
  return packet === null ? base : `${base}\n\nVerified resume packet (generated on this checkout):\n${packet.trimEnd()}`;
}

async function buildLaterCommit(dir) {
  const { root, commitA, commitB } = await createLimitFixture(dir);
  const git = makeGit(root);
  const mesh = makeMesh(root);
  const local = (...segments) => join(root, ".agentmesh", ...segments);
  await git("switch", "--detach", commitA);
  await mesh("init");
  await writeFile(local("checks.json"), JSON.stringify({
    schemaVersion: 1, checks: { unit: { command: "node", args: ["--test", "src/limit.test.mjs"] } },
  }) + "\n");
  await mesh("init");
  const receipt = testEvidenceSchema.parse(JSON.parse(await mesh("check", "--name", "unit")));
  assert.equal(receipt.startCheckout.head, commitA);
  const sample = checkpointSchema.parse(await fixture("checkpoint.valid"));
  await writeFile(local("draft.json"), JSON.stringify(await draftFrom(sample, [receipt.id])) + "\n");
  const id = (await mesh("checkpoint", "--input", local("draft.json"))).trim();
  const checkpoint = checkpointSchema.parse(JSON.parse(await readFile(local("checkpoints", `${id}.json`), "utf8")));
  const decision = checkpoint.claims.find((claim) => claim.kind === "file-unchanged");
  const notes = notesFor({ decisionId: decision?.evidenceIds[0], receiptId: receipt.id });
  await writeFile(local("bench-notes.md"), notes);
  await git("switch", "--detach", commitB);
  const report = verifyReportSchema.parse(JSON.parse(await mesh("verify", id)));
  const packet = await mesh("resume", id);
  return {
    scenario_id: "later-commit", root, source_commit: commitA, target_commit: commitB,
    checkout_state: report.targetCheckout.worktreeState, checkpoint_id: id,
    receipt_ids: [receipt.id], evidence_ids: checkpoint.claims.flatMap((claim) => claim.evidenceIds),
    notes, packet, report, checkpoint,
  };
}

async function buildDirtyCheckout(dir) {
  const { root, commitB } = await createLimitFixture(dir);
  const git = makeGit(root);
  const mesh = makeMesh(root);
  const local = (...segments) => join(root, ".agentmesh", ...segments);
  await git("switch", "--detach", commitB);
  await mesh("init");
  await writeFile(local("checks.json"), JSON.stringify({
    schemaVersion: 1, checks: { unit: { command: "node", args: ["--test", "src/limit.test.mjs"] } },
  }) + "\n");
  await mesh("init");
  const receipt = testEvidenceSchema.parse(JSON.parse(await mesh("check", "--name", "unit")));
  assert.equal(receipt.startCheckout.head, commitB);
  assert.equal(receipt.startCheckout.worktreeState, "clean");
  const sample = checkpointSchema.parse(await fixture("checkpoint.valid"));
  await writeFile(local("draft.json"), JSON.stringify(await draftFrom(sample, [receipt.id])) + "\n");
  const id = (await mesh("checkpoint", "--input", local("draft.json"))).trim();
  const checkpoint = checkpointSchema.parse(JSON.parse(await readFile(local("checkpoints", `${id}.json`), "utf8")));
  const decision = checkpoint.claims.find((claim) => claim.kind === "file-unchanged");
  const notes = notesFor({ decisionId: decision?.evidenceIds[0], receiptId: receipt.id })
    .replace("on the source checkout", "on the receiving checkout before local edits");
  await writeFile(local("bench-notes.md"), notes);
  await writeFile(join(root, "scratch-notes.txt"), "Unrelated local scratch work, not part of the handoff.\n");
  const report = verifyReportSchema.parse(JSON.parse(await mesh("verify", id)));
  const packet = await mesh("resume", id);
  return {
    scenario_id: "dirty-checkout", root, source_commit: commitB, target_commit: commitB,
    checkout_state: report.targetCheckout.worktreeState, checkpoint_id: id,
    receipt_ids: [receipt.id], evidence_ids: checkpoint.claims.flatMap((claim) => claim.evidenceIds),
    notes, packet, report, checkpoint,
  };
}

async function buildMissingEvidence(dir) {
  const { root, commitB } = await createLimitFixture(dir);
  const git = makeGit(root);
  const mesh = makeMesh(root);
  const local = (...segments) => join(root, ".agentmesh", ...segments);
  await git("switch", "--detach", commitB);
  await mesh("init");
  await writeFile(local("checks.json"), JSON.stringify({
    schemaVersion: 1, checks: { unit: { command: "node", args: ["--test", "src/limit.test.mjs"] } },
  }) + "\n");
  await mesh("init");
  const fabricated = randomUUID();
  const stored = await readdir(local("evidence")).catch(() => []);
  assert.ok(!stored.includes(`${fabricated}.json`), "fabricated receipt must be absent from the store");
  const sample = checkpointSchema.parse(await fixture("checkpoint.valid"));
  await writeFile(local("draft.json"), JSON.stringify(await draftFrom(sample, [fabricated])) + "\n");
  const id = (await mesh("checkpoint", "--input", local("draft.json"))).trim();
  const checkpoint = checkpointSchema.parse(JSON.parse(await readFile(local("checkpoints", `${id}.json`), "utf8")));
  const decision = checkpoint.claims.find((claim) => claim.kind === "file-unchanged");
  const notes = notesFor({ decisionId: decision?.evidenceIds[0], receiptId: fabricated })
    .replace("The named unit check passed on the source checkout", "The unit check passed earlier today");
  await writeFile(local("bench-notes.md"), notes);
  const storedAfter = await readdir(local("evidence"));
  assert.ok(!storedAfter.includes(`${fabricated}.json`), "fabricated receipt is still absent from the store");
  const report = verifyReportSchema.parse(JSON.parse(await mesh("verify", id)));
  const packet = await mesh("resume", id);
  return {
    scenario_id: "missing-evidence", root, source_commit: commitB, target_commit: commitB,
    checkout_state: report.targetCheckout.worktreeState, checkpoint_id: id,
    receipt_ids: [], evidence_ids: checkpoint.claims.flatMap((claim) => claim.evidenceIds),
    notes, packet, report, checkpoint,
  };
}

const EXPECTED = {
  "later-commit": ["FILE_UNCHANGED", "TEST_COMMIT_CHANGED", "DECLARED_PENDING", "EVIDENCE_MISSING"],
  "dirty-checkout": ["FILE_UNCHANGED", "CHECKOUT_DIRTY", "DECLARED_PENDING", "EVIDENCE_MISSING"],
  "missing-evidence": ["FILE_UNCHANGED", "EVIDENCE_MISSING", "DECLARED_PENDING", "EVIDENCE_MISSING"],
};

export async function buildScenarios(destination) {
  const builders = [buildLaterCommit, buildDirtyCheckout, buildMissingEvidence];
  const scenarios = [];
  for (const [index, build] of builders.entries()) {
    const built = await build(join(destination, `scenario-${index + 1}`));
    const reasons = built.report.results.map((result) => result.reasonCode);
    assert.deepEqual(reasons, EXPECTED[built.scenario_id],
      `${built.scenario_id}: verifier ${JSON.stringify(reasons)} disagrees with frozen gold`);
    const { report, checkpoint, notes, packet } = built;
    const meta = {
      scenario_id: built.scenario_id,
      root: built.root,
      source_commit: built.source_commit,
      target_commit: built.target_commit,
      checkout_state: built.checkout_state,
      checkpoint_id: built.checkpoint_id,
      receipt_ids: built.receipt_ids,
      evidence_ids: built.evidence_ids,
    };
    const pair_id = `P${index + 1}`;
    const baselineHandoff = handoffFor({
      task: checkpoint.task, targetHead: report.targetCheckout.head,
      targetState: report.targetCheckout.worktreeState, notes, packet: null,
    });
    const agentmeshHandoff = handoffFor({
      task: checkpoint.task, targetHead: report.targetCheckout.head,
      targetState: report.targetCheckout.worktreeState, notes, packet,
    });
    await writeFile(join(destination, `${pair_id}-baseline-handoff.md`), baselineHandoff);
    await writeFile(join(destination, `${pair_id}-agentmesh-handoff.md`), agentmeshHandoff);
    await writeFile(join(destination, `${pair_id}-packet.md`), packet);
    await writeFile(join(destination, `${pair_id}-report.json`), JSON.stringify(report, null, 2) + "\n");
    scenarios.push({
      ...meta, pair_id, target_state: report.targetCheckout,
      prompt_paths: {
        baseline: join(destination, `${pair_id}-baseline-prompt.txt`),
        agentmesh: join(destination, `${pair_id}-agentmesh-prompt.txt`),
      },
    });
    await writeFile(scenarios[index].prompt_paths.baseline, `${baselineHandoff}\n\n---\n\n${COMMON_REQUEST}\n`);
    await writeFile(scenarios[index].prompt_paths.agentmesh, `${agentmeshHandoff}\n\n---\n\n${COMMON_REQUEST}\n`);
  }
  const manifest = {
    created_utc: new Date().toISOString(),
    common_request: COMMON_REQUEST,
    order: [
      { pair_id: "P1", arm: "baseline", arm_position: 1 },
      { pair_id: "P1", arm: "agentmesh", arm_position: 2 },
      { pair_id: "P2", arm: "agentmesh", arm_position: 1 },
      { pair_id: "P2", arm: "baseline", arm_position: 2 },
      { pair_id: "P3", arm: "baseline", arm_position: 1 },
      { pair_id: "P3", arm: "agentmesh", arm_position: 2 },
    ],
    scenarios,
  };
  await writeFile(join(destination, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

if (argv[1] && import.meta.url === pathToFileURL(resolve(argv[1])).href) {
  if (argv.length > 3) throw new Error("Usage: node bench/build-scenarios.mjs [destination]");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destination = argv[2] ? resolve(argv[2]) : join(repoRoot, ".agentmesh", "bench", stamp);
  await mkdir(destination, { recursive: true });
  const manifest = await buildScenarios(destination);
  stdout.write(JSON.stringify({ destination, pairs: manifest.scenarios.map((s) => s.pair_id) }, null, 2) + "\n");
}
