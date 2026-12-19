import { z } from "zod";
import {
  SCHEMA_VERSION,
  checkoutSchema,
  gitObjectIdSchema,
  namedCheckSchema,
  recordIdSchema,
  repoPathSchema,
  reportCheckoutSchema,
  utcTimestampSchema,
} from "./shared.js";

const evidenceFields = { schemaVersion: z.literal(SCHEMA_VERSION), id: recordIdSchema };

export const fileEvidenceSchema = z.strictObject({
  ...evidenceFields,
  kind: z.literal("file"),
  sourceHead: gitObjectIdSchema,
  path: repoPathSchema,
  blob: gitObjectIdSchema,
  mode: z.enum(["100644", "100755"]),
  pathDirty: z.boolean(),
});

const checkOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("passed"), exitCode: z.literal(0) }),
  z.strictObject({ status: z.literal("failed"), exitCode: z.int().positive() }),
  z.strictObject({ status: z.enum(["timed-out", "interrupted", "spawn-error"]), exitCode: z.null() }),
]);

export const testEvidenceSchema = z.strictObject({
  ...evidenceFields,
  kind: z.literal("test-run"),
  namedCheck: namedCheckSchema,
  checkConfigFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  startCheckout: checkoutSchema,
  endCheckout: reportCheckoutSchema,
  outcome: checkOutcomeSchema,
  observedAt: utcTimestampSchema,
  localLogRef: repoPathSchema,
});

export const evidenceSchema = z.discriminatedUnion("kind", [fileEvidenceSchema, testEvidenceSchema]);

export type FileEvidence = z.infer<typeof fileEvidenceSchema>;
export type TestEvidence = z.infer<typeof testEvidenceSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
