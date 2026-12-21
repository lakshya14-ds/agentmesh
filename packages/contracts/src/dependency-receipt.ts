
import { z } from "zod";
import { contributionSessionSchema } from "./contribution.js";
import { gitObjectIdSchema, recordIdSchema, repoPathSchema, textSchema } from "./shared.js";

export const DEPENDENCY_RECEIPT_VERSION = 1;
export const MAX_DEPENDENCY_RECEIPT_BYTES = 2 * 1024 * 1024;
export const MAX_DEPENDENCY_MANIFEST_BYTES = 1024 * 1024;

export const dependencySectionSchema = z.enum(["dependencies", "devDependencies"]);
const noControlCharacters = (value: string) => !/\p{Cc}/u.test(value);
export const dependencyNameSchema = z.string().regex(/^(?:@[^/@\\:\s]+\/)?[^/@\\:\s]+$/u).refine(noControlCharacters);
export const dependencySpecifierSchema = z.string().refine(
  (value) => noControlCharacters(value) &&
    !/^(?:(?:git\+)?file:|(?:link|portal|workspace):)?\s*(?:[/\\]|[a-z]:)/iu.test(value.trim()),
  "Expected a portable declared specifier",
);

const manifestPathSchema = repoPathSchema.refine((path) => path.split("/").at(-1) === "package.json");
const lockfileNames = new Set(["bun.lock", "bun.lockb", "npm-shrinkwrap.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"]);
export function isDependencyLockfile(path: string): boolean {
  return lockfileNames.has(path.split("/").at(-1) ?? "");
}

const declarationTextSchema = textSchema.pipe(z.string().max(1000).refine(noControlCharacters));
const rowReferenceSchema = z.strictObject({
  manifestPath: manifestPathSchema,
  name: dependencyNameSchema,
  fromSection: dependencySectionSchema.nullable(),
  toSection: dependencySectionSchema.nullable(),
}).refine(({ fromSection, toSection }) => fromSection !== null || toSection !== null, "Expected at least one section");

export type DependencyRowReference = z.infer<typeof rowReferenceSchema>;
export function dependencyRowKey({ manifestPath, name, fromSection, toSection }: DependencyRowReference): string {
  return JSON.stringify([manifestPath, name, fromSection, toSection]);
}

export const dependencyRationaleInputSchema = z.strictObject({
  schemaVersion: z.literal(DEPENDENCY_RECEIPT_VERSION),
  entries: z.array(z.strictObject({ row: rowReferenceSchema, contributionRecordId: recordIdSchema, text: declarationTextSchema }))
    .refine((entries) => new Set(entries.map(({ row }) => dependencyRowKey(row))).size === entries.length,
      "Each dependency row accepts one rationale"),
});

const entrySchema = z.strictObject({ section: dependencySectionSchema, specifier: dependencySpecifierSchema });
const declarationFields = {
  declaredBy: z.literal("operator"),
  text: declarationTextSchema,
  contribution: z.strictObject({
    recordId: recordIdSchema,
    tool: textSchema,
    attribution: z.enum(["declared", "Unknown"]),
  }),
};
const rationaleSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("missing") }),
  z.strictObject({ status: z.literal("declared"), ...declarationFields }),
]);
const unverifiableRationaleSchema = z.strictObject({
  row: rowReferenceSchema,
  status: z.literal("unverifiable"),
  reasonCode: z.literal("MANIFEST_UNAVAILABLE"),
  ...declarationFields,
});

const changeSchema = z.strictObject({
  name: dependencyNameSchema,
  change: z.enum(["added", "removed", "updated", "moved"]),
  before: entrySchema.nullable(),
  after: entrySchema.nullable(),
  rationale: rationaleSchema,
}).refine(({ change, before, after }) => {
  if (before === null) return change === "added" && after !== null;
  if (after === null) return change === "removed";
  if (before.section !== after.section) return change === "moved";
  return change === "updated" && before.specifier !== after.specifier;
}, "Change must match the declared endpoint entries");

const manifestSchema = z.discriminatedUnion("status", [
  z.strictObject({
    path: manifestPathSchema,
    status: z.literal("observed"),
    change: z.enum(["added", "removed", "modified"]),
    dependencies: z.array(changeSchema),
  }),
  z.strictObject({
    path: manifestPathSchema,
    status: z.literal("unavailable"),
    gaps: z.array(z.strictObject({
      endpoint: z.enum(["base", "head"]),
      reasonCode: z.enum(["MANIFEST_MALFORMED", "MANIFEST_OVERSIZED", "MANIFEST_UNREADABLE", "MANIFEST_UNSUPPORTED"]),
    })).min(1).max(2).refine((gaps) => new Set(gaps.map(({ endpoint }) => endpoint)).size === gaps.length),
  }),
]);

const comparisonSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("complete"),
    outcome: z.enum(["dependency-changes", "lockfile-only", "no-supported-dependency-changes"]),
  }),
  z.strictObject({ status: z.literal("partial"), reasonCode: z.literal("MANIFEST_EVIDENCE_GAPS") }),
  z.strictObject({
    status: z.literal("unavailable"),
    reasonCode: z.enum(["SOURCE_UNAVAILABLE", "TARGET_UNAVAILABLE", "TARGET_NOT_DESCENDANT", "HISTORY_INCOMPLETE", "INSPECTION_FAILED"]),
  }),
]);

export const dependencyReceiptSchema = contributionSessionSchema.extend({
  kind: z.literal("dependency-receipt"),
  schemaVersion: z.literal(DEPENDENCY_RECEIPT_VERSION),
  baseHead: gitObjectIdSchema,
  head: gitObjectIdSchema,
  comparison: comparisonSchema,
  manifests: z.array(manifestSchema),
  lockfiles: z.array(repoPathSchema.refine(isDependencyLockfile)),
  unverifiableRationales: z.array(unverifiableRationaleSchema).min(1).optional(),
}).superRefine(({ comparison, manifests, lockfiles, baseHead, head, unverifiableRationales }, context) => {
  if (new Set(manifests.map(({ path }) => path)).size !== manifests.length) {
    context.addIssue({ code: "custom", path: ["manifests"], message: "Expected unique manifest paths" });
  }
  if (new Set(lockfiles).size !== lockfiles.length) {
    context.addIssue({ code: "custom", path: ["lockfiles"], message: "Expected unique lockfile paths" });
  }
  const unavailablePaths = new Set(manifests.filter(({ status }) => status === "unavailable").map(({ path }) => path));
  if (unverifiableRationales) {
    const keys = new Set(unverifiableRationales.map(({ row }) => dependencyRowKey(row)));
    if (keys.size !== unverifiableRationales.length ||
        unverifiableRationales.some(({ row }) => !unavailablePaths.has(row.manifestPath))) {
      context.addIssue({ code: "custom", path: ["unverifiableRationales"], message: "Expected unique references to unavailable manifests" });
    }
  }
  const hasGaps = unavailablePaths.size > 0;
  const hasChanges = manifests.some((row) => row.status === "observed" && row.dependencies.length > 0);
  if ((comparison.status === "partial") !== hasGaps ||
      (comparison.status === "unavailable" && (manifests.length > 0 || lockfiles.length > 0)) ||
      (comparison.status === "complete" && (comparison.outcome === "dependency-changes") !== hasChanges) ||
      (comparison.status === "complete" && comparison.outcome === "lockfile-only" && (manifests.length > 0 || !lockfiles.length)) ||
      (baseHead === head && (manifests.length > 0 || lockfiles.length > 0))) {
    context.addIssue({ code: "custom", path: ["comparison"], message: "Comparison does not match the available observations" });
  }
  for (const [index, manifest] of manifests.entries()) {
    if (manifest.status !== "observed") continue;
    const keys = manifest.dependencies.map(({ name, before, after }) =>
      dependencyRowKey({ manifestPath: manifest.path, name, fromSection: before?.section ?? null, toSection: after?.section ?? null }));
    if (new Set(keys).size !== keys.length ||
        manifest.dependencies.some((row) => manifest.change === "added" && row.change !== "added" ||
          manifest.change === "removed" && row.change !== "removed")) {
      context.addIssue({ code: "custom", path: ["manifests", index, "dependencies"], message: "Inconsistent manifest changes" });
    }
  }
});

export type DependencyReceipt = z.infer<typeof dependencyReceiptSchema>;
export type DependencyManifestResult = z.infer<typeof manifestSchema>;
export type DependencyChange = z.infer<typeof changeSchema>;
export type DependencySection = z.infer<typeof dependencySectionSchema>;
export type DependencyRationaleInput = z.infer<typeof dependencyRationaleInputSchema>;
