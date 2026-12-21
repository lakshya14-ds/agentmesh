
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { dependencyRationaleInputSchema, dependencyReceiptSchema } from "../src/index.js";

const golden = JSON.parse(readFileSync(new URL("../fixtures/dependency-receipt/v1/receipt.valid.json", import.meta.url), "utf8"));

test("parses the golden dependency receipt and enforces its standalone version", () => {
  expect(dependencyReceiptSchema.parse(golden)).toEqual(golden);
  for (const invalid of [
    { schemaVersion: 2 }, { extra: true }, { baseHead: "HEAD" },
    { comparison: { status: "unavailable", reasonCode: "SOURCE_UNAVAILABLE" } },
    { comparison: { status: "complete", outcome: "lockfile-only" } },
    { manifests: [...golden.manifests, golden.manifests[0]] },
  ]) {
    expect(dependencyReceiptSchema.safeParse({ ...golden, ...invalid }).success).toBe(false);
  }
});

test("requires unique literal rationale references and contribution IDs", () => {
  const row = { manifestPath: "packages/web client/package.json", name: "left-pad", fromSection: "dependencies", toSection: "devDependencies" };
  const entry = { row, contributionRecordId: "edit-1", text: "Build-only use" };
  const input = { schemaVersion: 1, entries: [entry] };
  expect(dependencyRationaleInputSchema.parse(input)).toEqual(input);
  for (const entries of [
    [entry, entry],
    [{ ...entry, contributionRecordId: "../other" }],
    [{ ...entry, row: { ...row, manifestPath: "/some/package.json" } }],
    [{ ...entry, row: { ...row, fromSection: null, toSection: null } }],
    [{ ...entry, attribution: "declared" }],
  ]) {
    expect(dependencyRationaleInputSchema.safeParse({ ...input, entries }).success).toBe(false);
  }
});

test("validates unverifiable rationale only against an unavailable manifest", () => {
  const [observed, unavailable] = golden.manifests;
  const rationale = {
    row: { manifestPath: unavailable.path, name: "left-pad", fromSection: "dependencies", toSection: "devDependencies" },
    status: "unverifiable", reasonCode: "MANIFEST_UNAVAILABLE", declaredBy: "operator", text: "Build-only use",
    contribution: { recordId: "edit-1", tool: "Fixture author", attribution: "Unknown" },
  };
  const partial = {
    ...golden,
    comparison: { status: "partial", reasonCode: "MANIFEST_EVIDENCE_GAPS" },
    manifests: [observed, { path: unavailable.path, status: "unavailable", gaps: [{ endpoint: "head", reasonCode: "MANIFEST_OVERSIZED" }] }],
    unverifiableRationales: [rationale],
  };
  expect(dependencyReceiptSchema.parse(partial)).toEqual(partial);
  for (const invalid of [
    [rationale, rationale],
    [{ ...rationale, row: { ...rationale.row, manifestPath: observed.path } }],
    [{ ...rationale, status: "declared" }],
  ]) {
    expect(dependencyReceiptSchema.safeParse({ ...partial, unverifiableRationales: invalid }).success).toBe(false);
  }
});
