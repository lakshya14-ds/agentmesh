import { expect, test } from "vitest";
import { REVIEW_DELTA_VERSION, reviewDeltaPathsSchema, reviewDeltaReportSchema, reviewMarkerSchema } from "../src/index.js";

const marker = {
  kind: "review-marker",
  schemaVersion: REVIEW_DELTA_VERSION,
  id: "review-1",
  taskId: "task-1",
  sessionId: "9f3d5c8f-c9a7-430d-8f77-0e5fa4bc9b00",
  reviewer: "Human reviewer",
  reviewedHead: "1".repeat(40),
  recordedAt: "2026-12-21T04:00:00Z",
  paths: [{ path: "docs/[approved] notes.md", blob: "2".repeat(40), mode: "100644" }],
};

const report = {
  kind: "review-delta-report",
  schemaVersion: REVIEW_DELTA_VERSION,
  marker,
  generatedAt: "2026-12-21T04:01:00Z",
  targetCheckout: { head: "3".repeat(40), worktreeState: "clean" },
  ancestry: "descendant",
  paths: [{ path: marker.paths[0]!.path, status: "unchanged", reasonCode: "FILE_UNCHANGED" }],
  newPathsOutsideScope: ["docs/new file.md"],
};

test("accepts only nonempty, unique literal path scopes", () => {
  expect(reviewDeltaPathsSchema.parse(["docs/[approved] notes.md"])).toEqual(["docs/[approved] notes.md"]);
  for (const paths of [[], ["docs/file", "docs/file"], ["/absolute"], ["../outside"], ["x\\file"], ["x\0file"]]) {
    expect(reviewDeltaPathsSchema.safeParse(paths).success).toBe(false);
  }
});

test("requires strict versioned marker data with full object IDs and regular file modes", () => {
  expect(reviewMarkerSchema.parse(marker)).toEqual(marker);
  for (const invalid of [
    { schemaVersion: 2 }, { kind: "report" }, { extra: true }, { reviewer: " " }, { reviewedHead: "abcdef" },
    { sessionId: "declared-by-user" }, { checkpointId: "../other" }, { paths: [] },
    { paths: [...marker.paths, ...marker.paths] },
    { paths: [{ ...marker.paths[0], blob: "abc" }] },
    { paths: [{ ...marker.paths[0], mode: "120000" }] },
    { paths: [{ ...marker.paths[0], mode: "160000" }] },
  ]) {
    expect(reviewMarkerSchema.safeParse({ ...marker, ...invalid }).success).toBe(false);
  }
});

test("requires one result per reviewed path and blocks inherited approval with unresolved ancestry", () => {
  expect(reviewDeltaReportSchema.parse(report)).toEqual(report);
  for (const invalid of [
    { schemaVersion: 2 }, { extra: true }, { paths: [] }, { paths: [...report.paths, ...report.paths] },
    { paths: [{ ...report.paths[0], path: "unreviewed.txt" }] },
    { paths: [{ ...report.paths[0], reasonCode: "PATH_REMOVED" }] },
    { ancestry: "same" }, { ancestry: "target-not-descendant" }, { ancestry: "history-incomplete" },
    { ancestry: "source-unavailable" }, { ancestry: "inspection-failed" },
    { newPathsOutsideScope: [marker.paths[0]!.path] },
    { newPathsOutsideScope: [...report.newPathsOutsideScope, ...report.newPathsOutsideScope] },
  ]) {
    expect(reviewDeltaReportSchema.safeParse({ ...report, ...invalid }).success).toBe(false);
  }
  expect(reviewDeltaReportSchema.safeParse({
    ...report,
    ancestry: "history-incomplete",
    paths: [{ ...report.paths[0], status: "unverified", reasonCode: "HISTORY_INCOMPLETE" }],
    newPathsOutsideScope: null,
  }).success).toBe(true);
});

test("keeps linked test freshness in the existing verifier's result format", () => {
  const testResult = {
    claimId: "unit-pass",
    kind: "test-passed",
    text: "Unit passed",
    status: "needs-fresh-check",
    reasonCode: "TEST_COMMIT_CHANGED",
    supportingEvidenceIds: ["unit-receipt"],
  };
  const linked = {
    ...report, marker: { ...marker, checkpointId: "checkpoint-1" },
    checkpointVerification: { status: "evaluated", testResults: [testResult] },
  };
  expect(reviewDeltaReportSchema.parse(linked)).toEqual(linked);
  expect(reviewDeltaReportSchema.safeParse({ ...linked, checkpointVerification: undefined }).success).toBe(false);
  expect(reviewDeltaReportSchema.safeParse({ ...linked, marker }).success).toBe(false);
  expect(reviewDeltaReportSchema.safeParse({
    ...linked, checkpointVerification: { status: "evaluated", testResults: [{ ...testResult, kind: "assertion" }] },
  }).success).toBe(false);
});
