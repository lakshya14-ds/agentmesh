import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { lstat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";
import { GitRepository } from "../packages/cli/src/git.js";
import { createReconciliationFixture } from "./reconciliation-demo.js";

const runFile = promisify(execFile);
type Fixture = Awaited<ReturnType<typeof createReconciliationFixture>>;
const golden = JSON.parse(readFileSync(new URL("./reconciliation-golden.json", import.meta.url), "utf8")) as {
  commits: Fixture["commits"];
  unit: { args: string[]; exitCodes: Record<"a" | "b" | "c" | "d", number> };
};
let root: string | undefined;
let fixture: Fixture;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "agentmesh reconciliation tests "));
  fixture = await createReconciliationFixture(join(root, "history with spaces"));
}, 30_000);

afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

async function git(cwd: string, ...args: string[]) {
  const { stdout } = await runFile("git", ["--no-optional-locks", ...args], { cwd, windowsHide: true });
  return stdout.trim();
}

test("reproduces the fixed branches and merge in distinct worktree directories", { timeout: 30_000 }, async () => {
  const { a, b, c, d } = fixture.commits;
  const { left, right, receiving } = fixture.worktrees;
  const repeated = await createReconciliationFixture(join(fixture.root, "..", "second history"));
  expect(fixture.commits).toEqual(golden.commits);
  expect(repeated.commits).toEqual(golden.commits);
  expect((await lstat(join(left, ".git"))).isFile()).toBe(true);
  expect((await lstat(join(right, ".git"))).isFile()).toBe(true);

  expect(await git(receiving, "rev-list", "--parents", "-n", "1", c)).toBe([c, a, b].join(" "));
  expect(await git(receiving, "rev-parse", d + "^")).toBe(c);
  const target = await GitRepository.open(receiving);
  expect(await target.compare(b, a)).toBe("target-not-descendant");
  expect(await target.compare(a, c)).toBe("descendant");
  expect(await target.compare(b, c)).toBe("descendant");
  expect(await target.inspectFileAt(a, "docs/seats.md")).toEqual(await target.inspectFileAt(d, "docs/seats.md"));

  for (const [path, head] of [[left, a], [right, b], [receiving, d]] as const) {
    const repo = await GitRepository.open(path);
    expect((await repo.snapshot()).checkout).toMatchObject({ head, worktreeState: "clean" });
  }
});

test("runs the same test at A, B, C and D and fails only on the integrated values", { timeout: 30_000 }, async () => {
  const { left, right, receiving } = fixture.worktrees;
  for (const [stage, cwd] of [["a", left], ["b", right]] as const) {
    const result = await runFile(process.execPath, golden.unit.args, { cwd, windowsHide: true });
    expect(golden.unit.exitCodes[stage]).toBe(0);
    expect(result.stdout).toContain("the default fits within the maximum");
  }

  await git(receiving, "switch", "--detach", fixture.commits.c);
  await expect(runFile(process.execPath, golden.unit.args, { cwd: receiving, windowsHide: true }))
    .rejects.toMatchObject({
      code: golden.unit.exitCodes.c,
      stdout: expect.stringContaining("Default 8 exceeds maximum 6."),
    });

  await git(receiving, "switch", "main");
  const corrected = await runFile(process.execPath, golden.unit.args, { cwd: receiving, windowsHide: true });
  expect(golden.unit.exitCodes.d).toBe(0);
  expect(corrected.stdout).toContain("the default fits within the maximum");
  expect(await git(receiving, "status", "--porcelain")).toBe("");
});
