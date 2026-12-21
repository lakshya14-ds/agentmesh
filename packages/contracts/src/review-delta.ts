import { z } from "zod";
import { contributionSessionSchema } from "./contribution.js";
import { verifyReportSchema } from "./report.js";
import { gitObjectIdSchema, recordIdSchema, repoPathSchema, reportCheckoutSchema, textSchema, utcTimestampSchema } from "./shared.js";

export const REVIEW_DELTA_VERSION = 1;
export const MAX_REVIEW_DELTA_REPORT_BYTES = 2 * 1024 * 1024;

const repoPathsSchema = z.array(repoPathSchema).refine(
  (paths) => paths.length === new Set(paths).size, "Repository paths must be unique",
);
export const reviewDeltaPathsSchema = repoPathsSchema.refine(
  (paths) => paths.length > 0, "At least one reviewed path is required",
);

const reviewedFileSchema = z.strictObject({
  path: repoPathSchema,
  blob: gitObjectIdSchema,
  mode: z.enum(["100644", "100755"]),
});

export const reviewMarkerSchema = contributionSessionSchema.extend({
  kind: z.literal("review-marker"),
  schemaVersion: z.literal(REVIEW_DELTA_VERSION),
  id: recordIdSchema,
  reviewer: textSchema,
  reviewedHead: gitObjectIdSchema,
  recordedAt: utcTimestampSchema,
  paths: z.array(reviewedFileSchema).min(1).refine(
    (files) => new Set(files.map(({ path }) => path)).size === files.length, "Reviewed paths must be unique",
  ),
  checkpointId: recordIdSchema.optional(),
});

export const reviewDeltaAncestrySchema = z.enum([
  "same", "descendant", "target-not-descendant", "source-unavailable", "history-incomplete", "inspection-failed",
]);

const STATUS_BY_PATH_REASON = {
  FILE_UNCHANGED: "unchanged",
  PATH_CHANGED: "changed",
  PATH_DIRTY: "changed",
  PATH_REMOVED: "removed",
  PATH_UNSUPPORTED: "unverified",
  TARGET_NOT_DESCENDANT: "unverified",
  SOURCE_UNAVAILABLE: "unverified",
  HISTORY_INCOMPLETE: "unverified",
  INSPECTION_FAILED: "unverified",
} as const;

const pathResultSchema = z.strictObject({
  path: repoPathSchema,
  status: z.enum(["unchanged", "changed", "removed", "unverified"]),
  reasonCode: z.enum(Object.keys(STATUS_BY_PATH_REASON) as Array<keyof typeof STATUS_BY_PATH_REASON>),
}).refine(
  ({ status, reasonCode }) => STATUS_BY_PATH_REASON[reasonCode] === status,
  { path: ["reasonCode"], message: "Reason code is inconsistent with the path status" },
);

const checkpointVerificationSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("evaluated"),
    // These are the existing verifier's results, including stale and unverified outcomes.
    testResults: verifyReportSchema.shape.results.refine(
      (results) => results.every(({ kind }) => kind === "test-passed"), "Expected test claim results",
    ),
  }),
  z.strictObject({
    status: z.literal("unavailable"),
    reasonCode: z.enum(["CHECKPOINT_MISSING", "CHECKPOINT_INVALID", "CHECKPOINT_COMMIT_MISMATCH", "INSPECTION_FAILED"]),
  }),
]);

export const reviewDeltaReportSchema = z.strictObject({
  kind: z.literal("review-delta-report"),
  schemaVersion: z.literal(REVIEW_DELTA_VERSION),
  marker: reviewMarkerSchema,
  generatedAt: utcTimestampSchema,
  targetCheckout: reportCheckoutSchema,
  ancestry: reviewDeltaAncestrySchema,
  paths: z.array(pathResultSchema),
  // Endpoint additions outside the marker's scope. Null means the listing was unavailable.
  newPathsOutsideScope: repoPathsSchema.nullable(),
  checkpointVerification: checkpointVerificationSchema.optional(),
}).superRefine((report, context) => {
  const { marker, ancestry, paths, newPathsOutsideScope, targetCheckout, checkpointVerification } = report;
  const scope = new Set(marker.paths.map(({ path }) => path));
  const observed = new Set(paths.map(({ path }) => path));
  if (paths.length !== scope.size || observed.size !== scope.size || paths.some(({ path }) => !scope.has(path))) {
    context.addIssue({ code: "custom", path: ["paths"], message: "Expected exactly one result per reviewed path" });
  }
  if (newPathsOutsideScope?.some((path) => scope.has(path))) {
    context.addIssue({ code: "custom", path: ["newPathsOutsideScope"], message: "New paths must be outside review scope" });
  }
  if (paths.some(({ status }) => status === "unchanged") &&
      (ancestry !== "same" && ancestry !== "descendant" || targetCheckout.worktreeState === "unknown")) {
    context.addIssue({ code: "custom", path: ["paths"], message: "Inherited review requires known checkout state and ancestry" });
  }
  if (ancestry !== "inspection-failed" &&
      (targetCheckout.head === null || (ancestry === "same") !== (targetCheckout.head === marker.reviewedHead))) {
    context.addIssue({ code: "custom", path: ["ancestry"], message: "Ancestry is inconsistent with the endpoint commits" });
  }
  if (Boolean(marker.checkpointId) !== Boolean(checkpointVerification)) {
    context.addIssue({ code: "custom", path: ["checkpointVerification"], message: "Expected a verification outcome only for a linked checkpoint" });
  }
});

export type ReviewMarker = z.infer<typeof reviewMarkerSchema>;
export type ReviewDeltaReport = z.infer<typeof reviewDeltaReportSchema>;
export type ReviewDeltaPathResult = z.infer<typeof pathResultSchema>;
