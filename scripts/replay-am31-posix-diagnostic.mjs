import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const [root] = process.argv.slice(2);
assert.ok(root);
const candidate = resolve(root);
assert.equal(process.platform, "linux");
const { stdout: sha } = await run("git", ["rev-parse", "HEAD"], { cwd: candidate });
assert.equal(sha.trim(), "78eb96a971ebffc84dd4ca57d42850f25fe807f0");

function replaceOnce(text, before, after) {
  const index = text.indexOf(before);
  assert.notEqual(index, -1, before);
  assert.equal(text.indexOf(before, index + before.length), -1, before);
  return text.replace(before, after);
}

// Reuse the stock replay. Isolate an OS-terminated child in the fixture only
// in an external directory so the frozen CLI and checkout remain untouched.
const diagnosticRoot = await mkdtemp(join(tmpdir(), "agentmesh AM-28 POSIX diagnostic "));
const overlayFixture = join(diagnosticRoot, "same-test-replay-demo.ts");
const stockFixture = await readFile(join(candidate, "fixtures/same-test-replay-demo.ts"), "utf8");
const before = 'process.kill(process.pid, "SIGTERM");';
const after = 'export const limit = (value) => Math.min(value, 6);\\n' + before.replace("SIGTERM", "SIGKILL");
await writeFile(overlayFixture, replaceOnce(stockFixture, before, after));

const stockReplay = await readFile(join(candidate, "scripts/replay-same-test.mjs"), "utf8");
let diagnostic = replaceOnce(stockReplay, '"../fixtures/same-test-replay-demo.ts"', JSON.stringify(pathToFileURL(overlayFixture).href));
diagnostic = replaceOnce(diagnostic, '"@agentmesh/contracts"',
  JSON.stringify(pathToFileURL(join(candidate, "packages/contracts/dist/index.js")).href));
diagnostic = replaceOnce(diagnostic, 'fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url))',
  JSON.stringify(join(candidate, "packages/cli/dist/index.js")));
const script = join(diagnosticRoot, "replay.mjs");
await writeFile(script, diagnostic);
const { stdout } = await run(process.execPath, [script], { cwd: candidate, timeout: 120_000 });
const output = JSON.parse(stdout);
assert.equal(output.results.length, 17);
const entry = output.results.find(({ label }) => label === "interrupted child");
assert.ok(entry);
const receipt = JSON.parse(await readFile(entry.path, "utf8"));
assert.equal(receipt.base.reasonCode, "TEST_INTERRUPTED");
assert.deepEqual(receipt.base.process, { status: "interrupted", exitCode: null });
assert.equal(receipt.comparison.verdict, "inconclusive");
assert.deepEqual([receipt.base.cleanup, receipt.head.cleanup], ["removed", "removed"]);

console.log(JSON.stringify({ stage: "AM-28 diagnostic", candidate: sha.trim(), cases: output.results.length,
  fixtureAdjustment: "Added the named limit export and used uncatchable POSIX SIGKILL", process: receipt.base.process,
  reason: receipt.base.reasonCode, verdict: receipt.comparison.verdict, cleanup: entry.cleanup }));
