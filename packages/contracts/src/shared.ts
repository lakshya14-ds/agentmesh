import { z } from "zod";

export const SCHEMA_VERSION = 1;

export const recordIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
export const recordIdsSchema = z.array(recordIdSchema).refine(
  (ids) => new Set(ids).size === ids.length,
  "IDs must be unique within the list",
);
export const gitObjectIdSchema = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
export const utcTimestampSchema = z.iso.datetime();
export const textSchema = z.string().min(1).refine((value) => value.trim().length > 0, "Expected non-blank text");
export const namedCheckSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

export const repoPathSchema = z.string().min(1).refine(
  (path) =>
    !path.includes("\\") &&
    !/^[A-Za-z]:/.test(path) &&
    Array.from(path).every((character) => character.charCodeAt(0) > 31 && character !== "\u007f") &&
    path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== ".."),
  "Expected a literal slash-separated path relative to the repository root",
);

export const worktreeStateSchema = z.enum(["clean", "dirty", "unknown"]);
export const checkoutSchema = z.strictObject({
  head: gitObjectIdSchema,
  worktreeState: worktreeStateSchema,
  branch: textSchema.optional(),
});
export const reportCheckoutSchema = z.union([
  checkoutSchema,
  z.strictObject({ head: z.null(), worktreeState: z.literal("unknown") }),
]);

const stateDirectory = ".agentmesh";
export const CLI_DEFAULTS = {
  stateDirectory,
  checkpointsDirectory: `${stateDirectory}/checkpoints`,
  evidenceDirectory: `${stateDirectory}/evidence`,
  verifyOutput: "stdout",
  resumeOutput: "stdout",
  aiEnabled: false,
} as const;

export const CLI_EXIT_CODES = { success: 0, invalidInput: 2, inspectionOrIo: 3 } as const;

export type Checkout = z.infer<typeof checkoutSchema>;
export type ReportCheckout = z.infer<typeof reportCheckoutSchema>;
