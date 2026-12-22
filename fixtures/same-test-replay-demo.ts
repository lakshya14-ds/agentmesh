import { execFile } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
export const replayTestPath = "tests/seat limit.test.mjs";
export const expectedTest = "clamps seats to six";

// Use CRLF bytes and a Git attribute that leaves them untouched.
export const replayTestArtifact = [
  'import assert from "node:assert/strict";',
  'import { test } from "node:test";',
  'import { limit } from "../limit.mjs";',
  `test("${expectedTest}", { skip: limit(0) === -2 }, async () => {`,
  '  if (limit(0) === -1) await new Promise((resolve) => setTimeout(resolve, 15_000));',
  '  assert.equal(limit(10), 6);',
  '});',
  'test("preserves small inputs", () => assert.equal(limit(1), 1));',
  'if (limit(0) === -3) test("nested suite", async (t) => { await t.test("inner", () => {}); });',
  "",
].join("\r\n");

export async function createSameTestReplayFixture(root?: string) {
  const directory = root ?? await mkdtemp(join(tmpdir(), "agentmesh same-test source "));
  if (root) await mkdir(root);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/iu.test(key)));
  async function git(...args: string[]) {
    const { stdout } = await run("git", ["--no-optional-locks", "-c", "user.name=Replay fixture",
      "-c", "user.email=fixture@agentmesh.invalid", "-c", "core.autocrlf=false", ...args],
    {
      cwd: directory, windowsHide: true, encoding: "utf8", timeout: 15_000,
      env: { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(directory, ".git", "empty-global") },
    });
    return stdout.trim();
  }

  async function commit(message: string) {
    await git("add", "--all");
    await git("commit", "--no-gpg-sign", "-m", message);
    return git("rev-parse", "HEAD");
  }

  async function write(path: string, text: string) {
    await writeFile(join(directory, path), text);
  }

  await git("init", "--initial-branch=main", "--template=", "--object-format=sha1");
  await mkdir(join(directory, "tests"));
  await write(".gitattributes", "* text eol=lf\ntests/** -text\n");
  await write(".gitignore", ".agentmesh/\n");
  await write("limit.mjs", "export const limit = (value) => Math.min(value, 8);\n");
  await write(replayTestPath, 'throw new Error("Base artifact should be replaced");\n');
  const fail = await commit("A: limit is too high");
  await write("limit.mjs", "export const limit = (value) => Math.min(value, 6);\n");
  await write(replayTestPath, 'throw new Error("Head artifact should be replaced");\n');
  const pass = await commit("B: clamp at six");
  await write(replayTestPath, replayTestArtifact);
  const testAt = await commit("Select the one regression artifact");
  await git("rm", "--", replayTestPath);
  const missingArtifact = await commit("Remove the selected artifact");

  async function variant(message: string, contents: string) {
    await git("switch", "--detach", pass);
    await write("limit.mjs", contents);
    return commit(message);
  }

  const unrelated = await variant("Fail an unrelated assertion", "export const limit = (value) => value === 1 ? 0 : Math.min(value, 6);\n");
  const setupError = await variant("Fail during import", 'import "./missing-module.mjs";\n');
  const slow = await variant("Force the selected test to time out", "export const limit = (value) => value === 0 ? -1 : Math.min(value, 6);\n");
  const skipped = await variant("Skip the selected test", "export const limit = (value) => value === 0 ? -2 : Math.min(value, 6);\n");
  const premature = await variant("Exit early with plausible test output", 'console.log("ok 1 - clamps seats to six");\nprocess.exit(0);\n');
  const fakeAssertion = await variant("Throw a generic error with an assertion-looking code",
    'export function limit(value) { if (value === 10) throw Object.assign(new Error("fake"), { code: "ERR_ASSERTION" }); return value; }\n');
  const unsupportedOutput = await variant("Run an unsupported nested test", "export const limit = (value) => value === 0 ? -3 : Math.min(value, 6);\n");
  // Export limit so ESM linking reaches the signal, and use uncatchable SIGKILL
  // because the pinned Node test runner handles SIGTERM and can exit normally.
  const interrupted = await variant(
    "Interrupt execution",
    'export const limit = (value) => Math.min(value, 6);\nprocess.kill(process.pid, "SIGKILL");\n',
  );
  const mutation = await variant("Modify the scratch artifact",
    'import { appendFileSync } from "node:fs";\nappendFileSync("tests/seat limit.test.mjs", "\\n// changed");\nexport const limit = (value) => Math.min(value, 6);\n');
  await git("switch", "--detach", testAt);
  return {
    root: directory, git, fail, pass, testAt, missingArtifact, unrelated, setupError, slow, skipped,
    premature, fakeAssertion, unsupportedOutput, interrupted, mutation,
  };
}
