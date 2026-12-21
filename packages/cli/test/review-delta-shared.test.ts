import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { expect, onTestFinished, test, vi } from "vitest";
import { REVIEW_DELTA_VERSION, type ReviewDeltaReport, type ReviewMarker } from "@agentmesh/contracts";
import { createLimitFixture } from "../../../fixtures/limit-demo.js";
import { captureCheckpoint } from "../src/capture.js";
import { contributionHandlers, readContributionSession } from "../src/contribution.js";
import { GitRepository } from "../src/git.js";
import { registerReviewDeltaCommands } from "../src/review-delta-commands.js";
import { LocalStore } from "../src/store.js";

async function setup() {
  const temp = await mkdtemp(join(tmpdir(), "agentmesh review delta "));
  onTestFinished(() => rm(temp, { recursive: true, force: true, maxRetries: 3 }));
  const { root, commitA, commitB } = await createLimitFixture(join(temp, "repo with spaces"));
  const repo = await GitRepository.open(root);
  const store = new LocalStore(root);
  const file = await repo.inspectFileAt(commitB, "docs/limits.md");
  if (file.kind !== "file") throw new Error("Expected a regular fixture file");
  const { path, blob, mode } = file;
  const marker: ReviewMarker = {
    kind: "review-marker", schemaVersion: REVIEW_DELTA_VERSION, id: "marker-1", taskId: "review-task",
    sessionId: "9f3d5c8f-c9a7-430d-8f77-0e5fa4bc9b00", reviewer: "Fixture reviewer",
    reviewedHead: commitB, recordedAt: "2026-12-21T04:02:00Z", paths: [{ path, blob, mode }],
  };
  return { workspace: { repo, store }, root, temp, commitA, marker };
}

test("requires initialized metadata and publishes an immutable marker and checkpoint link", async () => {
  const { workspace: { repo, store }, root, commitA, marker } = await setup();
  const state = join(root, ".agentmesh");
  const markers = join(state, "review-markers");

  expect(await repo.permitsLocalState()).toBe(true);
  await mkdir(state);
  await expect(store.saveReviewMarker(marker)).rejects.toThrow("agentmesh init");
  await writeFile(join(state, "metadata.json"), '{ "schemaVersion": 2 }');
  await expect(store.saveReviewMarker(marker)).rejects.toThrow();
  expect(await readdir(state)).toEqual(["metadata.json"]);
  await rm(join(state, "metadata.json"));
  await store.init();

  const checkpoint = await captureCheckpoint(repo, store, {
    schemaVersion: 1, task: { title: "Fixture", goal: "Test the checkpoint link" },
    authoringAgent: "Fixture", claims: [], constraints: [], failedAttempts: [], nextActions: [],
  });
  const linked = { ...marker, checkpointId: checkpoint.id };
  await expect(store.saveReviewMarker({ ...linked, reviewedHead: commitA })).rejects.toThrow("REVIEW_CHECKPOINT_COMMIT_MISMATCH");
  await expect(readdir(markers)).rejects.toMatchObject({ code: "ENOENT" });
  await store.saveReviewMarker(linked);
  await expect(store.saveReviewMarker(marker)).rejects.toMatchObject({ code: "EEXIST" });
  expect(await store.readReviewMarker(marker.id)).toEqual(linked);
  expect(await readdir(markers)).toEqual([`${marker.id}.json`]);
  await expect(store.readReviewMarker("../outside")).rejects.toThrow();
  await writeFile(join(markers, "other-id.json"), JSON.stringify(linked));
  await expect(store.readReviewMarker("other-id")).rejects.toThrow("does not match its filename");
});

test("reads the AM-25 session binding without creating or changing local state", async () => {
  const { workspace, root, marker } = await setup();
  const state = join(root, ".agentmesh");
  await expect(readContributionSession(workspace.repo, marker.taskId)).rejects.toThrow("CONTRIBUTION_UNKNOWN_TASK");
  await expect(readdir(state)).rejects.toMatchObject({ code: "ENOENT" });
  const sessionId = await contributionHandlers.begin(workspace, {
    task: marker.taskId, title: "Fixture", goal: "Preserve the existing session",
  });
  const sessionPath = join(state, "contribution-sessions", `${marker.taskId}.json`);
  const before = await readFile(sessionPath);
  expect(await readContributionSession(workspace.repo, marker.taskId)).toEqual({ taskId: marker.taskId, sessionId });
  expect(await readFile(sessionPath)).toEqual(before);
});

test("registers the operator commands against typed handlers and exports compare read-only", async () => {
  const { workspace, marker, temp } = await setup();
  const out = join(temp, "report #1.json");
  const report: ReviewDeltaReport = {
    kind: "review-delta-report", schemaVersion: REVIEW_DELTA_VERSION, marker, generatedAt: marker.recordedAt,
    targetCheckout: { head: marker.reviewedHead, worktreeState: "clean" }, ancestry: "same",
    paths: [{ path: "docs/limits.md", status: "unchanged", reasonCode: "FILE_UNCHANGED" }], newPathsOutsideScope: [],
  };
  const mark = vi.fn(async () => marker.id);
  const compare = vi.fn(async () => report);
  const openWorkspace = vi.fn(async () => workspace);
  const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  onTestFinished(() => stdout.mockRestore());

  const program = () => {
    const command = new Command().exitOverride();
    registerReviewDeltaCommands(command, openWorkspace, { mark, compare });
    return command;
  };
  const args = ["review-delta", "mark", "--task", marker.taskId, "--at", marker.reviewedHead, "--reviewer", marker.reviewer, "--paths"];
  await expect(program().parseAsync([...args, "docs/limits.md", "docs/limits.md"], { from: "user" })).rejects.toThrow();
  expect(openWorkspace).not.toHaveBeenCalled();
  await program().parseAsync([...args, "docs/limits.md", "src/limit.mjs", "--checkpoint", "cp-1"], { from: "user" });
  expect(openWorkspace).toHaveBeenLastCalledWith(true);
  expect(mark).toHaveBeenCalledWith(workspace, {
    task: marker.taskId, at: marker.reviewedHead, reviewer: marker.reviewer, paths: ["docs/limits.md", "src/limit.mjs"], checkpoint: "cp-1",
  });
  expect(stdout).toHaveBeenCalledWith(`${marker.id}\n`);
  const compareArgs = ["review-delta", "compare", marker.id, "--out", out];
  await program().parseAsync(compareArgs, { from: "user" });
  expect(openWorkspace).toHaveBeenLastCalledWith();
  expect(compare).toHaveBeenCalledWith(workspace, marker.id);
  expect(JSON.parse(await readFile(out, "utf8"))).toEqual(report);
  await expect(program().parseAsync(compareArgs, { from: "user" })).rejects.toMatchObject({ code: "EEXIST" });
});
