import { z } from "zod";
import { claimKindSchema, taskSchema } from "./checkpoint.js";
import {
  SCHEMA_VERSION,
  checkoutSchema,
  recordIdSchema,
  recordIdsSchema,
  reportCheckoutSchema,
  textSchema,
  utcTimestampSchema,
} from "./shared.js";

export const claimStatusSchema = z.enum(["applicable", "historical-pending", "needs-fresh-check", "unverified"]);
export type ClaimStatus = z.infer<typeof claimStatusSchema>;

export const CLAIM_STATUS_LABELS = {
  applicable: "Applicable",
  "historical-pending": "Historical / Pending",
  "needs-fresh-check": "Needs Fresh Check",
  unverified: "Unverified",
} as const satisfies Record<ClaimStatus, string>;

export const STATUS_BY_REASON = {
  DECLARED_PENDING: "historical-pending",
  HISTORY_ONLY: "historical-pending",
  EVIDENCE_MISSING: "unverified",
  EVIDENCE_UNSUPPORTED: "unverified",
  EVIDENCE_MISMATCH: "unverified",
  SOURCE_UNAVAILABLE: "unverified",
  INSPECTION_FAILED: "unverified",
  TARGET_NOT_DESCENDANT: "needs-fresh-check",
  FILE_UNCHANGED: "applicable",
  PATH_CHANGED: "needs-fresh-check",
  TEST_PASS_MATCHED: "applicable",
  TEST_COMMIT_CHANGED: "needs-fresh-check",
  CHECKOUT_DIRTY: "needs-fresh-check",
  CHECK_CONFIG_CHANGED: "needs-fresh-check",
  NO_VALID_PASS: "unverified",
  SNAPSHOT_CHANGED: "unverified",
} as const satisfies Record<string, ClaimStatus>;

export type ReasonCode = keyof typeof STATUS_BY_REASON;
export const reasonCodeSchema = z.enum(Object.keys(STATUS_BY_REASON) as ReasonCode[]);
export const providerModeSchema = z.enum(["none", "gemini", "fallback"]);

export const claimResultSchema = z.strictObject({
  claimId: recordIdSchema,
  kind: claimKindSchema,
  text: textSchema,
  status: claimStatusSchema,
  reasonCode: reasonCodeSchema,
  additionalReasonCodes: z.array(reasonCodeSchema).optional(),
  supportingEvidenceIds: recordIdsSchema,
  nextAction: textSchema.optional(),
}).superRefine((claim, ctx) => {
  if (STATUS_BY_REASON[claim.reasonCode] !== claim.status) {
    ctx.addIssue({ code: "custom", path: ["reasonCode"], message: "Reason code is inconsistent with the claim status" });
  }
  if (
    (claim.reasonCode === "FILE_UNCHANGED" && claim.kind !== "file-unchanged") ||
    (claim.reasonCode === "TEST_PASS_MATCHED" && claim.kind !== "test-passed")
  ) {
    ctx.addIssue({ code: "custom", path: ["reasonCode"], message: "Proof does not match the claim kind" });
  }
  if (claim.status === "applicable" && claim.supportingEvidenceIds.length === 0) {
    ctx.addIssue({ code: "custom", path: ["supportingEvidenceIds"], message: "An applicable claim needs supporting evidence" });
  }
});

const reportFields = {
  schemaVersion: z.literal(SCHEMA_VERSION),
  checkpointId: recordIdSchema,
  generatedAt: utcTimestampSchema,
  task: taskSchema,
  sourceCheckout: checkoutSchema,
  targetCheckout: reportCheckoutSchema,
};

export const verifyReportSchema = z.strictObject({
  ...reportFields,
  verifierVersion: textSchema,
  providerMode: providerModeSchema,
  results: z.array(claimResultSchema).refine(
    (results) => new Set(results.map(({ claimId }) => claimId)).size === results.length,
    "A report can only include one result per claim",
  ),
});

export const resumePacketSchema = z.strictObject({
  ...reportFields,
  carryForward: z.array(claimResultSchema),
  recheck: z.array(claimResultSchema),
  pendingOrHistorical: z.array(claimResultSchema),
  evidenceGaps: z.array(claimResultSchema),
  constraints: z.array(textSchema),
  failedAttempts: z.array(textSchema),
  nextActions: z.array(textSchema),
}).superRefine((packet, ctx) => {
  const sections = [
    ["carryForward", "applicable"],
    ["recheck", "needs-fresh-check"],
    ["pendingOrHistorical", "historical-pending"],
    ["evidenceGaps", "unverified"],
  ] as const;
  const seen = new Set<string>();
  for (const [section, status] of sections) {
    for (const [index, claim] of packet[section].entries()) {
      if (claim.status !== status) {
        ctx.addIssue({ code: "custom", path: [section, index, "status"], message: "Claim belongs in a different section" });
      }
      if (seen.has(claim.claimId)) {
        ctx.addIssue({ code: "custom", path: [section, index, "claimId"], message: "Claim appears more than once in the packet" });
      }
      seen.add(claim.claimId);
    }
  }
});

export type ClaimResult = z.infer<typeof claimResultSchema>;
export type VerifyReport = z.infer<typeof verifyReportSchema>;
export type ResumePacket = z.infer<typeof resumePacketSchema>;
