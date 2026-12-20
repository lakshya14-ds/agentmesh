import { execFile } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const dates = {
  base: "2026-12-21T05:00:00Z",
  a: "2026-12-21T05:01:00Z",
  b: "2026-12-21T05:02:00Z",
  c: "2026-12-21T05:03:00Z",
  d: "2026-12-21T05:04:00Z",
};

export async function createReconciliationFixture(destination?: string) {
  const root = destination ? resolve(destination) : await mkdtemp(join(tmpdir(), "agentmesh reconciliation "));
  if (destination) await mkdir(root);
  const worktrees = {
    left: join(root, "Agent A"),
    right: join(root, "Agent B"),
    receiving: join(root, "Receiving checkout"),
  };
  await mkdir(worktrees.receiving);

  // Match the existing fixture's Git isolation, including the Windows null-device workaround.
  const noGlobalConfig = process.platform === "win32" ? join(root, "no-global-config") : devNull;
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  async function git(cwd: string, args: string[], timestamp?: string) {
    const { stdout } = await runFile("git", [
      "-c", "core.autocrlf=false",
      "-c", "core.filemode=false",
      "-c", "user.name=AgentMesh Fixture",
      "-c", "user.email=fixture@agentmesh.invalid",
      ...args,
    ], {
      cwd,
      env: {
        ...environment,
        GIT_CONFIG_GLOBAL: noGlobalConfig,
        GIT_CONFIG_NOSYSTEM: "1",
        ...(timestamp ? { GIT_AUTHOR_DATE: timestamp, GIT_COMMITTER_DATE: timestamp } : {}),
      },
      windowsHide: true,
      timeout: 15_000,
    });
    return stdout.trim();
  }

  async function commit(cwd: string, paths: string[], message: string, date: string) {
    await git(cwd, ["add", "--", ...paths]);
    await git(cwd, ["commit", "--no-gpg-sign", "-m", message], date);
    return git(cwd, ["rev-parse", "HEAD"]);
  }

  const { left, right, receiving } = worktrees;
  await git(receiving, ["init", "--template=", "--object-format=sha1", "--initial-branch=main"]);
  await mkdir(join(receiving, "docs"));
  await mkdir(join(receiving, "src"));
  await writeFile(join(receiving, ".gitattributes"), "* text eol=lf\n");
  await writeFile(join(receiving, ".gitignore"), ".agentmesh/\n");
  await writeFile(join(receiving, "docs", "seats.md"), "# Seat policy\n\nThe default must fit within the maximum.\n");
  await writeFile(join(receiving, "src", "max-seats.mjs"), "export const maxSeats = 10;\n");
  await writeFile(join(receiving, "src", "default-seats.mjs"), "export const defaultSeats = 4;\n");
  await writeFile(join(receiving, "src", "seat-policy.test.mjs"), [
    'import assert from "node:assert/strict";',
    'import { test } from "node:test";',
    'import { maxSeats } from "./max-seats.mjs";',
    'import { defaultSeats } from "./default-seats.mjs";',
    'test("the default fits within the maximum", () => {',
    '  assert.ok(defaultSeats <= maxSeats, "Default " + defaultSeats + " exceeds maximum " + maxSeats + ".");',
    "});",
    "",
  ].join("\n"));
  const base = await commit(receiving, [
    ".gitattributes", ".gitignore", "docs/seats.md", "src/max-seats.mjs", "src/default-seats.mjs", "src/seat-policy.test.mjs",
  ], "Fixture base: establish the seat policy", dates.base);

  await git(receiving, ["worktree", "add", "-b", "agent-seat-limit", left, base]);
  await git(receiving, ["worktree", "add", "-b", "agent-seat-default", right, base]);
  await writeFile(join(left, "src", "max-seats.mjs"), "export const maxSeats = 6;\n");
  const a = await commit(left, ["src/max-seats.mjs"], "Fixture A: lower the maximum to six", dates.a);
  await writeFile(join(right, "src", "default-seats.mjs"), "export const defaultSeats = 8;\n");
  const b = await commit(right, ["src/default-seats.mjs"], "Fixture B: raise the default to eight", dates.b);

  await git(receiving, ["merge", "--ff-only", a]);
  await git(receiving, [
    "merge", "--no-ff", "--no-edit", "--no-gpg-sign", "-m", "Fixture C: integrate both seat changes", b,
  ], dates.c);
  const c = await git(receiving, ["rev-parse", "HEAD"]);
  await writeFile(join(receiving, "src", "default-seats.mjs"), "export const defaultSeats = 6;\n");
  const d = await commit(receiving, ["src/default-seats.mjs"], "Fixture D: adjust the default to the maximum", dates.d);

  return { root, worktrees, commits: { base, a, b, c, d } };
}

const invoked = process.argv[1];
if (invoked && import.meta.url === pathToFileURL(resolve(invoked)).href) {
  if (process.argv.length > 3) throw new Error("Usage: node fixtures/reconciliation-demo.ts [new-directory]");
  process.stdout.write(JSON.stringify(await createReconciliationFixture(process.argv[2]), null, 2) + "\n");
}
