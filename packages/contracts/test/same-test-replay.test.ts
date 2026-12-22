import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { classifySameTestReplay, sameTestReplaySchema, testEvidenceSchema, type ReplaySide } from "../src/index.js";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/same-test-replay/v1/receipt.valid.json", import.meta.url), "utf8")) as unknown;

test("parses the comparison separately from ordinary evidence and rejects inconsistent observations", () => {
  const receipt = sameTestReplaySchema.parse(fixture);
  expect(receipt.comparison.verdict).toBe("expected-fail-to-pass");
  expect(testEvidenceSchema.safeParse(receipt).success).toBe(false);
  expect(sameTestReplaySchema.safeParse({ ...receipt, schemaVersion: 2 }).success).toBe(false);
  expect(sameTestReplaySchema.safeParse({ ...receipt, base: { ...receipt.base, artifactAfter: "0".repeat(64) } }).success).toBe(false);
  expect(sameTestReplaySchema.safeParse({ ...receipt, base: { ...receipt.base, localLogRef: ".agentmesh/logs/private.txt" } }).success).toBe(false);
  expect(sameTestReplaySchema.safeParse({ ...receipt, head: { ...receipt.head, endHead: receipt.base.commit } }).success).toBe(false);
  expect(sameTestReplaySchema.safeParse({ ...receipt, comparison: { verdict: "pass-to-pass", reasonCode: "BOTH_PASSED" } }).success).toBe(false);
});

test("classifies both observed sides and requires the exact selected assertion for expected fail to pass", () => {
  const { base, head, check } = sameTestReplaySchema.parse(fixture);
  const cases: Array<[ReplaySide, ReplaySide, string]> = [
    [base, head, "expected-fail-to-pass"],
    [head, head, "pass-to-pass"],
    [base, base, "fail-to-fail"],
    [head, base, "pass-to-fail"],
    [{ ...base, selectedTest: "passed", assertionFailures: ["other test"] }, head, "inconclusive"],
    [{ ...base, assertionFailures: [check.expectedFailure, "other test"] }, head, "inconclusive"],
    [{ ...base, status: "inconclusive" }, head, "inconclusive"],
    [base, { ...head, status: "not-run" }, "inconclusive"],
  ];
  for (const [left, right, verdict] of cases) {
    expect(classifySameTestReplay(left, right, check.expectedFailure).verdict).toBe(verdict);
  }
});
