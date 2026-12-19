import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { AiExtractionError } from "@agentmesh/ai";
import { createLimitFixture } from "../../../fixtures/limit-demo.js";
import { buildEvidenceCatalog, resolveCheckpointRoute, runAiCheckpoint } from "../src/ai-checkpoint.js";
import { captureCheckpoint } from "../src/capture.js";
import { GitRepository } from "../src/git.js";
import { InputError, LocalStore } from "../src/store.js";

let temp: string | undefined;

async function setup() {
  temp = await mkdtemp(join(tmpdir(), "agentmesh ai "));
  const { root } = await createLimitFixture(join(temp, "repo"));
  const repo = await GitRepository.open(root);
  const store = new LocalStore(root);
  await store.init();
  return { root, repo, store };
}

afterEach(async () => {
  if (temp) await rm(temp, { recursive: true, force: true });
  temp = undefined;
});

function offlineDraft(evidenceId: string) {
  return {
    schemaVersion: 1,
    task: { title: "Resume the limit change", goal: "Finish the limit regression coverage." },
    authoringAgent: "Codex",
    claims: [
      {
        id: "claim-unit-pass",
        kind: "test-passed",
        text: "Unit tests passed on the source checkout.",
        evidenceIds: [evidenceId],
        namedCheck: "unit",
      },
      {
        id: "claim-followup",
        kind: "workflow",
        text: "Add a regression test for the upper limit.",
        evidenceIds: [],
        workflowState: "pending",
      },
    ],
    constraints: [],
    failedAttempts: [],
    nextActions: [],
  };
}

test("checkpoint routes accept exactly one complete route", () => {
  expect(resolveCheckpointRoute({ input: "draft.json" })).toEqual({ kind: "input", input: "draft.json" });
  expect(resolveCheckpointRoute({ notes: "notes.md", ai: true })).toEqual({ kind: "ai-notes", notes: "notes.md" });
  for (const options of [
    {},
    { input: "draft.json", notes: "notes.md", ai: true },
    { input: "draft.json", ai: true },
    { input: "draft.json", notes: "notes.md" },
    { ai: true },
    { notes: "notes.md" },
  ]) {
    expect(() => resolveCheckpointRoute(options)).toThrowError(InputError);
  }
});

test("evidence catalog carries only minimal validated metadata in sorted order", async () => {
  const { store } = await setup();
  await store.saveEvidence({
    schemaVersion: 1,
    id: "zz-file",
    kind: "file",
    sourceHead: "a".repeat(40),
    path: "docs/limits.md",
    blob: "b".repeat(40),
    mode: "100644",
    pathDirty: false,
  });
  await store.saveEvidence({
    schemaVersion: 1,
    id: "aa-run",
    kind: "test-run",
    namedCheck: "unit",
    checkConfigFingerprint: "c".repeat(64),
    startCheckout: { head: "a".repeat(40), worktreeState: "clean" },
    endCheckout: { head: "a".repeat(40), worktreeState: "clean" },
    outcome: { status: "passed", exitCode: 0 },
    observedAt: "2026-12-21T04:00:00Z",
    localLogRef: ".agentmesh/logs/aa-run.txt",
  });
  const evidenceDir = join(temp!, "repo", ".agentmesh", "evidence");
  await writeFile(join(evidenceDir, "aa-run.abcdef.tmp"), "partial");
  await writeFile(join(evidenceDir, "bogus.txt"), "{}");
  const { catalog, truncated } = await buildEvidenceCatalog(store);
  expect(truncated).toBe(false);
  expect(catalog).toEqual([
    { id: "aa-run", kind: "test-run", namedCheck: "unit" },
    { id: "zz-file", kind: "file", path: "docs/limits.md" },
  ]);
  expect(await buildEvidenceCatalog(store, 1)).toMatchObject({ truncated: true });
  expect((await buildEvidenceCatalog(store, 1)).catalog).toHaveLength(1);
});

test("provider failure creates no checkpoint and the offline route still succeeds", async () => {
  const { repo, store } = await setup();
  const notesPath = join(temp!, "notes.md");
  await writeFile(notesPath, "Unit check passed. Regression test pending.\n");
  let calls = 0;
  await expect(
    runAiCheckpoint(repo, store, notesPath, {
      provider: async () => {
        calls += 1;
        throw Object.assign(new Error("boom"), { status: 500 });
      },
    }),
  ).rejects.toBeInstanceOf(AiExtractionError);
  expect(calls).toBe(2);
  expect(await readdir(join(temp!, "repo", ".agentmesh", "checkpoints"))).toEqual([]);

  const receiptId = "run-unit-a";
  await store.saveEvidence({
    schemaVersion: 1,
    id: receiptId,
    kind: "test-run",
    namedCheck: "unit",
    checkConfigFingerprint: "c".repeat(64),
    startCheckout: { head: "a".repeat(40), worktreeState: "clean" },
    endCheckout: { head: "a".repeat(40), worktreeState: "clean" },
    outcome: { status: "passed", exitCode: 0 },
    observedAt: "2026-12-21T04:00:00Z",
    localLogRef: ".agentmesh/logs/run-unit-a.txt",
  });
  const checkpoint = await captureCheckpoint(repo, store, offlineDraft(receiptId));
  expect((await readFile(join(temp!, "repo", ".agentmesh", "checkpoints", `${checkpoint.id}.json`), "utf8"))).toContain(
    checkpoint.id,
  );
});

test("mocked extraction captures through the AI route with local evidence", async () => {
  const { repo, store } = await setup();
  const receiptId = "run-unit-a";
  await store.saveEvidence({
    schemaVersion: 1,
    id: receiptId,
    kind: "test-run",
    namedCheck: "unit",
    checkConfigFingerprint: "c".repeat(64),
    startCheckout: { head: "a".repeat(40), worktreeState: "clean" },
    endCheckout: { head: "a".repeat(40), worktreeState: "clean" },
    outcome: { status: "passed", exitCode: 0 },
    observedAt: "2026-12-21T04:00:00Z",
    localLogRef: ".agentmesh/logs/run-unit-a.txt",
  });
  const notesPath = join(temp!, "notes.md");
  await writeFile(
    notesPath,
    `The named unit check passed on the source checkout (local evidence ID ${receiptId}).\nPending: add a regression test.\n`,
  );
  const checkpoint = await runAiCheckpoint(repo, store, notesPath, {
    provider: async () => JSON.stringify(offlineDraft(`${receiptId}-unknown`)),
  });
  // The invented reference is dropped; the pending claim survives without links.
  expect(checkpoint.claims).toMatchObject([
    { id: "claim-unit-pass", evidenceIds: [] },
    { id: "claim-followup", evidenceIds: [] },
  ]);
  expect(checkpoint.sourceCheckout.head).toHaveLength(40);
});
