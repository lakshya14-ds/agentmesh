import { execFile } from "node:child_process";
import { appendFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const timestamps = { a: "2026-12-21T04:00:00Z", b: "2026-12-21T04:01:00Z" };

export async function createLimitFixture(destination?: string) {
  const root = destination ? resolve(destination) : await mkdtemp(join(tmpdir(), "agentmesh limit "));
  if (destination) await mkdir(root);
  // Git for Windows rejects the \\.\nul device as GIT_CONFIG_GLOBAL. A path
  // that never exists is silently treated as an empty global config, matching
  // the /dev/null behavior on other platforms without changing any commit IDs.
  const noGlobalConfig = process.platform === "win32" ? join(root, ".git", "no-global-config") : devNull;

  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  async function git(args: string[], timestamp?: string) {
    const { stdout } = await runFile("git", [
      "-c", "core.autocrlf=false",
      "-c", "core.filemode=false",
      "-c", "user.name=AgentMesh Fixture",
      "-c", "user.email=fixture@agentmesh.invalid",
      ...args,
    ], {
      cwd: root,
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

  await git(["init", "--template=", "--object-format=sha1", "--initial-branch=main"]);
  await mkdir(join(root, ".git", "info"), { recursive: true });
  await appendFile(join(root, ".git", "info", "exclude"), "\n.agentmesh/\n");
  await mkdir(join(root, "docs"));
  await mkdir(join(root, "src"));
  await writeFile(join(root, ".gitattributes"), "* text eol=lf\n");
  await writeFile(join(root, "docs", "limits.md"), "# Limit decision\n\nKeep the limit in a reusable function.\n");
  await writeFile(join(root, "src", "limit.mjs"), "export const limit = (value) => Math.min(value, 5);\n");
  await writeFile(join(root, "src", "limit.test.mjs"), [
    'import assert from "node:assert/strict";',
    'import { test } from "node:test";',
    'import { limit } from "./limit.mjs";',
    'test("passes through values below the limit", () => assert.equal(limit(3), 3));',
    "",
  ].join("\n"));

  await git(["add", "--", ".gitattributes", "docs/limits.md", "src/limit.mjs", "src/limit.test.mjs"]);
  await git(["commit", "--no-gpg-sign", "-m", "Fixture A: establish the limit decision"], timestamps.a);
  const commitA = await git(["rev-parse", "HEAD"]);

  await writeFile(join(root, "src", "limit.mjs"), "export const limit = (value) => Math.min(value, 10);\n");
  await git(["add", "--", "src/limit.mjs"]);
  await git(["commit", "--no-gpg-sign", "-m", "Fixture B: raise the limit"], timestamps.b);
  const commitB = await git(["rev-parse", "HEAD"]);

  return { root, commitA, commitB };
}

const invoked = process.argv[1];
if (invoked && import.meta.url === pathToFileURL(resolve(invoked)).href) {
  const { argv, stdout } = process;
  if (argv.length > 3) throw new Error("Usage: pnpm fixture:generate [new-directory]");
  stdout.write(JSON.stringify(await createLimitFixture(argv[2]), null, 2) + "\n");
}
