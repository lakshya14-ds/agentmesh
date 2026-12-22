import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { isMergeRehearsalComplete, mergeRehearsalSchema } from "../src/index.js";

const sample = mergeRehearsalSchema.parse(JSON.parse(readFileSync(
  new URL("../fixtures/merge-rehearsal/v1/receipt.valid.json", import.meta.url), "utf8",
)));

test("accepts the real synthetic receipt with a failed combined check", () => {
  expect(sample.trial.outcome).toBe("clean");
  expect(sample.trial.synthetic?.parents).toEqual([sample.inputs.left, sample.inputs.right]);
  expect(sample.combined).toMatchObject({
    process: { status: "failed", exitCode: 1 }, reasonCode: "CHECK_NONZERO_EXIT",
  });
  expect(isMergeRehearsalComplete(sample)).toBe(true);
});

test("rejects inconsistent pins, conclusions, and private fields", () => {
  const changed = structuredClone(sample);
  changed.trial.synthetic!.parents.reverse();
  expect(mergeRehearsalSchema.safeParse(changed).success).toBe(false);

  const stale = structuredClone(sample);
  stale.combined.endHead = stale.inputs.left;
  expect(mergeRehearsalSchema.safeParse(stale).success).toBe(false);

  expect(mergeRehearsalSchema.safeParse({
    ...sample,
    combined: { ...sample.combined, reasonCode: "CHECK_PASSED" },
  }).success).toBe(false);
  expect(mergeRehearsalSchema.safeParse({
    ...sample,
    check: { ...sample.check, rawCommand: "private" },
  }).success).toBe(false);
});

test("keeps partial observations when cleanup fails or a check changes its checkout", () => {
  const cleanupFailed = structuredClone(sample);
  cleanupFailed.trial.scratch.cleanup = "failed";
  expect(isMergeRehearsalComplete(mergeRehearsalSchema.parse(cleanupFailed))).toBe(false);

  const mutated = structuredClone(sample);
  mutated.combined.endHead = sample.inputs.left;
  mutated.combined.reasonCode = "CHECKOUT_CHANGED";
  const receipt = mergeRehearsalSchema.parse(mutated);
  expect(receipt.combined.process).toEqual(sample.combined.process);
  expect(isMergeRehearsalComplete(receipt)).toBe(false);
});
