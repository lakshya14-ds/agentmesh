import { access, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { createLimitFixture } from "../../../fixtures/limit-demo.js";
import { withDisposableCheckout } from "../src/disposable-git.js";
import { GitRepository } from "../src/git.js";
import { runCheck } from "../src/capture.js";

async function sourceFixture() {
  const parent = await mkdtemp(join(tmpdir(), "agentmesh runner test "));
  onTestFinished(() => rm(parent, { recursive: true, force: true, maxRetries: 3 }));
  return createLimitFixture(join(parent, "source with spaces"));
}

test("pins independent checkouts, ignores inherited Git redirections, and cleans both callback outcomes", { timeout: 45_000 }, async () => {
  const { root, commitA, commitB } = await sourceFixture();
  const source = await GitRepository.open(root);
  const originalIndex = await readFile(join(root, ".git", "index"));
  const original = await source.snapshot();
  let firstOwner: string | undefined;
  let secondOwner: string | undefined;
  vi.stubEnv("GIT_DIR", join(root, ".git"));
  vi.stubEnv("GIT_WORK_TREE", root);
  try {
    const first = await withDisposableCheckout(root, commitA, async (scratch) => {
      firstOwner = dirname(scratch.root);
      expect(scratch.env["GIT_DIR"]).toBeUndefined();
      expect(scratch.env["GIT_WORK_TREE"]).toBeUndefined();
      expect((await scratch.git(["rev-parse", "HEAD"])).trim()).toBe(commitA);
      await writeFile(join(scratch.root, "scratch note.txt"), "only here");
      return "done";
    });
    expect(first).toEqual({ status: "completed", value: "done", cleanup: "removed" });
    await expect(access(firstOwner!)).rejects.toMatchObject({ code: "ENOENT" });

    const second = await withDisposableCheckout(root, commitB, async (scratch) => {
      secondOwner = dirname(scratch.root);
      expect(secondOwner).not.toBe(firstOwner);
      expect((await scratch.git(["rev-parse", "HEAD"])).trim()).toBe(commitB);
      await expect(lstat(join(scratch.root, "scratch note.txt"))).rejects.toMatchObject({ code: "ENOENT" });
      throw new Error("Operation failed");
    });
    expect(second).toEqual({ status: "operation-failed", reason: "error", cleanup: "removed" });
    await expect(access(secondOwner!)).rejects.toMatchObject({ code: "ENOENT" });

    let called = false;
    const bad = await withDisposableCheckout(root, "a".repeat(40), async () => { called = true; });
    expect(bad).toEqual({ status: "setup-failed", reason: "error", cleanup: "removed" });
    expect(called).toBe(false);
  } finally {
    vi.unstubAllEnvs();
  }
  expect(await source.snapshot()).toEqual(original);
  expect(await readFile(join(root, ".git", "index"))).toEqual(originalIndex);
});

test("returns exact Git stdout bytes under the shared output bound", { timeout: 30_000 }, async () => {
  const { root, commitA } = await sourceFixture();
  const source = await GitRepository.open(root);
  const sourceBefore = await source.snapshot();
  const originalIndex = await readFile(join(root, ".git", "index"));
  const bytes = Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0xe9, 0x0d, 0x0a, 0x00, 0xff]);
  const result = await withDisposableCheckout(root, commitA, async (scratch) => {
    const head = await scratch.git(["rev-parse", "HEAD"]);
    const rawHead = await scratch.gitBytes(["rev-parse", "HEAD"]);
    const file = join(scratch.root, "raw blob");
    await writeFile(file, bytes);
    const blob = (await scratch.git(["hash-object", "-w", "--no-filters", "--", file])).trim();
    const rawBlob = await scratch.gitBytes(["cat-file", "blob", blob]);
    const invalidText = await scratch.git(["cat-file", "blob", blob]).catch((error: unknown) => error);

    await writeFile(file, Buffer.alloc(4 * 1024 * 1024 + 1, 0x61));
    const oversized = (await scratch.git(["hash-object", "-w", "--no-filters", "--", file])).trim();
    const overLimit = await scratch.gitBytes(["cat-file", "blob", oversized]).catch((error: unknown) => error);
    return { head, rawHead, rawBlob, invalidText, overLimit };
  });
  expect(result).toMatchObject({ status: "completed", cleanup: "removed" });
  if (result.status !== "completed") throw new Error("Scratch operation did not complete");
  const { head, rawHead, rawBlob, invalidText, overLimit } = result.value;
  expect(rawHead).toEqual(Buffer.from(head, "utf8"));
  expect(rawBlob).toEqual(bytes);
  expect(invalidText).toMatchObject({ reason: "error" });
  expect(overLimit).toMatchObject({ cause: { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" } });
  expect(await source.snapshot()).toEqual(sourceBefore);
  expect(await readFile(join(root, ".git", "index"))).toEqual(originalIndex);
});

test("reports cleanup failure and preserves a directory that replaced the owned scratch root", { timeout: 30_000 }, async () => {
  const { root, commitA } = await sourceFixture();
  const temp = await realpath(tmpdir());
  let owner: string | undefined;
  let moved: string | undefined;
  try {
    const result = await withDisposableCheckout(root, commitA, async (scratch) => {
      const candidate = dirname(scratch.root);
      expect(dirname(candidate)).toBe(temp);
      owner = candidate;
      moved = candidate + " moved for test";
      await rename(candidate, moved);
      await mkdir(candidate);
      await writeFile(join(candidate, "keep.txt"), "replacement");
      return "observed result";
    });
    expect(result).toEqual({ status: "completed", value: "observed result", cleanup: "failed" });
    expect(await readFile(join(owner!, "keep.txt"), "utf8")).toBe("replacement");
  } finally {
    for (const path of [owner, moved]) {
      if (path && dirname(path) === temp) await rm(path, { recursive: true, force: true, maxRetries: 3 });
    }
  }
});

test("reports a named process spawn error distinctly from a failed test", async () => {
  const { root } = await sourceFixture();
  const result = await runCheck(root, { command: join(root, "no such executable"), args: [], timeoutMs: 500 });
  expect(result.outcome).toEqual({ status: "spawn-error", exitCode: null });
});

test("reads bounded artifact bytes independently of the source checkout", { timeout: 20_000 }, async () => {
  const { root, commitA } = await sourceFixture();
  const repo = await GitRepository.open(root);
  const file = await repo.inspectFileAt(commitA, "src/limit.mjs");
  if (file.kind !== "file") throw new Error("Expected fixture file");
  const bytes = Buffer.from("export const limit = (value) => Math.min(value, 5);\n");
  expect(await repo.readBlobBytes(file.blob, bytes.length)).toEqual(bytes);
  expect(await repo.readBlobBytes(file.blob, bytes.length - 1)).toBeNull();
  expect(await repo.hasCommit(commitA)).toBe(true);
  expect(await repo.hasCommit("a".repeat(40))).toBe(false);
});
