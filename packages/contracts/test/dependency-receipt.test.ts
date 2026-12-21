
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
