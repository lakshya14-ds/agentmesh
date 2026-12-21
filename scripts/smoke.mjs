import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { log } from "node:console";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env, execPath } from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { GitRepository } from "@agentmesh/cli/git";
import { SCHEMA_VERSION, verifyReportSchema } from "@agentmesh/contracts";
import { replayDay2 } from "./replay-day2.mjs";
import { createLimitFixture } from "../fixtures/limit-demo.ts";

function readFixture(name) {
  const path = new URL(`../packages/contracts/fixtures/v1/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(path, "utf8"));
}

const report = verifyReportSchema.parse(readFixture("report.valid"));
assert.equal(report.schemaVersion, SCHEMA_VERSION);
assert.equal(report.results.length, 4);
assert.equal(verifyReportSchema.parse(readFixture("report.missing-evidence")).results[0]?.status, "unverified");
for (const name of ["report.invalid-version", "report.malformed"]) {
  assert.equal(verifyReportSchema.safeParse(readFixture(name)).success, false, name);
}
log("Smoke passed: compiled consumers accept the shared fixtures and reject invalid reports.");

const temp = await mkdtemp(join(tmpdir(), "agentmesh smoke "));
try {
  const { root, commitA, commitB } = await createLimitFixture(join(temp, "fixture"));
  const git = await GitRepository.open(root);
  const snapshot = await git.snapshot(["docs/limits.md", "src/limit.mjs"]);
  assert.equal(snapshot.checkout.head, commitB);
  assert.equal(snapshot.checkout.worktreeState, "clean");
  assert.equal(snapshot.files.length, 2);
  assert.ok(snapshot.files.every(({ kind, pathDirty }) => kind === "file" && !pathDirty));
  assert.equal(await git.compare(commitA, commitB), "descendant");
  log("Smoke passed: the compiled Git adapter inspected the generated A/B fixture.");
  const replay = await replayDay2(join(temp, "day 2"));
  log("Smoke passed: Day 2 CLI captured a real receipt, matched all golden verdicts, and preserved the checkout.");

  const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));
  const mesh = (...args) => execFileSync(execPath, [cli, ...args], {
    cwd: replay.root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  const state = join(replay.root, ".agentmesh");
  const checkpoints = join(state, "checkpoints");
  const before = (await readdir(checkpoints)).sort();
  const offlineEnv = Object.fromEntries(Object.entries(env).filter(([name]) =>
    !["GEMINI_API_KEY", "GOOGLE_API_KEY"].includes(name.toUpperCase())));
  assert.throws(() => execFileSync(execPath, [
    cli, "checkpoint", "--notes", join(state, "muse-notes.md"), "--ai",
  ], { cwd: replay.root, env: offlineEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), {
    status: 2,
    stdout: "",
    stderr: /GEMINI_API_KEY[\s\S]+agentmesh checkpoint --input <file>/,
  });
  assert.deepEqual((await readdir(checkpoints)).sort(), before);
  log("Smoke passed: Gemini capture without a key explains offline recovery and saves no checkpoint.");

  const draft = JSON.parse(readFileSync(join(state, "draft.json"), "utf8"));
  const goal = "境界🎉".repeat(1500);
  const draftPath = join(state, "overflow draft.json");
  await writeFile(draftPath, JSON.stringify({ ...draft, task: { ...draft.task, goal } }));
  const id = mesh("checkpoint", "--input", draftPath).trim();
  assert.throws(() => mesh("resume", id), { status: 2 });

  await mkdir(join(state, "packet folder"));
  const packetPath = join(state, "packet folder", "resume packet.md");
  const reportPath = join(state, "overflow report #1.json");
  mesh("resume", id, "--out", packetPath, "--report-out", reportPath);
  const markdown = readFileSync(packetPath, "utf8");
  assert.ok(Buffer.byteLength(markdown, "utf8") <= 8192);
  assert.strictEqual(markdown.isWellFormed(), true);
  const destination = markdown.match(/\[Open the full JSON report\]\(<([^>]+)>\)/)?.[1];
  assert.ok(destination);
  const linkedFile = new URL(destination, pathToFileURL(packetPath));
  assert.equal(fileURLToPath(linkedFile), reportPath);
  const fullReport = verifyReportSchema.parse(JSON.parse(readFileSync(linkedFile, "utf8")));
  assert.equal(fullReport.checkpointId, id);
  assert.equal(fullReport.task.goal, goal);
  log("Smoke passed: the compiled resume CLI fits its byte budget and links to its complete JSON export.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
