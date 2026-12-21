import { z } from "zod";
import { taskSchema } from "./checkpoint.js";
import { testEvidenceSchema } from "./evidence.js";
import { claimResultSchema } from "./report.js";
import {
  checkoutSchema, namedCheckSchema, recordIdSchema, reportCheckoutSchema, textSchema, utcTimestampSchema,
} from "./shared.js";

export const RECONCILIATION_REPORT_VERSION = 1;
export const MAX_RECONCILIATION_REPORT_BYTES = 2 * 1024 * 1024;

const sourceSlotSchema = z.enum(["left", "right"]);
const ancestrySchema = z.enum([
  "same", "descendant", "target-not-descendant", "source-unavailable", "history-incomplete", "inspection-failed",
]);

const sourceResultSchema = z.strictObject({
  result: claimResultSchema,
  namedCheck: namedCheckSchema.optional(),
}).refine(({ result, namedCheck }) => (result.kind === "test-passed") === (namedCheck !== undefined), {
  path: ["namedCheck"],
  message: "Only test pass claims require a named check",
});

const sourceSchema = z.strictObject({
  checkpointId: recordIdSchema,
  authoringAgent: textSchema,
  task: taskSchema,
  sourceCheckout: checkoutSchema,
  ancestry: ancestrySchema,
  results: z.array(sourceResultSchema).refine(
    (rows) => new Set(rows.map(({ result }) => result.claimId)).size === rows.length,
    "A source can include only one result per claim",
  ),
});

const memberSchema = z.strictObject({
  source: sourceSlotSchema,
  checkpointId: recordIdSchema,
  claimId: recordIdSchema,
});

const checkGroupSchema = z.strictObject({
  namedCheck: namedCheckSchema,
  checkConfigFingerprint: testEvidenceSchema.shape.checkConfigFingerprint,
  members: z.array(memberSchema).min(1),
});

// Keep the public projection free of localLogRef and the command definition.
const receiptSummarySchema = testEvidenceSchema.pick({
  id: true,
  namedCheck: true,
  checkConfigFingerprint: true,
  startCheckout: true,
  endCheckout: true,
  outcome: true,
  observedAt: true,
});

const receivingAttemptSchema = z.discriminatedUnion("reasonCode", [
  z.strictObject({
    reasonCode: z.enum(["EVIDENCE_MISSING", "EVIDENCE_UNSUPPORTED"]),
    receiptId: recordIdSchema,
  }),
  z.strictObject({
    reasonCode: z.enum([
      "TEST_PASS_MATCHED", "EVIDENCE_MISMATCH", "INSPECTION_FAILED", "TEST_COMMIT_CHANGED",
      "CHECKOUT_DIRTY", "CHECK_CONFIG_CHANGED", "NO_VALID_PASS", "SNAPSHOT_CHANGED",
    ]),
    receipt: receiptSummarySchema,
  }),
]);

export const reconciliationReportSchema = z.strictObject({
  kind: z.literal("reconciliation-report"),
  schemaVersion: z.literal(RECONCILIATION_REPORT_VERSION),
  generatedAt: utcTimestampSchema,
  verifierVersion: textSchema,
  targetCheckout: reportCheckoutSchema,
  inspection: z.enum(["complete", "incomplete"]),
  sources: z.strictObject({ left: sourceSchema, right: sourceSchema }),
  checkGroups: z.array(checkGroupSchema),
  receivingAttempt: receivingAttemptSchema.optional(),
}).superRefine((report, ctx) => {
  const { inspection, sources, targetCheckout, checkGroups, receivingAttempt } = report;
  const knownTarget = targetCheckout.head !== null && targetCheckout.worktreeState !== "unknown";
  const ready = inspection === "complete" && targetCheckout.worktreeState === "clean";
  if (inspection === "complete" && !knownTarget) {
    ctx.addIssue({ code: "custom", path: ["inspection"], message: "Complete inspection requires a known target state" });
  }
  if (checkGroups.length && !ready) {
    ctx.addIssue({ code: "custom", path: ["checkGroups"], message: "Check groups require a fully inspected clean target" });
  }

  const rows = {
    left: new Map(sources.left.results.map((row) => [row.result.claimId, row])),
    right: new Map(sources.right.results.map((row) => [row.result.claimId, row])),
  };
  const groups = new Map<string, (typeof checkGroups)[number]>();
  const members = new Set<string>();
  for (const [groupIndex, group] of checkGroups.entries()) {
    if (groups.has(group.namedCheck)) {
      ctx.addIssue({ code: "custom", path: ["checkGroups", groupIndex, "namedCheck"], message: "Duplicate check group" });
    }
    groups.set(group.namedCheck, group);
    for (const [memberIndex, member] of group.members.entries()) {
      const path = ["checkGroups", groupIndex, "members", memberIndex];
      const source = sources[member.source];
      const row = rows[member.source].get(member.claimId);
      if (source.checkpointId !== member.checkpointId || !row) {
        ctx.addIssue({ code: "custom", path, message: "Member must reference a claim in its source checkpoint" });
        continue;
      }
      const key = member.source + ":" + member.claimId;
      if (members.has(key)) {
        ctx.addIssue({ code: "custom", path, message: "A source claim can belong to only one check group" });
      }
      members.add(key);
      const eligible = row.namedCheck === group.namedCheck &&
        row.result.reasonCode === "TEST_COMMIT_CHANGED" &&
        !row.result.additionalReasonCodes?.length &&
        row.result.supportingEvidenceIds.length > 0 &&
        source.ancestry === "descendant" && source.sourceCheckout.head !== targetCheckout.head;
      if (!eligible) {
        ctx.addIssue({ code: "custom", path, message: "Member must need only a fresh run of this check on a descendant" });
      }
    }
  }

  if (receivingAttempt?.reasonCode === "TEST_PASS_MATCHED") {
    const receipt = receivingAttempt.receipt;
    const group = groups.get(receipt.namedCheck);
    const matched = ready && receipt.outcome.status === "passed" &&
      receipt.checkConfigFingerprint === group?.checkConfigFingerprint &&
      receipt.startCheckout.head === targetCheckout.head && receipt.endCheckout.head === targetCheckout.head &&
      receipt.startCheckout.worktreeState === "clean" && receipt.endCheckout.worktreeState === "clean" &&
      receipt.startCheckout.branch === receipt.endCheckout.branch;
    if (!matched) {
      ctx.addIssue({
        code: "custom", path: ["receivingAttempt"],
        message: "A matched pass requires a clean receiving run for a current check group",
      });
    }
  }
});

export type ReconciliationReport = z.infer<typeof reconciliationReportSchema>;
