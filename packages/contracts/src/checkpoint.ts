import { z } from "zod";
import {
  SCHEMA_VERSION,
  checkoutSchema,
  namedCheckSchema,
  recordIdSchema,
  recordIdsSchema,
  repoPathSchema,
  textSchema,
  utcTimestampSchema,
} from "./shared.js";

export const claimKindSchema = z.enum(["file-unchanged", "test-passed", "workflow", "assertion"]);
export const workflowStateSchema = z.enum(["pending", "historical"]);

const claimFields = {
  id: recordIdSchema,
  text: textSchema,
  evidenceIds: recordIdsSchema,
  paths: z.array(repoPathSchema).optional(),
};

export const claimSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...claimFields, kind: z.literal("file-unchanged"), paths: z.array(repoPathSchema).min(1) }),
  z.strictObject({ ...claimFields, kind: z.literal("test-passed"), namedCheck: namedCheckSchema }),
  z.strictObject({ ...claimFields, kind: z.literal("workflow"), workflowState: workflowStateSchema }),
  z.strictObject({ ...claimFields, kind: z.literal("assertion") }),
]);

export const taskSchema = z.strictObject({ title: textSchema, goal: textSchema });

export const checkpointInputSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  task: taskSchema,
  authoringAgent: textSchema,
  notes: textSchema.optional(),
  claims: z.array(claimSchema).refine(
    (claims) => new Set(claims.map(({ id }) => id)).size === claims.length,
    "Claim IDs must be unique within a checkpoint",
  ),
  constraints: z.array(textSchema),
  failedAttempts: z.array(textSchema),
  nextActions: z.array(textSchema),
});

export const checkpointSchema = checkpointInputSchema.extend({
  id: recordIdSchema,
  createdAt: utcTimestampSchema,
  sourceCheckout: checkoutSchema,
});

export type Claim = z.infer<typeof claimSchema>;
export type ClaimKind = z.infer<typeof claimKindSchema>;
export type CheckpointInput = z.infer<typeof checkpointInputSchema>;
export type Checkpoint = z.infer<typeof checkpointSchema>;
