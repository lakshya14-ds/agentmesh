import { execFile } from "node:child_process";
import { appendFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Command } from "commander";
import { expect, onTestFinished, test } from "vitest";
import {
  REVIEW_DELTA_VERSION,
  reviewDeltaReportSchema,
  type ReviewDeltaReport,
  type ReviewMarker,
} from "@agentmesh/contracts";
import { captureCheckpoint } from "../src/capture.js";
import { contributionHandlers } from "../src/contribution.js";
import { GitRepository } from "../src/git.js";
import { registerReviewDeltaCommands } from "../src/review-delta-commands.js";
import { classifyReviewDelta, reviewDeltaHandlers } from "../src/review-delta.js";
import { LocalStore } from "../src/store.js";

const runFile = promisify(execFile);
const NOTES_PATH = "docs/limit notes.md";
const CODE_PATH = "src/limit.mjs";
const TEST_PATH = "src/limit.test.mjs";
const EXTRA_PATH = "docs/extra review note.md";
const ARCHIVED_PATH = "docs/limit notes archived.md";

type FixtureRepo = {
  temp: string;
  root: string;
  repo: GitRepository;
  store: LocalStore;
  commitR0: string;
  commitA: string;
  commitB: string;
  commitRevert: string;
  commitRename: string;
  commitDiverged: string;
  git: (args: string[], cwd?: string, timestamp?: string) => Promise<string>;
};

async function createReviewDeltaFixture(): Promise<FixtureRepo> {
  const temp = await mkdtemp(join(tmpdir(), "agentmesh am26 "));
  onTestFinished(() => rm(temp, { recursive: true, force: true, maxRetries: 3 }));
  const root = join(temp, "review delta repo");
  await mkdir(root);
  const noGlobalConfig = process.platform === "win32" ? join(root, ".git", "no-global-config") : devNull;
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));

  async function git(args: string[], cwd = root, timestamp?: string): Promise<string> {
    const { stdout } = await runFile(
      "git",
      [
        "-c", "core.autocrlf=false",
        "-c", "core.filemode=false",
        "-c", "user.name=AgentMesh Fixture",
        "-c", "user.email=fixture@agentmesh.invalid",
        ...args,
      ],
      {
        cwd,
        env: {
          ...cleanEnv,
          GIT_CONFIG_GLOBAL: noGlobalConfig,
          GIT_CONFIG_NOSYSTEM: "1",
          ...(timestamp ? { GIT_AUTHOR_DATE: timestamp, GIT_COMMITTER_DATE: timestamp } : {}),
        },
        windowsHide: true,
        timeout: 15_000,
      },
    );
    return stdout.trim();
  }

  await git(["init", "--template=", "--object-format=sha1", "--initial-branch=main"]);
  await mkdir(join(root, ".git", "info"), { recursive: true });
  await appendFile(join(root, ".git", "info", "exclude"), "\n.agentmesh/\n");
  await mkdir(join(root, "docs"), { recursive: true });
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, ".gitattributes"), "* text eol=lf\n");
  await writeFile(join(root, NOTES_PATH), "# Limit notes\n\nKeep the limit at five.\n");
  await git(["add", "--", ".gitattributes", NOTES_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "R0: seed shared reviewed note"], root, "2026-12-21T04:00:00Z");
  const commitR0 = await git(["rev-parse", "HEAD"]);

  await writeFile(join(root, CODE_PATH), "export const limit = (value) => Math.min(value, 5);\n");
  await writeFile(
    join(root, TEST_PATH),
    [
      'import assert from "node:assert/strict";',
      'import { test } from "node:test";',
      'import { limit } from "./limit.mjs";',
      'test("keeps values below the limit", () => assert.equal(limit(3), 3));',
      "",
    ].join("\n"),
  );
  await git(["add", "--", CODE_PATH, TEST_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "A: add limit implementation and unit check"], root, "2026-12-21T04:01:00Z");
  const commitA = await git(["rev-parse", "HEAD"]);
  await git(["branch", "fixture-a", commitA]);

  await writeFile(join(root, CODE_PATH), "export const limit = (value) => Math.min(value, 10);\n");
  await writeFile(join(root, EXTRA_PATH), "# Extra review note\n\nAdded outside review scope.\n");
  await git(["add", "--", CODE_PATH, EXTRA_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "B: change limit and add out-of-scope file"], root, "2026-12-21T04:02:00Z");
  const commitB = await git(["rev-parse", "HEAD"]);

  await git(["restore", "--source", commitA, "--staged", "--worktree", "--", CODE_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Revert: restore exact A bytes for limit.mjs"], root, "2026-12-21T04:03:00Z");
  const commitRevert = await git(["rev-parse", "HEAD"]);

  await git(["mv", "--", NOTES_PATH, ARCHIVED_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Rename: move reviewed note to archive path"], root, "2026-12-21T04:04:00Z");
  const commitRename = await git(["rev-parse", "HEAD"]);

  await git(["switch", "--create", "diverged", commitR0]);
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, CODE_PATH), "export const limit = (value) => Math.min(value, 7);\n");
  await writeFile(join(root, "diverged.txt"), "divergent branch\n");
  await git(["add", "--", CODE_PATH, "diverged.txt"]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "D: diverge from R0 with matching note bytes"], root, "2026-12-21T04:05:00Z");
  const commitDiverged = await git(["rev-parse", "HEAD"]);

  await git(["switch", "--detach", commitA]);

  const repo = await GitRepository.open(root);
  const store = new LocalStore(root);
  await store.init();
  await writeFile(
    join(root, ".agentmesh", "checks.json"),
    JSON.stringify({ schemaVersion: 1, checks: { unit: { command: "node", args: ["--test", TEST_PATH], timeoutMs: 30_000 } } }),
  );
  return { temp, root, repo, store, commitR0, commitA, commitB, commitRevert, commitRename, commitDiverged, git };
}

async function captureState(root: string, git: FixtureRepo["git"]) {
  const head = await git(["rev-parse", "HEAD"], root);
  const status = await git(["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=all"], root);
  const index = await readFile(join(root, ".git", "index"));
  const evidence = (await readdir(join(root, ".agentmesh", "evidence"))).sort();
  return { head, status, index, evidence };
}

async function seedTaskAtA(fixture: FixtureRepo, taskId = "AM26-review-delta") {
  const { repo, store, commitA } = fixture;
  await contributionHandlers.begin({ repo, store }, {
    task: taskId, title: "Review delta fixture", goal: "Track reviewed paths across commits",
  });
  const receipt = await contributionHandlers.runCheck({ repo, store }, {
    task: taskId, tool: "fixture-runner", role: "check-run", name: "unit",
  });
  expect(receipt.outcome).toEqual({ status: "passed", exitCode: 0 });
  const checkpoint = await captureCheckpoint(repo, store, {
    schemaVersion: 1,
    task: { title: "Review delta fixture", goal: "Track reviewed paths across commits" },
    authoringAgent: "fixture-agent",
    claims: [
      { id: "claim-note", kind: "file-unchanged", text: "Note kept at A", evidenceIds: [], paths: [NOTES_PATH] },
      { id: "claim-unit-pass", kind: "test-passed", text: "Unit check passed at A", evidenceIds: [receipt.receiptId], namedCheck: "unit" },
    ],
    constraints: [], failedAttempts: [], nextActions: [],
  });
  const markerId = await reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Human reviewer", paths: [CODE_PATH, NOTES_PATH], checkpoint: checkpoint.id,
  });
  return { taskId, receipt, checkpoint, markerId };
}

test("validates the representative review-delta report fixture", async () => {
  const raw = await readFile(new URL("../../contracts/fixtures/review-delta/v1/report.valid.json", import.meta.url), "utf8");
  const parsed = reviewDeltaReportSchema.parse(JSON.parse(raw));
  expect(parsed.ancestry).toBe("descendant");
  expect(parsed.paths).toEqual([
    { path: NOTES_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
    { path: CODE_PATH, status: "changed", reasonCode: "PATH_CHANGED" },
  ]);
  expect(parsed.newPathsOutsideScope).toEqual([EXTRA_PATH]);
  expect(parsed.checkpointVerification).toMatchObject({
    status: "evaluated",
    testResults: [{ claimId: "claim-unit-pass", status: "needs-fresh-check", reasonCode: "TEST_COMMIT_CHANGED" }],
  });
});

test("classifies every decision-table state purely without Git I/O", () => {
  const blobA = "1".repeat(40);
  const blobB = "2".repeat(40);
  const headA = "a".repeat(40);
  const headB = "b".repeat(40);
  const baseMarker: ReviewMarker = {
    kind: "review-marker",
    schemaVersion: REVIEW_DELTA_VERSION,
    id: "marker-pure",
    taskId: "task-pure",
    sessionId: "aaaaaaaa-0000-4000-8000-000000000001",
    reviewer: "Human reviewer",
    reviewedHead: headA,
    recordedAt: "2026-12-21T04:00:00.000Z",
    paths: [{ path: NOTES_PATH, blob: blobA, mode: "100644" }],
  };
  const at = "2026-12-21T04:01:00.000Z";
  const checkoutB = { head: headB, worktreeState: "clean" as const };

  // Clean matching content & mode -> unchanged; filters reviewed path from newPaths and sorts deterministically.
  expect(classifyReviewDelta(baseMarker, {
    targetCheckout: checkoutB,
    ancestry: "descendant",
    snapshot: { changes: [], dirtyPaths: [], files: [{ path: NOTES_PATH, kind: "file", blob: blobA, mode: "100644", pathDirty: false }] },
    newPaths: ["z/file.md", NOTES_PATH, "a/file.md", "a/file.md"],
  }, undefined, at)).toMatchObject({
    paths: [{ path: NOTES_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" }],
    newPathsOutsideScope: ["a/file.md", "z/file.md"],
  });

  // Executable-bit mode change -> PATH_CHANGED.
  expect(classifyReviewDelta(baseMarker, {
    targetCheckout: checkoutB,
    ancestry: "descendant",
    snapshot: { changes: [], dirtyPaths: [], files: [{ path: NOTES_PATH, kind: "file", blob: blobA, mode: "100755", pathDirty: false }] },
    newPaths: [],
  }, undefined, at).paths).toEqual([{ path: NOTES_PATH, status: "changed", reasonCode: "PATH_CHANGED" }]);

  // Dirty path even with matching HEAD blob -> PATH_DIRTY (never unchanged).
  expect(classifyReviewDelta(baseMarker, {
    targetCheckout: { head: headB, worktreeState: "dirty" },
    ancestry: "descendant",
    snapshot: {
      changes: [{ indexStatus: "M", worktreeStatus: "M", path: NOTES_PATH }],
      dirtyPaths: [NOTES_PATH],
      files: [{ path: NOTES_PATH, kind: "file", blob: blobA, mode: "100644", pathDirty: true }],
    },
    newPaths: null,
  }, undefined, at)).toMatchObject({
    paths: [{ path: NOTES_PATH, status: "changed", reasonCode: "PATH_DIRTY" }],
    newPathsOutsideScope: null,
  });

  // Unstaged delete, staged rename away, and replacement after rename away.
  expect(classifyReviewDelta(baseMarker, {
    targetCheckout: { head: headB, worktreeState: "dirty" },
    ancestry: "descendant",
    snapshot: {
      changes: [{ indexStatus: "M", worktreeStatus: "D", path: NOTES_PATH }],
      dirtyPaths: [NOTES_PATH],
      files: [{ path: NOTES_PATH, kind: "file", blob: blobA, mode: "100644", pathDirty: true }],
    },
    newPaths: [],
  }, undefined, at).paths).toEqual([{ path: NOTES_PATH, status: "removed", reasonCode: "PATH_REMOVED" }]);

  expect(classifyReviewDelta(baseMarker, {
    targetCheckout: { head: headB, worktreeState: "dirty" },
    ancestry: "descendant",
    snapshot: {
      changes: [
        { indexStatus: "R", worktreeStatus: " ", path: ARCHIVED_PATH, originalPath: NOTES_PATH },
        { indexStatus: "A", worktreeStatus: " ", path: NOTES_PATH },
      ],
      dirtyPaths: [ARCHIVED_PATH, NOTES_PATH],
      files: [{ path: NOTES_PATH, kind: "file", blob: blobB, mode: "100644", pathDirty: true }],
    },
    newPaths: [],
  }, undefined, at).paths).toEqual([{ path: NOTES_PATH, status: "changed", reasonCode: "PATH_DIRTY" }]);

  // Unsupported / ambiguous / conflicting entries -> PATH_UNSUPPORTED.
  for (const snapshot of [
    { changes: [], dirtyPaths: [], files: [{ path: NOTES_PATH, kind: "unsupported" as const, mode: "120000", pathDirty: false }] },
    { changes: [{ indexStatus: " ", worktreeStatus: " ", path: "docs" }], dirtyPaths: ["docs"], files: [{ path: NOTES_PATH, kind: "file" as const, blob: blobA, mode: "100644" as const, pathDirty: true }] },
    { changes: [{ indexStatus: " ", worktreeStatus: "T", path: NOTES_PATH }], dirtyPaths: [NOTES_PATH], files: [{ path: NOTES_PATH, kind: "file" as const, blob: blobA, mode: "100644" as const, pathDirty: true }] },
    { changes: [{ indexStatus: "U", worktreeStatus: "U", path: NOTES_PATH }], dirtyPaths: [NOTES_PATH], files: [{ path: NOTES_PATH, kind: "file" as const, blob: blobA, mode: "100644" as const, pathDirty: true }] },
    { changes: [{ indexStatus: "D", worktreeStatus: " ", path: NOTES_PATH }, { indexStatus: "?", worktreeStatus: "?", path: NOTES_PATH }], dirtyPaths: [NOTES_PATH], files: [{ path: NOTES_PATH, kind: "file" as const, blob: blobA, mode: "100644" as const, pathDirty: true }] },
    { changes: [{ indexStatus: "?", worktreeStatus: "?", path: NOTES_PATH }], dirtyPaths: [NOTES_PATH], files: [{ path: NOTES_PATH, kind: "missing" as const, pathDirty: true }] },
  ]) {
    expect(classifyReviewDelta(baseMarker, { targetCheckout: { head: headB, worktreeState: "dirty" }, ancestry: "descendant", snapshot, newPaths: [] }, undefined, at).paths)
      .toEqual([{ path: NOTES_PATH, status: "unverified", reasonCode: "PATH_UNSUPPORTED" }]);
  }

  // Missing snapshot file entry -> INSPECTION_FAILED.
  expect(classifyReviewDelta(baseMarker, {
    targetCheckout: checkoutB, ancestry: "descendant",
    snapshot: { changes: [], dirtyPaths: [], files: [] }, newPaths: [],
  }, undefined, at).paths).toEqual([{ path: NOTES_PATH, status: "unverified", reasonCode: "INSPECTION_FAILED" }]);

  // Inspection failure downgrades an evaluated checkpointVerification while preserving unavailable reasons.
  const linkedMarker: ReviewMarker = { ...baseMarker, checkpointId: "cp-1" };
  expect(classifyReviewDelta(linkedMarker, {
    targetCheckout: checkoutB, ancestry: "inspection-failed", snapshot: null, newPaths: [EXTRA_PATH],
  }, { status: "evaluated", testResults: [] }, at)).toMatchObject({
    ancestry: "inspection-failed",
    targetCheckout: { head: null, worktreeState: "unknown" },
    paths: [{ path: NOTES_PATH, status: "unverified", reasonCode: "INSPECTION_FAILED" }],
    newPathsOutsideScope: null,
    checkpointVerification: { status: "unavailable", reasonCode: "INSPECTION_FAILED" },
  });
  expect(classifyReviewDelta(linkedMarker, {
    targetCheckout: checkoutB, ancestry: "inspection-failed", snapshot: null, newPaths: null,
  }, { status: "unavailable", reasonCode: "CHECKPOINT_MISSING" }, at).checkpointVerification)
    .toEqual({ status: "unavailable", reasonCode: "CHECKPOINT_MISSING" });
});

test("marks and compares at A, B, revert, and rename while preserving checkout and evidence", { timeout: 60_000 }, async () => {
  const fixture = await createReviewDeltaFixture();
  const { root, repo, store, git, commitB, commitRevert, commitRename } = fixture;
  const { receipt, checkpoint, markerId } = await seedTaskAtA(fixture);

  // Confirm paths were sorted deterministically in the persisted marker.
  const storedMarker = await store.readReviewMarker(markerId);
  expect(storedMarker.paths.map(({ path }) => path)).toEqual([NOTES_PATH, CODE_PATH]);
  expect(storedMarker.checkpointId).toBe(checkpoint.id);

  // At A: two unchanged files and TEST_PASS_MATCHED.
  const stateA = await captureState(root, git);
  const reportA = await reviewDeltaHandlers.compare({ repo, store }, markerId);
  expect(reportA.ancestry).toBe("same");
  expect(reportA.paths).toEqual([
    { path: NOTES_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
    { path: CODE_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
  ]);
  expect(reportA.newPathsOutsideScope).toEqual([]);
  expect(reportA.checkpointVerification).toMatchObject({
    status: "evaluated",
    testResults: [{ claimId: "claim-unit-pass", status: "applicable", reasonCode: "TEST_PASS_MATCHED", supportingEvidenceIds: [receipt.receiptId] }],
  });
  expect(await captureState(root, git)).toEqual(stateA);

  // At B: one changed, one unchanged, one new path outside scope, separate TEST_COMMIT_CHANGED.
  await git(["switch", "--detach", commitB]);
  const stateB = await captureState(root, git);
  const reportB = await reviewDeltaHandlers.compare({ repo, store }, markerId);
  expect(reportB.ancestry).toBe("descendant");
  expect(reportB.paths).toEqual([
    { path: NOTES_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
    { path: CODE_PATH, status: "changed", reasonCode: "PATH_CHANGED" },
  ]);
  expect(reportB.newPathsOutsideScope).toEqual([EXTRA_PATH]);
  expect(reportB.checkpointVerification).toMatchObject({
    status: "evaluated",
    testResults: [{ claimId: "claim-unit-pass", status: "needs-fresh-check", reasonCode: "TEST_COMMIT_CHANGED", supportingEvidenceIds: [receipt.receiptId] }],
  });
  expect(await captureState(root, git)).toEqual(stateB);
  const serialized = JSON.stringify(reportB);
  expect(serialized).not.toContain(root);
  expect(serialized).not.toContain("localLogRef");
  expect(serialized).not.toContain('"command"');

  // Exact endpoint revert restores unchanged classification for limit.mjs.
  await git(["switch", "--detach", commitRevert]);
  const reportRevert = await reviewDeltaHandlers.compare({ repo, store }, markerId);
  expect(reportRevert.ancestry).toBe("descendant");
  expect(reportRevert.paths).toEqual([
    { path: NOTES_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
    { path: CODE_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
  ]);
  expect(reportRevert.newPathsOutsideScope).toEqual([EXTRA_PATH]);

  // Committed rename marks original reviewed path removed and lists destination as new outside scope.
  await git(["switch", "--detach", commitRename]);
  const reportRename = await reviewDeltaHandlers.compare({ repo, store }, markerId);
  expect(reportRename.ancestry).toBe("descendant");
  expect(reportRename.paths).toEqual([
    { path: NOTES_PATH, status: "removed", reasonCode: "PATH_REMOVED" },
    { path: CODE_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
  ]);
  expect(reportRename.newPathsOutsideScope).toEqual([EXTRA_PATH, ARCHIVED_PATH].sort());
});

test("leaves review unverified for divergent, older, missing-source, and shallow-history targets", { timeout: 60_000 }, async () => {
  const fixture = await createReviewDeltaFixture();
  const { temp, root, repo, store, git, commitA, commitB, commitDiverged } = fixture;
  const { taskId, markerId } = await seedTaskAtA(fixture);

  // Diverged commit D has identical bytes for docs/limit notes.md, yet must still be unverified.
  await git(["switch", "--detach", commitDiverged]);
  const divergedReport = await reviewDeltaHandlers.compare({ repo, store }, markerId);
  expect(divergedReport.ancestry).toBe("target-not-descendant");
  expect(divergedReport.newPathsOutsideScope).toBeNull();
  expect(divergedReport.paths).toEqual([
    { path: NOTES_PATH, status: "unverified", reasonCode: "TARGET_NOT_DESCENDANT" },
    { path: CODE_PATH, status: "unverified", reasonCode: "TARGET_NOT_DESCENDANT" },
  ]);
  expect(divergedReport.checkpointVerification).toMatchObject({
    status: "evaluated",
    testResults: [{ claimId: "claim-unit-pass", reasonCode: "TARGET_NOT_DESCENDANT" }],
  });

  // Older target: mark at B, compare at A.
  await git(["switch", "--detach", commitB]);
  const markerB = await reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitB, reviewer: "Human reviewer", paths: [NOTES_PATH, CODE_PATH],
  });
  await git(["switch", "--detach", commitA]);
  const olderReport = await reviewDeltaHandlers.compare({ repo, store }, markerB);
  expect(olderReport.ancestry).toBe("target-not-descendant");
  expect(olderReport.checkpointVerification).toBeUndefined();
  expect(olderReport.paths).toEqual([
    { path: NOTES_PATH, status: "unverified", reasonCode: "TARGET_NOT_DESCENDANT" },
    { path: CODE_PATH, status: "unverified", reasonCode: "TARGET_NOT_DESCENDANT" },
  ]);

  // Shallow clone: missing source commit, then shallow fetch with incomplete history.
  const shallowRoot = join(temp, "shallow clone repo");
  await git(["clone", "--no-local", "--depth=1", "--branch", "main", root, shallowRoot], temp);
  await mkdir(join(shallowRoot, ".git", "info"), { recursive: true });
  await appendFile(join(shallowRoot, ".git", "info", "exclude"), "\n.agentmesh/\n");
  await cp(join(root, ".agentmesh"), join(shallowRoot, ".agentmesh"), { recursive: true });
  const shallowRepo = await GitRepository.open(shallowRoot);
  const shallowStore = new LocalStore(shallowRoot);

  const missingSource = await reviewDeltaHandlers.compare({ repo: shallowRepo, store: shallowStore }, markerId);
  expect(missingSource.ancestry).toBe("source-unavailable");
  expect(missingSource.newPathsOutsideScope).toBeNull();
  expect(missingSource.paths).toEqual([
    { path: NOTES_PATH, status: "unverified", reasonCode: "SOURCE_UNAVAILABLE" },
    { path: CODE_PATH, status: "unverified", reasonCode: "SOURCE_UNAVAILABLE" },
  ]);
  expect(missingSource.checkpointVerification).toMatchObject({
    status: "evaluated",
    testResults: [{ claimId: "claim-unit-pass", reasonCode: "SOURCE_UNAVAILABLE" }],
  });

  await git(["fetch", "--depth=1", "origin", "fixture-a"], shallowRoot);
  const shallowHistory = await reviewDeltaHandlers.compare({ repo: shallowRepo, store: shallowStore }, markerId);
  expect(shallowHistory.ancestry).toBe("history-incomplete");
  expect(shallowHistory.newPathsOutsideScope).toBeNull();
  expect(shallowHistory.paths).toEqual([
    { path: NOTES_PATH, status: "unverified", reasonCode: "HISTORY_INCOMPLETE" },
    { path: CODE_PATH, status: "unverified", reasonCode: "HISTORY_INCOMPLETE" },
  ]);
  expect(shallowHistory.checkpointVerification).toMatchObject({
    status: "evaluated",
    testResults: [{ claimId: "claim-unit-pass", reasonCode: "INSPECTION_FAILED" }],
  });
});

test("rejects dirty marks, flags dirty and unsupported paths on compare, and enforces validation", { timeout: 60_000 }, async () => {
  const fixture = await createReviewDeltaFixture();
  const { root, repo, store, git, commitA } = fixture;
  const { taskId, markerId } = await seedTaskAtA(fixture);

  // Dirty checkout rejects mark.
  await writeFile(join(root, "untracked note.txt"), "dirty\n");
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Human reviewer", paths: [NOTES_PATH],
  })).rejects.toThrow("REVIEW_CHECKOUT_DIRTY");
  await rm(join(root, "untracked note.txt"));

  // Untracked/missing, directory, and invalid path validation on mark.
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Human reviewer", paths: ["docs/does not exist.md"],
  })).rejects.toThrow("REVIEW_PATH_NOT_TRACKED");
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Human reviewer", paths: ["docs"],
  })).rejects.toThrow("REVIEW_PATH_UNSUPPORTED");
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Human reviewer", paths: ["../outside"],
  })).rejects.toThrow();
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Human reviewer", paths: ["docs\\limit notes.md"],
  })).rejects.toThrow();

  // Dirty reviewed path cannot appear unchanged on compare.
  await writeFile(join(root, NOTES_PATH), "# Modified locally\n");
  const dirtyReport = await reviewDeltaHandlers.compare({ repo, store }, markerId);
  expect(dirtyReport.paths).toEqual([
    { path: NOTES_PATH, status: "changed", reasonCode: "PATH_DIRTY" },
    { path: CODE_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
  ]);
  expect(dirtyReport.checkpointVerification).toMatchObject({
    status: "evaluated",
    testResults: [{ claimId: "claim-unit-pass", status: "needs-fresh-check", reasonCode: "CHECKOUT_DIRTY" }],
  });
  await git(["restore", "--", NOTES_PATH]);

  // Symlink committed at a reviewed path (mode 120000 via index, safe on Windows without symlink privileges).
  const symlinkSource = join(fixture.temp, "symlink-target.txt");
  await writeFile(symlinkSource, "other.md");
  const targetBlob = await git(["hash-object", "-w", "--", symlinkSource], root);
  await git(["update-index", "--replace", "--cacheinfo", "120000", targetBlob, NOTES_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Replace reviewed file with symlink entry"]);
  const symlinkReport = await reviewDeltaHandlers.compare({ repo, store }, markerId);
  expect(symlinkReport.paths).toEqual([
    { path: NOTES_PATH, status: "unverified", reasonCode: "PATH_UNSUPPORTED" },
    { path: CODE_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
  ]);
});

test("handles absent/unavailable/mismatched links, repeated marks, and protected --out writes", { timeout: 60_000 }, async () => {
  const fixture = await createReviewDeltaFixture();
  const { temp, root, repo, store, git, commitA, commitB } = fixture;
  const { taskId, markerId } = await seedTaskAtA(fixture);

  // Unknown task, wrong commit, missing checkpoint, and wrong checkpoint commit on mark.
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: "AM26-missing", at: commitA, reviewer: "Human reviewer", paths: [NOTES_PATH],
  })).rejects.toThrow("CONTRIBUTION_UNKNOWN_TASK");
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitB, reviewer: "Human reviewer", paths: [NOTES_PATH],
  })).rejects.toThrow("REVIEW_CHECKOUT_MISMATCH");
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Human reviewer", paths: [NOTES_PATH], checkpoint: "missing-cp",
  })).rejects.toThrow("CHECKPOINT_NOT_FOUND");

  await git(["switch", "--detach", commitB]);
  const checkpointB = await captureCheckpoint(repo, store, {
    schemaVersion: 1, task: { title: "B", goal: "Wrong commit" }, authoringAgent: "fixture",
    claims: [], constraints: [], failedAttempts: [], nextActions: [],
  });
  await git(["switch", "--detach", commitA]);
  await expect(reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Human reviewer", paths: [NOTES_PATH], checkpoint: checkpointB.id,
  })).rejects.toThrow("REVIEW_CHECKPOINT_COMMIT_MISMATCH");

  // Repeat marks create distinct immutable markers without altering earlier records or AM-25 files.
  const sessionPath = join(root, ".agentmesh", "contribution-sessions", `${taskId}.json`);
  const sessionBefore = await readFile(sessionPath);
  const firstMarkerBytes = await readFile(join(root, ".agentmesh", "review-markers", `${markerId}.json`));
  const secondId = await reviewDeltaHandlers.mark({ repo, store }, {
    task: taskId, at: commitA, reviewer: "Second reviewer", paths: [NOTES_PATH],
  });
  expect(secondId).not.toBe(markerId);
  expect(await readFile(join(root, ".agentmesh", "review-markers", `${markerId}.json`))).toEqual(firstMarkerBytes);
  expect(await readFile(sessionPath)).toEqual(sessionBefore);

  // Absent checkpoint omits checkpointVerification.
  const unlinkedReport = await reviewDeltaHandlers.compare({ repo, store }, secondId);
  expect(unlinkedReport.checkpointVerification).toBeUndefined();
  expect(Object.hasOwn(unlinkedReport, "checkpointVerification")).toBe(false);

  // Missing, invalid, and wrong-commit linked checkpoints preserve path delta and report unavailable.
  const baseMarker = await store.readReviewMarker(markerId);
  const markersDir = join(root, ".agentmesh", "review-markers");
  await writeFile(join(markersDir, "marker-missing-cp.json"), JSON.stringify({ ...baseMarker, id: "marker-missing-cp", checkpointId: "no-such-cp" }));
  const missingCpReport = await reviewDeltaHandlers.compare({ repo, store }, "marker-missing-cp");
  expect(missingCpReport.paths).toEqual([
    { path: NOTES_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
    { path: CODE_PATH, status: "unchanged", reasonCode: "FILE_UNCHANGED" },
  ]);
  expect(missingCpReport.checkpointVerification).toEqual({ status: "unavailable", reasonCode: "CHECKPOINT_MISSING" });

  await writeFile(join(root, ".agentmesh", "checkpoints", "bad-cp.json"), "{not json");
  await writeFile(join(markersDir, "marker-bad-cp.json"), JSON.stringify({ ...baseMarker, id: "marker-bad-cp", checkpointId: "bad-cp" }));
  expect((await reviewDeltaHandlers.compare({ repo, store }, "marker-bad-cp")).checkpointVerification)
    .toEqual({ status: "unavailable", reasonCode: "CHECKPOINT_INVALID" });

  await writeFile(join(markersDir, "marker-wrong-cp.json"), JSON.stringify({ ...baseMarker, id: "marker-wrong-cp", checkpointId: checkpointB.id }));
  expect((await reviewDeltaHandlers.compare({ repo, store }, "marker-wrong-cp")).checkpointVerification)
    .toEqual({ status: "unavailable", reasonCode: "CHECKPOINT_COMMIT_MISMATCH" });

  // Malformed marker, unknown marker, malformed session ID, and task-session mismatch.
  await writeFile(join(markersDir, "marker-malformed.json"), JSON.stringify({ ...baseMarker, id: "marker-malformed", sessionId: "not-a-uuid" }));
  await expect(reviewDeltaHandlers.compare({ repo, store }, "marker-malformed")).rejects.toThrow();
  await expect(reviewDeltaHandlers.compare({ repo, store }, "marker-does-not-exist")).rejects.toThrow("REVIEW_MARKER_NOT_FOUND");
  await expect(reviewDeltaHandlers.compare({ repo, store }, "../escape")).rejects.toThrow();

  await writeFile(join(markersDir, "marker-wrong-session.json"), JSON.stringify({
    ...baseMarker, id: "marker-wrong-session", sessionId: "ffffffff-0000-4000-8000-000000000099",
  }));
  await expect(reviewDeltaHandlers.compare({ repo, store }, "marker-wrong-session")).rejects.toThrow("REVIEW_SESSION_MISMATCH");

  // Mid-compare checkout change yields inspection-failed and unavailable checkpointVerification.
  const firstSnapshot = await repo.snapshot([NOTES_PATH, CODE_PATH]);
  const shiftedSnapshot = {
    ...firstSnapshot,
    checkout: { ...firstSnapshot.checkout, worktreeState: "dirty" as const },
  };
  let calls = 0;
  const unstableRepo = Object.create(repo) as GitRepository;
  unstableRepo.snapshot = async () => (++calls === 1 ? firstSnapshot : shiftedSnapshot);
  const unstableReport = await reviewDeltaHandlers.compare({ repo: unstableRepo, store }, markerId);
  expect(unstableReport.ancestry).toBe("inspection-failed");
  expect(unstableReport.targetCheckout).toEqual({ head: null, worktreeState: "unknown" });
  expect(unstableReport.newPathsOutsideScope).toBeNull();
  expect(unstableReport.checkpointVerification).toEqual({ status: "unavailable", reasonCode: "INSPECTION_FAILED" });

  // Malformed local session file is rejected.
  const savedSession = await readFile(sessionPath);
  await writeFile(sessionPath, JSON.stringify({ taskId, sessionId: "bad-session" }));
  await expect(reviewDeltaHandlers.compare({ repo, store }, markerId)).rejects.toThrow("CONTRIBUTION_SESSION_INVALID");
  await writeFile(sessionPath, savedSession);

  // Existing --out destination is protected without overwriting.
  const out = join(temp, "exports dir", "compare #1.json");
  await mkdir(join(temp, "exports dir"), { recursive: true });
  const openWorkspace = async () => ({ repo, store });
  const makeProgram = () => {
    const command = new Command().exitOverride();
    registerReviewDeltaCommands(command, openWorkspace, reviewDeltaHandlers);
    return command;
  };
  await makeProgram().parseAsync(["review-delta", "compare", markerId, "--out", out], { from: "user" });
  const written = await readFile(out, "utf8");
  const parsed: ReviewDeltaReport = reviewDeltaReportSchema.parse(JSON.parse(written));
  expect(parsed.marker.id).toBe(markerId);
  await expect(makeProgram().parseAsync(["review-delta", "compare", markerId, "--out", out], { from: "user" }))
    .rejects.toMatchObject({ code: "EEXIST" });
  expect(await readFile(out, "utf8")).toBe(written);
});
