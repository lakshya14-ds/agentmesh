import { z } from "zod";
import { testEvidenceSchema } from "./evidence.js";
import { gitObjectIdSchema, namedCheckSchema, repoPathSchema, utcTimestampSchema } from "./shared.js";

export const SAME_TEST_REPLAY_VERSION = 1;
export const MAX_SAME_TEST_REPLAY_BYTES = 2 * 1024 * 1024;

// Names are portable display identifiers and carry no stack trace, output or local path.
export const replayTestIdSchema = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,127}$/u);
const sortedTestIds = z.array(replayTestIdSchema).max(128);
const fingerprint = testEvidenceSchema.shape.checkConfigFingerprint;
const replayReason = z.enum([
  "TEST_PASSED", "ASSERTION_FAILED", "UNRELATED_ASSERTION", "TEST_NOT_DISCOVERED", "TEST_SKIPPED",
  "TEST_SETUP_OR_EXECUTION_FAILED", "UNTRUSTWORTHY_OUTPUT", "TEST_TIMEOUT", "TEST_INTERRUPTED", "TEST_SPAWN_FAILED",
  "UNSUPPORTED_CHECK", "ARTIFACT_COMMIT_UNAVAILABLE", "ARTIFACT_MISSING", "ARTIFACT_UNSUPPORTED",
  "ARTIFACT_OVERSIZED", "ARTIFACT_INSPECTION_FAILED", "COMMIT_UNAVAILABLE", "CHECKOUT_INSPECTION_FAILED",
  "SCRATCH_SETUP_FAILED", "SCRATCH_TIMEOUT", "SCRATCH_INTERRUPTED", "OVERLAY_UNSAFE", "SNAPSHOT_CHANGED",
]);

const replaySideSchema = z.strictObject({
  commit: gitObjectIdSchema,
  status: z.enum(["passed", "assertion-failed", "inconclusive", "not-run"]),
  reasonCode: replayReason,
  process: testEvidenceSchema.shape.outcome.nullable(),
  selectedTest: z.enum(["passed", "assertion-failed", "skipped", "missing", "unobserved"]),
  assertionFailures: sortedTestIds,
  startHead: gitObjectIdSchema.nullable(),
  endHead: gitObjectIdSchema.nullable(),
  artifactBefore: fingerprint.nullable(),
  artifactAfter: fingerprint.nullable(),
  cleanup: z.enum(["removed", "failed", "not-created"]),
});
export type ReplaySide = z.infer<typeof replaySideSchema>;

const comparisonSchema = z.strictObject({
  verdict: z.enum(["expected-fail-to-pass", "pass-to-pass", "fail-to-fail", "pass-to-fail", "inconclusive"]),
  reasonCode: z.enum(["EXPECTED_ASSERTION_REPRODUCED", "BOTH_PASSED", "BOTH_ASSERTION_FAILED", "HEAD_ASSERTION_FAILED",
    "EXPECTED_ASSERTION_NOT_ESTABLISHED", "OBSERVATIONS_INCOMPLETE"]),
});

export function classifySameTestReplay(base: ReplaySide, head: ReplaySide, expected: string): z.infer<typeof comparisonSchema> {
  if (base.status === "passed" && head.status === "passed") return { verdict: "pass-to-pass", reasonCode: "BOTH_PASSED" };
  if (base.status === "assertion-failed" && head.status === "assertion-failed") {
    return { verdict: "fail-to-fail", reasonCode: "BOTH_ASSERTION_FAILED" };
  }
  if (base.status === "passed" && head.status === "assertion-failed") {
    return { verdict: "pass-to-fail", reasonCode: "HEAD_ASSERTION_FAILED" };
  }
  if (base.status === "assertion-failed" && head.status === "passed") {
    if (base.selectedTest === "assertion-failed" && base.assertionFailures.length === 1 && base.assertionFailures[0] === expected) {
      return { verdict: "expected-fail-to-pass", reasonCode: "EXPECTED_ASSERTION_REPRODUCED" };
    }
    return { verdict: "inconclusive", reasonCode: "EXPECTED_ASSERTION_NOT_ESTABLISHED" };
  }
  return { verdict: "inconclusive", reasonCode: "OBSERVATIONS_INCOMPLETE" };
}

export const sameTestReplaySchema = z.strictObject({
  kind: z.literal("same-test-replay"),
  schemaVersion: z.literal(SAME_TEST_REPLAY_VERSION),
  generatedAt: utcTimestampSchema,
  artifact: z.strictObject({
    path: repoPathSchema,
    sourceCommit: gitObjectIdSchema,
    blob: gitObjectIdSchema.nullable(),
    sha256: fingerprint.nullable(),
  }),
  check: z.strictObject({
    name: namedCheckSchema,
    configFingerprint: fingerprint,
    expectedFailure: replayTestIdSchema,
  }),
  base: replaySideSchema,
  head: replaySideSchema,
  comparison: comparisonSchema,
}).superRefine((receipt, context) => {
  const { base, head, artifact, check, comparison } = receipt;
  for (const role of ["base", "head"] as const) {
    const row = receipt[role];
    if (row.status !== "passed" && row.status !== "assertion-failed") continue;
    const runMatches = row.startHead === row.commit && row.endHead === row.commit &&
      artifact.blob !== null && artifact.sha256 !== null &&
      row.artifactBefore === artifact.sha256 && row.artifactAfter === artifact.sha256 &&
      row.cleanup !== "not-created";
    const checked = row.status === "passed"
      ? row.reasonCode === "TEST_PASSED" && row.selectedTest === "passed" &&
        row.process?.status === "passed" && row.assertionFailures.length === 0
      : (row.reasonCode === "ASSERTION_FAILED" || row.reasonCode === "UNRELATED_ASSERTION") &&
        row.process?.status === "failed" && row.assertionFailures.length > 0 &&
        (row.selectedTest === "passed" || row.selectedTest === "assertion-failed") &&
        (row.selectedTest === "assertion-failed") === row.assertionFailures.includes(check.expectedFailure);
    if (!runMatches || !checked) {
      context.addIssue({ code: "custom", path: [role], message: "Observed result requires pinned checkout, artifact and consistent process evidence" });
    }
  }
  const expected = classifySameTestReplay(base, head, check.expectedFailure);
  if (comparison.verdict !== expected.verdict || comparison.reasonCode !== expected.reasonCode) {
    context.addIssue({ code: "custom", path: ["comparison"], message: "Comparison does not match the side observations" });
  }
});

export type SameTestReplay = z.infer<typeof sameTestReplaySchema>;
