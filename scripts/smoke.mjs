import assert from "node:assert/strict";
import { log } from "node:console";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { SCHEMA_VERSION, verifyReportSchema } from "@agentmesh/contracts";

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
