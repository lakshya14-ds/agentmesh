
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { MAX_DEPENDENCY_MANIFEST_BYTES, type DependencyRowReference } from "@agentmesh/contracts";
import { apiManifest, createDependencyFixture, fixtureTask, webManifest } from "../../../fixtures/dependency-receipt-demo.js";
import { contributionHandlers } from "../src/contribution.js";
import { writeDependencyReceipt } from "../src/dependency-receipt-commands.js";
import { createDependencyReceipt } from "../src/dependency-receipt.js";
import { GitRepository } from "../src/git.js";
import { LocalStore } from "../src/store.js";

async function bindTask(root: string, task = fixtureTask) {
  const repo = await GitRepository.open(root);
  const store = new LocalStore(root);
  await store.init();
  const sessionId = await contributionHandlers.begin({ repo, store }, { task, title: "Fixture", goal: "Compare dependencies" });
  return { repo, store, sessionId };
}

async function setup() {
  const fixture = createDependencyFixture();
  onTestFinished(() => rmSync(fixture.directory, { recursive: true, force: true, maxRetries: 3 }));
  return { ...fixture, ...await bindTask(fixture.root) };
}

function state({ root, git }: Pick<ReturnType<typeof createDependencyFixture>, "root" | "git">) {
  return {
    index: readFileSync(join(root, ".git", "index")),
    head: git("rev-parse", "HEAD"),
    status: git("status", "--porcelain=v1", "-z", "--untracked-files=all"),
    local: readdirSync(join(root, ".agentmesh"), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile()).map((entry) => [entry.name, readFileSync(join(entry.parentPath, entry.name))]),
  };
}

test("sorts literal workspace paths and remains byte-identical across dirty and different checkouts", { timeout: 30_000 }, async () => {
  const fixture = await setup();
  const { root, repo, base, head, git, write } = fixture;
  const start = state(fixture);
  const a = await createDependencyReceipt(repo, fixtureTask, base, head);
  expect(a.manifests.map(({ path }) => path)).toEqual([apiManifest, webManifest]);
  expect(a.comparison).toEqual({ status: "complete", outcome: "dependency-changes" });
  expect(state(fixture)).toEqual(start);

  git("switch", "--detach", base);
  write(apiManifest, { dependencies: { dirty: "v0" } });
  git("add", "--", apiManifest);
  writeFileSync(join(root, "untracked.txt"), "untracked");
  const dirty = state(fixture);
  const b = await createDependencyReceipt(repo, fixtureTask, base, head);
  expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  expect(state(fixture)).toEqual(dirty);
});

test("retains valid observations alongside malformed, unsupported, unreadable and oversized manifest gaps", { timeout: 40_000 }, async () => {
  const fixture = await setup();
  const { repo, root, head, git, write, commit } = fixture;
  for (const folder of ["malformed", "oversized"]) mkdirSync(join(root, folder));
  writeFileSync(join(root, "malformed", "package.json"), "{");
  writeFileSync(join(root, "oversized", "package.json"), " ".repeat(MAX_DEPENDENCY_MANIFEST_BYTES + 1));
  write("unreadable/package.json", { dependencies: { onlyInBrokenBlob: "1" } });
  write("ws [literal]/package.json", { dependencies: { added: "^1" } });
  const intermediate = commit("Add evidence of varied quality");

  // Insert a symlink tree entry without requiring Windows symlink privileges.
  const blob = git("rev-parse", "HEAD:package.json").trim();
  git("update-index", "--add", "--cacheinfo", "120000," + blob + ",unsupported/package.json");
  git("commit", "--no-verify", "--no-gpg-sign", "-m", "Add unsupported manifest entry");
  const target = git("rev-parse", "HEAD").trim();
  const missing = git("rev-parse", intermediate + ":unreadable/package.json").trim();
  rmSync(join(root, ".git", "objects", missing.slice(0, 2), missing.slice(2)));

  const receipt = await createDependencyReceipt(repo, fixtureTask, head, target);
  expect(receipt.comparison).toEqual({ status: "partial", reasonCode: "MANIFEST_EVIDENCE_GAPS" });
  expect(receipt.manifests).toEqual([
    { path: "malformed/package.json", status: "unavailable", gaps: [{ endpoint: "head", reasonCode: "MANIFEST_MALFORMED" }] },
    { path: "oversized/package.json", status: "unavailable", gaps: [{ endpoint: "head", reasonCode: "MANIFEST_OVERSIZED" }] },
    { path: "unreadable/package.json", status: "unavailable", gaps: [{ endpoint: "head", reasonCode: "MANIFEST_UNREADABLE" }] },
    { path: "unsupported/package.json", status: "unavailable", gaps: [{ endpoint: "head", reasonCode: "MANIFEST_UNSUPPORTED" }] },
    { path: "ws [literal]/package.json", status: "observed", change: "added", dependencies: [
      { name: "added", change: "added", before: null, after: { section: "dependencies", specifier: "^1" }, rationale: { status: "missing" } },
    ] },
  ]);
});

test("reports removed manifests and distinguishes lockfile-only changes from all other changes", { timeout: 30_000 }, async () => {
  const { repo, root, head, commit, git } = await setup();
  writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n# update\n");
  const lock = commit("Change only the lockfile");
  expect((await createDependencyReceipt(repo, fixtureTask, head, lock)).comparison).toEqual({ status: "complete", outcome: "lockfile-only" });

  writeFileSync(join(root, "README.md"), "changed");
  writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n# mixed\n");
  const mixed = commit("Change a lockfile and a readme");
  expect((await createDependencyReceipt(repo, fixtureTask, lock, mixed)).comparison)
    .toEqual({ status: "complete", outcome: "no-supported-dependency-changes" });

  git("rm", "--", webManifest);
  const removed = commit("Remove the web manifest");
  expect((await createDependencyReceipt(repo, fixtureTask, mixed, removed)).manifests).toEqual([
    { path: webManifest, status: "observed", change: "removed", dependencies: [
      { name: "left-pad", change: "removed", before: { section: "devDependencies", specifier: "~1.3.1" }, after: null,
        rationale: { status: "missing" } },
    ] },
  ]);
});

test("explicitly reports missing commits, diverging endpoints and shallow ancestry", { timeout: 30_000 }, async () => {
  const { repo, root, directory, base, head, git } = await setup();
  const comparison = (from: string, to: string) => createDependencyReceipt(repo, fixtureTask, from, to);
  expect((await comparison("f".repeat(40), head)).comparison).toEqual({ status: "unavailable", reasonCode: "SOURCE_UNAVAILABLE" });
  expect((await comparison(base, "f".repeat(40))).comparison).toEqual({ status: "unavailable", reasonCode: "TARGET_UNAVAILABLE" });
  git("branch", "fixture-base", base);
  git("switch", "--detach", base);
  git("commit", "--allow-empty", "--no-gpg-sign", "-m", "Diverge from the workspace comparison");
  expect(await comparison(head, git("rev-parse", "HEAD").trim())).toMatchObject({
    comparison: { status: "unavailable", reasonCode: "TARGET_NOT_DESCENDANT" }, manifests: [], lockfiles: [],
  });

  const shallow = join(directory, "shallow working copy");
  git("clone", "--branch", "main", "--depth=1", "--no-local", root, shallow);
  git("-C", shallow, "fetch", "--depth=1", "origin", "fixture-base");
  const { repo: shallowRepo } = await bindTask(shallow);
  expect((await createDependencyReceipt(shallowRepo, fixtureTask, base, head)).comparison)
    .toEqual({ status: "unavailable", reasonCode: "HISTORY_INCOMPLETE" });
});

test("matches exact rationale direction, task, commit range and scope while retaining Unknown", { timeout: 40_000 }, async () => {
  const { repo, store, base, head } = await setup();
  const workspace = { repo, store };
  const other = "AM27-other";
  await contributionHandlers.begin(workspace, { task: other, title: "Other task", goal: "Try cross-task scope" });
  const record = (task: string, paths: string[], baseHead = base) => contributionHandlers.recordEdit(workspace, {
    task, tool: "Fixture author", role: "implement", base: baseHead, head, paths,
  });
  const valid = await record(fixtureTask, [apiManifest, webManifest]);
  const wrongScope = await record(fixtureTask, [apiManifest]);
  const wrongCommits = await record(fixtureTask, [webManifest], head);
  const wrongTask = await record(other, [webManifest]);
  const row = { manifestPath: webManifest, name: "left-pad", fromSection: "dependencies", toSection: "devDependencies" } as const;
  const compare = (contributionRecordId: string, reference: DependencyRowReference = row) =>
    createDependencyReceipt(repo, fixtureTask, base, head, {
      schemaVersion: 1, entries: [{ row: reference, contributionRecordId, text: "Build-only use" }],
    });

  const receipt = await compare(valid);
  expect(receipt.manifests[1]).toMatchObject({ dependencies: [{ rationale: {
    status: "declared", declaredBy: "operator", text: "Build-only use",
    contribution: { recordId: valid, tool: "Fixture author", attribution: "Unknown" },
  } }] });
  expect(receipt.manifests[0]).toMatchObject({ dependencies: [{ rationale: { status: "missing" } }, {}, {}] });
  await expect(compare(wrongTask)).rejects.toThrow("CONTRIBUTION_RECORD_UNKNOWN");
  await expect(compare(wrongScope)).rejects.toThrow("RATIONALE_RECORD_MISMATCH");
  await expect(compare(wrongCommits)).rejects.toThrow("RATIONALE_RECORD_MISMATCH");
  await expect(compare(valid, { ...row, name: "unobserved" })).rejects.toThrow("RATIONALE_ROW_MISMATCH");
});

test("refuses protected output paths and preserves existing files and local state", async () => {
  const fixture = await setup();
  const { repo, root, directory } = fixture;
  const before = state(fixture);
  const out = join(directory, "already here.json");
  writeFileSync(out, "original");
  await expect(writeDependencyReceipt(repo, out, "{}")).rejects.toMatchObject({ code: "EEXIST" });
  expect(readFileSync(out, "utf8")).toBe("original");
  for (const dir of [".agentmesh", ".git"]) {
    await expect(writeDependencyReceipt(repo, join(root, dir, "new.json"), "{}")).rejects.toThrow("RECEIPT_OUTPUT_PROTECTED");
  }
  await expect(writeDependencyReceipt(repo, join(root, "new.json"), "{}")).rejects.toThrow("RECEIPT_OUTPUT_WOULD_DIRTY");
  mkdirSync(join(root, "exports"));
  const ignored = join(root, "exports", "new.json");
  await writeDependencyReceipt(repo, ignored, "{}");
  expect(readFileSync(ignored, "utf8")).toBe("{}");
  expect(state(fixture)).toEqual(before);

  const local = join(root, ".agentmesh");
  const relocated = join(directory, "local store outside checkout");
  renameSync(local, relocated);
  symlinkSync(relocated, local, process.platform === "win32" ? "junction" : "dir");
  await expect(writeDependencyReceipt(repo, join(local, "new.json"), "{}")).rejects.toThrow("RECEIPT_OUTPUT_PROTECTED");
  await expect(writeDependencyReceipt(repo, join(relocated, "new.json"), "{}")).rejects.toThrow("RECEIPT_OUTPUT_PROTECTED");
});
