import assert from "node:assert/strict";
import { log } from "node:console";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";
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
  await replayDay2(join(temp, "day 2"));
  log("Smoke passed: Day 2 CLI captured a real receipt, matched all golden verdicts, and preserved the checkout.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
