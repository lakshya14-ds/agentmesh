/** AM-11 CLI performance: deterministic `verify` wall time on a fixed fixture.
 *
 * Runs N repetitions of the compiled CLI `verify` against one scenario repo,
 * including process startup in every sample. Prints hardware/OS/Node/Git
 * versions, all samples and the median as JSON. No credentials, no model.
 *
 * Usage: node bench/walltime.mjs <scenario-root> <checkpoint-id> [reps=15]
 */
import { execFile } from "node:child_process";
import { arch, cpus, platform, release } from "node:os";
import { performance } from "node:perf_hooks";
import { argv, execPath, stdout, version as nodeVersion } from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { promisify } from "node:util";
import { median } from "./lib.mjs";

const runFile = promisify(execFile);
const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));

async function gitVersion() {
  return (await runFile("git", ["--version"], { windowsHide: true })).stdout.trim();
}

export async function walltime(root, id, reps = 15) {
  const samples = [];
  for (let i = 0; i < reps; i++) {
    const started = performance.now();
    await runFile(execPath, [cli, "verify", id], { cwd: root, windowsHide: true });
    samples.push(Math.round((performance.now() - started) * 10) / 10);
  }
  return {
    command: "node packages/cli/dist/index.js verify <id>",
    reps,
    includes_startup: true,
    hardware: `${platform()}/${arch()} ${cpus()[0]?.model ?? "unknown-cpu"} x${cpus().length}`,
    os: `${platform()} ${release()}`,
    node: nodeVersion,
    git: await gitVersion(),
    samples_ms: samples,
    median_ms: median(samples),
  };
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  if (argv.length < 4 || argv.length > 5) throw new Error("Usage: node bench/walltime.mjs <scenario-root> <checkpoint-id> [reps]");
  stdout.write(JSON.stringify(await walltime(argv[2], argv[3], argv[4] ? Number(argv[4]) : 15), null, 2) + "\n");
}
