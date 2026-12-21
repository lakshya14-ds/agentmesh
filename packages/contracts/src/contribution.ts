import { z } from "zod";
import { taskSchema } from "./checkpoint.js";
import { testEvidenceSchema } from "./evidence.js";
import {
  gitObjectIdSchema, recordIdSchema, recordIdsSchema, repoPathSchema, reportCheckoutSchema,
  textSchema, utcTimestampSchema,
} from "./shared.js";

export const CONTRIBUTION_RECEIPT_VERSION = 1;
export const MAX_CONTRIBUTION_RECEIPT_BYTES = 2 * 1024 * 1024;

export const contributionSessionSchema = z.strictObject({
  taskId: recordIdSchema,
  sessionId: z.uuidv4(),
});

const repoPathsSchema = z.array(repoPathSchema).refine(
  (paths) => paths.length === new Set(paths).size, "Repository paths must be unique",
);

export const contributionEditObservationSchema = z.strictObject({
  checkout: reportCheckoutSchema,
  commitCount: z.int().nonnegative().nullable(),
  changedPaths: repoPathsSchema,
  reason: z.enum([
    "RANGE_CONFIRMED", "RANGE_UNAVAILABLE", "RANGE_NOT_LINEAR", "RANGE_MIXED_AUTHORS",
    "RANGE_EMPTY", "CHECKOUT_CHANGED", "CHECKOUT_DIRTY", "PATH_SCOPE_MISMATCH",
  ]),
});

export const contributionReviewActionSchema = z.enum(["inspected", "approved", "requested-changes"]);

const declarationFields = {
  id: recordIdSchema,
  tool: textSchema,
  declaredBy: z.literal("operator"),
  recordedAt: utcTimestampSchema,
};

export const contributionRecordSchema = z.discriminatedUnion("role", [
  z.strictObject({
    ...declarationFields,
    role: z.literal("implement"),
    baseHead: gitObjectIdSchema,
    head: gitObjectIdSchema,
    repoPaths: repoPathsSchema,
    singleWriterDeclared: z.boolean(),
    gitObservation: contributionEditObservationSchema,
    attribution: z.enum(["declared", "Unknown"]),
  }),
  z.strictObject({
    ...declarationFields,
    role: z.literal("review"),
    atHead: gitObjectIdSchema,
    reviewAction: contributionReviewActionSchema,
  }),
  z.strictObject({
    ...declarationFields,
    role: z.literal("check-run"),
    receiptId: recordIdSchema,
  }),
]).superRefine((record, context) => {
  if (record.role !== "implement") return;
  const { gitObservation, baseHead, head, repoPaths, singleWriterDeclared, attribution } = record;
  const scope = new Set(repoPaths);
  const confirmed = gitObservation.reason === "RANGE_CONFIRMED";
  if (confirmed && (
    baseHead === head || gitObservation.checkout.head !== head || gitObservation.checkout.worktreeState !== "clean" ||
    !gitObservation.commitCount || scope.size === 0 ||
    scope.size !== gitObservation.changedPaths.length || gitObservation.changedPaths.some((path) => !scope.has(path))
  )) {
    context.addIssue({ code: "custom", path: ["gitObservation"], message: "Confirmed range needs a clean matching checkout and exact path scope" });
  }
  if ((attribution === "declared") !== (confirmed && singleWriterDeclared)) {
    context.addIssue({ code: "custom", path: ["attribution"], message: "Attribution needs a confirmed range and an explicit single-writer declaration" });
  }
});

export const contributionCheckBindingSchema = contributionSessionSchema.extend({
  schemaVersion: z.literal(CONTRIBUTION_RECEIPT_VERSION),
  receiptId: recordIdSchema,
});

export const contributionCheckReceiptSchema = contributionSessionSchema.extend({
  receiptId: recordIdSchema,
  namedCheck: testEvidenceSchema.shape.namedCheck,
  checkConfigFingerprint: testEvidenceSchema.shape.checkConfigFingerprint,
  startCheckout: testEvidenceSchema.shape.startCheckout,
  endCheckout: testEvidenceSchema.shape.endCheckout,
  outcome: testEvidenceSchema.shape.outcome,
  observedAt: testEvidenceSchema.shape.observedAt,
});

export const contributionReceiptSchema = contributionSessionSchema.extend({
  kind: z.literal("contribution-receipt"),
  schemaVersion: z.literal(CONTRIBUTION_RECEIPT_VERSION),
  task: taskSchema,
  records: z.array(contributionRecordSchema),
  checkReceipts: z.array(contributionCheckReceiptSchema),
  checkpointIds: recordIdsSchema,
  exportedAt: utcTimestampSchema,
}).superRefine((receipt, context) => {
  const evidenceIds = new Set<string>();
  receipt.checkReceipts.forEach((evidence, index) => {
    if (evidenceIds.has(evidence.receiptId) || evidence.taskId !== receipt.taskId || evidence.sessionId !== receipt.sessionId) {
      context.addIssue({ code: "custom", path: ["checkReceipts", index], message: "Expected unique check evidence for this task session" });
    }
    evidenceIds.add(evidence.receiptId);
  });
  const recordIds = new Set<string>();
  const linked = new Set<string>();
  receipt.records.forEach((record, index) => {
    if (recordIds.has(record.id)) {
      context.addIssue({ code: "custom", path: ["records", index, "id"], message: "Contribution record IDs must be unique" });
    }
    recordIds.add(record.id);
    if (record.role !== "check-run") return;
    if (!evidenceIds.has(record.receiptId) || linked.has(record.receiptId)) {
      context.addIssue({ code: "custom", path: ["records", index, "receiptId"], message: "Expected one record per included runner receipt" });
    }
    linked.add(record.receiptId);
  });
  if (receipt.checkReceipts.some(({ receiptId }) => !linked.has(receiptId))) {
    context.addIssue({ code: "custom", path: ["checkReceipts"], message: "Every included runner receipt must be referenced" });
  }
});

export type ContributionSession = z.infer<typeof contributionSessionSchema>;
export type ContributionEditObservation = z.infer<typeof contributionEditObservationSchema>;
export type ContributionReviewAction = z.infer<typeof contributionReviewActionSchema>;
export type ContributionRecord = z.infer<typeof contributionRecordSchema>;
export type ContributionCheckBinding = z.infer<typeof contributionCheckBindingSchema>;
export type ContributionCheckReceipt = z.infer<typeof contributionCheckReceiptSchema>;
export type ContributionReceipt = z.infer<typeof contributionReceiptSchema>;
