import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, test } from "vitest";
import { createLimitFixture } from "../../../fixtures/limit-demo.js";
import { GitInspectionError, GitRepository } from "../src/git.js";

const runFile = promisify(execFile);
let workDir: string | undefined;

async function setup() {
  workDir = await mkdtemp(join(tmpdir(), "agentmesh git tests "));
  const fixture = await createLimitFixture(join(workDir, "repo with spaces"));
  const repo = await GitRepository.open(join(fixture.root, "docs"));
  return { ...fixture, repo, workDir };
}

async function git(root: string, ...args: string[]) {
  const { stdout } = await runFile("git", args, { cwd: root, windowsHide: true });
  return stdout.trim();
}

afterEach(async () => {
  if (workDir) await rm(workDir, { recursive: true, force: true });
  workDir = undefined;
});

test("builds the exact same two clean commits in distinct directories", async () => {
  const a = await setup();
  const b = await createLimitFixture(join(a.workDir, "second fixture"));
  expect(b.root).not.toBe(a.root);
  expect([b.commitA, b.commitB]).toEqual([a.commitA, a.commitB]);
  expect(await a.repo.snapshot()).toEqual({
    checkout: { head: a.commitB, branch: "main", worktreeState: "clean" },
    changes: [], dirtyPaths: [], files: [],
  });
  await runFile(process.execPath, ["--test", "src/limit.test.mjs"], { cwd: a.root, windowsHide: true });
  await expect(createLimitFixture(a.root)).rejects.toMatchObject({ code: "EEXIST" });
});

test("opens nested directories and identifies same, descendant, older, divergent and missing commits", async () => {
  const { root, repo, commitA, commitB } = await setup();
  expect(repo.root).toBe(await realpath(root));
  expect(await repo.compare(commitA, commitB)).toBe("descendant");
  expect(await repo.compare(commitA, commitA)).toBe("same");
  expect(await repo.compare(commitB, commitA)).toBe("target-not-descendant");
  expect(await repo.compare("f".repeat(40), commitB)).toBe("source-unavailable");

  await git(root, "switch", "--detach", commitA);
  await git(root, "-c", "user.name=Fixture test", "-c", "user.email=test@agentmesh.invalid",
    "commit", "--allow-empty", "--no-gpg-sign", "-m", "Diverging test revision");
  const detached = await repo.snapshot();
  expect(detached.checkout.branch).toBeUndefined();
  expect(await repo.compare(commitB, detached.checkout.head)).toBe("target-not-descendant");
});

test("reads unchanged and changed blob data plus missing and unsupported tree entries", async () => {
  const { repo, commitA, commitB } = await setup();
  expect(await repo.inspectFileAt(commitA, "docs/limits.md"))
    .toEqual(await repo.inspectFileAt(commitB, "docs/limits.md"));
  expect(await repo.inspectFileAt(commitA, "src/limit.mjs"))
    .not.toEqual(await repo.inspectFileAt(commitB, "src/limit.mjs"));
  expect(await repo.inspectFileAt(commitB, "docs")).toMatchObject({ kind: "unsupported" });
  expect(await repo.inspectFileAt(commitB, "docs/missing.md")).toEqual({ kind: "missing", path: "docs/missing.md" });
  await expect(repo.inspectFileAt(commitB, "../outside")).rejects.toThrow();
});

test("returns uncertain ancestry when both commits are visible but the intervening history is shallow", async () => {
  const { root, commitA, commitB, workDir: parent } = await setup();
  const shallow = join(parent, "shallow clone");
  await git(root, "branch", "fixture-base", commitA);
  await git(root, "clone", "--no-local", "--depth=1", "--branch", "main", root, shallow);
  const repo = await GitRepository.open(shallow);
  expect(await repo.compare(commitA, commitB)).toBe("source-unavailable");
  await git(shallow, "fetch", "--depth=1", "origin", "fixture-base");
  expect(await repo.compare(commitA, commitB)).toBe("history-incomplete");
});

test("reports staged, unstaged, renamed and untracked paths without writing to the index", async () => {
  const { root, repo } = await setup();
  await writeFile(join(root, "src", "limit.mjs"), "// modified\n");
  await git(root, "mv", "docs/limits.md", "docs/limit decision.md");
  await writeFile(join(root, "new notes ü.txt"), "untracked\n");
  const indexBefore = await readFile(join(root, ".git", "index"));

  const snapshot = await repo.snapshot(["docs/limits.md", "docs/limit decision.md", "src/limit.test.mjs"]);
  expect(snapshot.checkout.worktreeState).toBe("dirty");
  expect(snapshot.dirtyPaths).toEqual(["docs/limit decision.md", "docs/limits.md", "new notes ü.txt", "src/limit.mjs"]);
  expect(snapshot.changes).toEqual(expect.arrayContaining([
    { indexStatus: "R", worktreeStatus: " ", path: "docs/limit decision.md", originalPath: "docs/limits.md" },
    { indexStatus: " ", worktreeStatus: "M", path: "src/limit.mjs" },
    { indexStatus: "?", worktreeStatus: "?", path: "new notes ü.txt" },
  ]));
  expect(snapshot.files).toMatchObject([
    { path: "docs/limits.md", kind: "file", pathDirty: true },
    { path: "docs/limit decision.md", kind: "missing", pathDirty: true },
    { path: "src/limit.test.mjs", kind: "file", pathDirty: false },
  ]);
  expect(await readFile(join(root, ".git", "index"))).toEqual(indexBefore);
});

test("confirms exact committed edit scope and preserves unknown Git observations", { timeout: 20_000 }, async () => {
  const { root, repo, commitA, commitB } = await setup();
  const path = "src/limit.mjs";
  const indexPath = join(root, ".git", "index");
  const index = await readFile(indexPath);
  expect(await repo.inspectContributionRange(commitA, commitB, [path])).toMatchObject({
    reason: "RANGE_CONFIRMED", changedPaths: [path], commitCount: 1, checkout: { head: commitB, worktreeState: "clean" },
  });
  expect(await repo.inspectContributionRange(commitA, commitB, [])).toMatchObject({
    reason: "PATH_SCOPE_MISMATCH", changedPaths: [path],
  });
  expect(await repo.inspectContributionRange("f".repeat(40), commitB, [path])).toMatchObject({ reason: "RANGE_UNAVAILABLE" });
  await expect(repo.inspectContributionRange(commitA, "--all", [path])).rejects.toThrow();
  expect(await readFile(indexPath)).toEqual(index);
  expect(await git(root, "status", "--porcelain")).toBe("");

  await writeFile(join(root, "unrelated.txt"), "dirty");
  expect(await repo.inspectContributionRange(commitA, commitB, [path])).toMatchObject({
    reason: "CHECKOUT_DIRTY", changedPaths: [path], checkout: { worktreeState: "dirty" },
  });
});

test("finds paths added and reverted within a range and detects mixed author metadata", { timeout: 20_000 }, async () => {
  const { root, repo, commitA, commitB } = await setup();
  async function commit(author: string) {
    await git(root, "-c", `user.name=${author}`, "-c", "user.email=test@agentmesh.invalid",
      "commit", "--no-verify", "--no-gpg-sign", "-m", "Scoped edit");
  }
  const transient = "docs/extra file.txt";
  await writeFile(join(root, transient), "out of scope");
  await git(root, "add", "--", transient);
  await commit("Scoped fixture");
  await git(root, "rm", "--", transient);
  await commit("Scoped fixture");
  const head = await git(root, "rev-parse", "HEAD");
  expect(await repo.inspectContributionRange(commitB, head, [])).toMatchObject({
    reason: "PATH_SCOPE_MISMATCH", changedPaths: [transient], commitCount: 2,
  });
  expect(await repo.inspectContributionRange(commitA, head, [transient, "src/limit.mjs"])).toMatchObject({
    reason: "RANGE_MIXED_AUTHORS",
  });
});

test("rejects directories outside a checkout and repositories without a HEAD", async () => {
  workDir = await mkdtemp(join(tmpdir(), "agentmesh no head "));
  await expect(GitRepository.open(workDir)).rejects.toBeInstanceOf(GitInspectionError);
  await git(workDir, "init", "--template=", "--initial-branch=main");
  const repo = await GitRepository.open(workDir);
  await expect(repo.snapshot()).rejects.toBeInstanceOf(GitInspectionError);
});

test("lists only committed endpoint additions and rename destinations without touching the index", async () => {
  const { root, repo, commitA, commitB } = await setup();
  const destination = "docs/limit [review] \u00fc.md";
  const added = "docs/-new file.md";
  await git(root, "mv", "--", "docs/limits.md", destination);
  await git(root, "rm", "--", "src/limit.test.mjs");
  await writeFile(join(root, added), "new\n");
  await git(root, "add", "--", added);
  await git(root, "-c", "user.name=Fixture test", "-c", "user.email=test@agentmesh.invalid",
    "commit", "--no-verify", "--no-gpg-sign", "-m", "Add, rename and delete paths");
  const target = await git(root, "rev-parse", "HEAD");

  await writeFile(join(root, "untracked notes.txt"), "untracked\n");
  await writeFile(join(root, "staged notes.txt"), "staged\n");
  await git(root, "add", "--", "staged notes.txt");
  const indexPath = join(root, ".git", "index");
  const index = await readFile(indexPath);
  const status = await git(root, "--no-optional-locks", "status", "--porcelain");

  expect(await repo.inspectNewPaths(commitA, target)).toEqual([added, destination]);
  expect(await repo.inspectNewPaths(commitB, commitB)).toEqual([]);
  expect(await repo.inspectFileAt(target, destination)).toMatchObject({ kind: "file", path: destination });
  expect(await repo.inspectFileAt(target, "docs/limits.md")).toMatchObject({ kind: "missing" });
  await expect(repo.inspectNewPaths("f".repeat(40), target)).rejects.toBeInstanceOf(GitInspectionError);
  await expect(repo.inspectNewPaths("HEAD", target)).rejects.toThrow();
  expect(await readFile(indexPath)).toEqual(index);
  expect(await git(root, "--no-optional-locks", "status", "--porcelain")).toBe(status);
});

test("observes a reverted blob and distinguishes an executable-bit change", async () => {
  const { root, repo, commitA } = await setup();
  const path = "src/limit.mjs";
  await git(root, "restore", "--source", commitA, "--staged", "--worktree", "--", path);
  const commit = (message: string) => git(root, "-c", "user.name=Fixture test", "-c", "user.email=test@agentmesh.invalid",
    "commit", "--no-verify", "--no-gpg-sign", "-m", message);
  await commit("Restore reviewed content");
  const original = await repo.inspectFileAt(commitA, path);
  const reverted = await repo.snapshot([path]);
  expect(await repo.compare(commitA, reverted.checkout.head)).toBe("descendant");
  expect(reverted.files).toEqual([{ ...original, pathDirty: false }]);
  expect(await repo.inspectNewPaths(commitA, reverted.checkout.head)).toEqual([]);

  await git(root, "config", "core.filemode", "false");
  await git(root, "update-index", "--chmod=+x", "--", path);
  await commit("Change only the executable bit");
  const modeChanged = await repo.snapshot([path]);
  expect(modeChanged.files).toEqual([{ ...original, mode: "100755", pathDirty: false }]);
  expect(await repo.inspectNewPaths(commitA, modeChanged.checkout.head)).toEqual([]);
});
