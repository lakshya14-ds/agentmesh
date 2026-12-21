import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { ZodError } from "zod";
import {
  REVIEW_DELTA_VERSION,
  gitObjectIdSchema,
  recordIdSchema,
  reviewDeltaPathsSchema,
  reviewDeltaReportSchema,
  reviewMarkerSchema,
  textSchema,
  type Checkout,
  type ReportCheckout,
  type ReviewDeltaPathResult,
  type ReviewDeltaReport,
  type ReviewMarker,
} from "@agentmesh/contracts";
import { readContributionSession } from "./contribution.js";
import { GitInspectionError, type GitChange, type GitSnapshot } from "./git.js";
import type { ReviewDeltaHandlers, ReviewDeltaMarkOptions, ReviewDeltaWorkspace } from "./review-delta-commands.js";
import { InputError, hasCode } from "./store.js";
import { readFingerprints, verifyCheckpoint } from "./verify.js";

export type ReviewDeltaObservation = {
  targetCheckout: ReportCheckout;
  ancestry: ReviewDeltaReport["ancestry"];
  snapshot: Pick<GitSnapshot, "changes" | "dirtyPaths" | "files"> | null;
  newPaths: readonly string[] | null;
};

type ReviewedFile = ReviewMarker["paths"][number];

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sameCheckout(left: ReportCheckout, right: Checkout): boolean {
  return left.head === right.head && left.worktreeState === right.worktreeState && left.branch === right.branch;
}

function isUnmerged(change: GitChange): boolean {
  const { indexStatus, worktreeStatus } = change;
  return (
    indexStatus === "U" ||
    worktreeStatus === "U" ||
    (indexStatus === "A" && worktreeStatus === "A") ||
    (indexStatus === "D" && worktreeStatus === "D")
  );
}

function isDeleted(change: GitChange): boolean {
  return change.indexStatus === "D" || change.worktreeStatus === "D";
}

function isRenamedAway(change: GitChange, path: string): boolean {
  return change.originalPath === path && (change.indexStatus === "R" || change.worktreeStatus === "R");
}

function classifyReviewedPath(
  reviewed: ReviewedFile,
  snapshot: NonNullable<ReviewDeltaObservation["snapshot"]>,
  filesByPath: ReadonlyMap<string, GitSnapshot["files"][number]>,
): ReviewDeltaPathResult {
  const { path } = reviewed;
  const target = filesByPath.get(path);
  if (!target) return { path, status: "unverified", reasonCode: "INSPECTION_FAILED" };
  if (target.kind === "unsupported") return { path, status: "unverified", reasonCode: "PATH_UNSUPPORTED" };
  if (snapshot.dirtyPaths.some((dirty) => dirty !== path && path.startsWith(`${dirty}/`))) {
    return { path, status: "unverified", reasonCode: "PATH_UNSUPPORTED" };
  }

  const directChanges = snapshot.changes.filter((change) => change.path === path);
  const renamedAway = snapshot.changes.some((change) => isRenamedAway(change, path));
  if (
    directChanges.some((change) => change.indexStatus === "T" || change.worktreeStatus === "T") ||
    directChanges.some(isUnmerged)
  ) {
    return { path, status: "unverified", reasonCode: "PATH_UNSUPPORTED" };
  }

  const hasUntracked = directChanges.some((change) => change.indexStatus === "?" && change.worktreeStatus === "?");
  const hasDelete = directChanges.some(isDeleted);
  if (hasUntracked && (hasDelete || renamedAway || target.kind === "missing")) {
    return { path, status: "unverified", reasonCode: "PATH_UNSUPPORTED" };
  }

  const hasReplacement = directChanges.some((change) => !isDeleted(change));
  if ((hasDelete || renamedAway) && !hasReplacement) {
    return { path, status: "removed", reasonCode: "PATH_REMOVED" };
  }
  if (!target.pathDirty && target.kind === "missing") {
    return { path, status: "removed", reasonCode: "PATH_REMOVED" };
  }
  if (target.pathDirty) {
    return { path, status: "changed", reasonCode: "PATH_DIRTY" };
  }
  if (target.kind === "file") {
    return target.blob === reviewed.blob && target.mode === reviewed.mode
      ? { path, status: "unchanged", reasonCode: "FILE_UNCHANGED" }
      : { path, status: "changed", reasonCode: "PATH_CHANGED" };
  }
  return { path, status: "unverified", reasonCode: "INSPECTION_FAILED" };
}

function unverifiedPaths(
  marker: ReviewMarker,
  reasonCode: "TARGET_NOT_DESCENDANT" | "SOURCE_UNAVAILABLE" | "HISTORY_INCOMPLETE" | "INSPECTION_FAILED",
): ReviewDeltaPathResult[] {
  return marker.paths.map(({ path }) => ({ path, status: "unverified", reasonCode }));
}

function normalizeCheckpointVerification(
  marker: ReviewMarker,
  ancestry: ReviewDeltaReport["ancestry"],
  verification?: ReviewDeltaReport["checkpointVerification"],
): ReviewDeltaReport["checkpointVerification"] {
  if (marker.checkpointId === undefined) return undefined;
  if (ancestry === "inspection-failed" && (!verification || verification.status === "evaluated")) {
    return { status: "unavailable", reasonCode: "INSPECTION_FAILED" };
  }
  return verification ?? { status: "unavailable", reasonCode: "INSPECTION_FAILED" };
}

/** Purely classify reviewed paths and out-of-scope additions from observed Git state. */
export function classifyReviewDelta(
  marker: ReviewMarker,
  observation: ReviewDeltaObservation,
  checkpointVerification?: ReviewDeltaReport["checkpointVerification"],
  generatedAt = new Date().toISOString(),
): ReviewDeltaReport {
  const inspectionFailed =
    observation.ancestry === "inspection-failed" ||
    observation.targetCheckout.head === null ||
    observation.targetCheckout.worktreeState === "unknown" ||
    observation.snapshot === null;

  const ancestry: ReviewDeltaReport["ancestry"] = inspectionFailed ? "inspection-failed" : observation.ancestry;
  const targetCheckout: ReportCheckout = inspectionFailed
    ? { head: null, worktreeState: "unknown" }
    : observation.targetCheckout;

  let paths: ReviewDeltaPathResult[];
  let newPathsOutsideScope: string[] | null;

  if (ancestry === "inspection-failed") {
    paths = unverifiedPaths(marker, "INSPECTION_FAILED");
    newPathsOutsideScope = null;
  } else if (ancestry === "history-incomplete") {
    paths = unverifiedPaths(marker, "HISTORY_INCOMPLETE");
    newPathsOutsideScope = null;
  } else if (ancestry === "source-unavailable") {
    paths = unverifiedPaths(marker, "SOURCE_UNAVAILABLE");
    newPathsOutsideScope = null;
  } else if (ancestry === "target-not-descendant") {
    paths = unverifiedPaths(marker, "TARGET_NOT_DESCENDANT");
    newPathsOutsideScope = null;
  } else {
    const snapshot = observation.snapshot!;
    const filesByPath = new Map(snapshot.files.map((file) => [file.path, file]));
    const scope = new Set(marker.paths.map(({ path }) => path));
    paths = marker.paths.map((reviewed) => classifyReviewedPath(reviewed, snapshot, filesByPath));
    newPathsOutsideScope =
      observation.newPaths === null
        ? null
        : [...new Set(observation.newPaths.filter((path) => !scope.has(path)))].sort(compareCodeUnits);
  }

  const resolvedCheckpoint = normalizeCheckpointVerification(marker, ancestry, checkpointVerification);

  return reviewDeltaReportSchema.parse({
    kind: "review-delta-report",
    schemaVersion: REVIEW_DELTA_VERSION,
    marker,
    generatedAt,
    targetCheckout,
    ancestry,
    paths,
    newPathsOutsideScope,
    ...(resolvedCheckpoint === undefined ? {} : { checkpointVerification: resolvedCheckpoint }),
  });
}

async function evaluateCheckpoint(
  { repo, store }: ReviewDeltaWorkspace,
  marker: ReviewMarker,
  expectedCheckout: Checkout | null,
): Promise<ReviewDeltaReport["checkpointVerification"]> {
  if (marker.checkpointId === undefined) return undefined;
  let checkpoint;
  try {
    checkpoint = await store.readCheckpoint(marker.checkpointId);
  } catch (error) {
    if (hasCode(error, "ENOENT")) return { status: "unavailable", reasonCode: "CHECKPOINT_MISSING" };
    if (error instanceof InputError || error instanceof ZodError) {
      return { status: "unavailable", reasonCode: "CHECKPOINT_INVALID" };
    }
    return { status: "unavailable", reasonCode: "INSPECTION_FAILED" };
  }
  if (checkpoint.sourceCheckout.head !== marker.reviewedHead) {
    return { status: "unavailable", reasonCode: "CHECKPOINT_COMMIT_MISMATCH" };
  }
  if (expectedCheckout === null) {
    return { status: "unavailable", reasonCode: "INSPECTION_FAILED" };
  }

  try {
    const fingerprintsBefore = await readFingerprints(store);
    const { report, inspectionFailed } = await verifyCheckpoint(repo, store, marker.checkpointId);
    const fingerprintsAfter = await readFingerprints(store);
    if (inspectionFailed) return { status: "unavailable", reasonCode: "INSPECTION_FAILED" };
    if (report.checkpointId !== marker.checkpointId) {
      return { status: "unavailable", reasonCode: "CHECKPOINT_INVALID" };
    }
    if (
      report.sourceCheckout.head !== marker.reviewedHead ||
      !sameCheckout(report.sourceCheckout, checkpoint.sourceCheckout)
    ) {
      return { status: "unavailable", reasonCode: "CHECKPOINT_COMMIT_MISMATCH" };
    }
    if (
      report.targetCheckout.head === null ||
      report.targetCheckout.worktreeState === "unknown" ||
      !sameCheckout(report.targetCheckout, expectedCheckout) ||
      !isDeepStrictEqual(fingerprintsBefore, fingerprintsAfter)
    ) {
      return { status: "unavailable", reasonCode: "INSPECTION_FAILED" };
    }
    return {
      status: "evaluated",
      testResults: report.results.filter((result) => result.kind === "test-passed"),
    };
  } catch (error) {
    if (hasCode(error, "ENOENT")) return { status: "unavailable", reasonCode: "CHECKPOINT_MISSING" };
    if (error instanceof InputError || error instanceof ZodError) {
      return { status: "unavailable", reasonCode: "CHECKPOINT_INVALID" };
    }
    return { status: "unavailable", reasonCode: "INSPECTION_FAILED" };
  }
}

export const reviewDeltaHandlers: ReviewDeltaHandlers = {
  async mark({ repo, store }: ReviewDeltaWorkspace, options: ReviewDeltaMarkOptions): Promise<string> {
    const taskId = recordIdSchema.parse(options.task);
    const reviewedHead = gitObjectIdSchema.parse(options.at);
    const reviewer = textSchema.parse(options.reviewer);
    const requestedPaths = reviewDeltaPathsSchema.parse(options.paths);
    const checkpointId = options.checkpoint === undefined ? undefined : recordIdSchema.parse(options.checkpoint);

    const session = await readContributionSession(repo, taskId);
    const snapshot = await repo.snapshot(requestedPaths);
    if (snapshot.checkout.head !== reviewedHead) {
      throw new InputError("REVIEW_CHECKOUT_MISMATCH: switch to the declared checkout before marking the review.");
    }
    if (snapshot.checkout.worktreeState !== "clean") {
      throw new InputError("REVIEW_CHECKOUT_DIRTY: commit or clean local changes before marking the review.");
    }

    const paths: ReviewedFile[] = [];
    for (const file of snapshot.files) {
      if (file.kind === "missing") {
        throw new InputError(`REVIEW_PATH_NOT_TRACKED: ${file.path} is not a tracked file at the reviewed commit.`);
      }
      if (file.kind === "unsupported") {
        throw new InputError(`REVIEW_PATH_UNSUPPORTED: ${file.path} has unsupported mode ${file.mode}.`);
      }
      if (file.pathDirty) {
        throw new InputError(`REVIEW_CHECKOUT_DIRTY: ${file.path} has uncommitted local changes.`);
      }
      paths.push({ path: file.path, blob: file.blob, mode: file.mode });
    }
    paths.sort((left, right) => compareCodeUnits(left.path, right.path));

    if (checkpointId !== undefined) {
      let checkpoint;
      try {
        checkpoint = await store.readCheckpoint(checkpointId);
      } catch (error) {
        if (hasCode(error, "ENOENT")) {
          throw new InputError(`CHECKPOINT_NOT_FOUND: local checkpoint ${checkpointId} does not exist.`);
        }
        throw error;
      }
      if (checkpoint.sourceCheckout.head !== reviewedHead) {
        throw new InputError("REVIEW_CHECKPOINT_COMMIT_MISMATCH: expected a checkpoint captured at the reviewed commit.");
      }
    }

    const marker = reviewMarkerSchema.parse({
      kind: "review-marker",
      schemaVersion: REVIEW_DELTA_VERSION,
      id: randomUUID(),
      taskId: session.taskId,
      sessionId: session.sessionId,
      reviewer,
      reviewedHead,
      recordedAt: new Date().toISOString(),
      paths,
      ...(checkpointId === undefined ? {} : { checkpointId }),
    });
    await store.saveReviewMarker(marker);
    return marker.id;
  },

  async compare(workspace: ReviewDeltaWorkspace, markerId: string): Promise<ReviewDeltaReport> {
    const id = recordIdSchema.parse(markerId);
    const { repo, store } = workspace;
    let marker: ReviewMarker;
    try {
      marker = await store.readReviewMarker(id);
    } catch (error) {
      if (hasCode(error, "ENOENT")) {
        throw new InputError(`REVIEW_MARKER_NOT_FOUND: local review marker ${id} does not exist.`);
      }
      throw error;
    }

    const session = await readContributionSession(repo, marker.taskId);
    if (session.sessionId !== marker.sessionId) {
      throw new InputError("REVIEW_SESSION_MISMATCH: marker session does not match the stored task session.");
    }

    const reviewedPaths = marker.paths.map(({ path }) => path);
    let beforeSnapshot: GitSnapshot | null = null;
    let ancestry: ReviewDeltaReport["ancestry"];
    let newPaths: string[] | null = null;

    try {
      beforeSnapshot = await repo.snapshot(reviewedPaths);
      ancestry = await repo.compare(marker.reviewedHead, beforeSnapshot.checkout.head);
      if (ancestry === "same" || ancestry === "descendant") {
        try {
          newPaths = await repo.inspectNewPaths(marker.reviewedHead, beforeSnapshot.checkout.head);
        } catch (error) {
          if (!(error instanceof GitInspectionError)) throw error;
          newPaths = null;
        }
      }
    } catch (error) {
      if (!(error instanceof GitInspectionError)) throw error;
      ancestry = "inspection-failed";
      newPaths = null;
    }

    const checkpointVerification = await evaluateCheckpoint(
      workspace,
      marker,
      beforeSnapshot?.checkout ?? null,
    );

    if (beforeSnapshot !== null) {
      try {
        const afterSnapshot = await repo.snapshot(reviewedPaths);
        if (!isDeepStrictEqual(beforeSnapshot, afterSnapshot)) {
          return classifyReviewDelta(
            marker,
            {
              targetCheckout: { head: null, worktreeState: "unknown" },
              ancestry: "inspection-failed",
              snapshot: null,
              newPaths: null,
            },
            checkpointVerification,
          );
        }
      } catch (error) {
        if (!(error instanceof GitInspectionError)) throw error;
        return classifyReviewDelta(
          marker,
          {
            targetCheckout: { head: null, worktreeState: "unknown" },
            ancestry: "inspection-failed",
            snapshot: null,
            newPaths: null,
          },
          checkpointVerification,
        );
      }
    }

    return classifyReviewDelta(
      marker,
      {
        targetCheckout: beforeSnapshot?.checkout ?? { head: null, worktreeState: "unknown" },
        ancestry,
        snapshot: beforeSnapshot,
        newPaths,
      },
      checkpointVerification,
    );
  },
};
