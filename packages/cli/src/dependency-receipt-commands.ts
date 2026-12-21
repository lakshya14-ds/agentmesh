
import { realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Command } from "commander";
import {
  CLI_DEFAULTS, CLI_EXIT_CODES, MAX_DEPENDENCY_RECEIPT_BYTES, dependencyRationaleInputSchema,
  gitObjectIdSchema, recordIdSchema,
} from "@agentmesh/contracts";
import { createDependencyReceipt } from "./dependency-receipt.js";
import type { GitRepository } from "./git.js";
import { InputError, hasCode, readJson } from "./store.js";

type Options = { task: string; base: string; head: string; rationale?: string; out?: string };

function isInside(root: string, path: string): boolean {
  const local = relative(root, path);
  return !isAbsolute(local) && local !== ".." && !local.startsWith(".." + sep);
}

export async function writeDependencyReceipt(repo: GitRepository, out: string, json: string): Promise<void> {
  const requested = resolve(out);
  const name = basename(requested);
  if (process.platform === "win32" && name.includes(":")) throw new InputError("Expected a regular output path.");
  const path = join(await realpath(dirname(requested)), name);
  const stateDirectory = join(repo.root, CLI_DEFAULTS.stateDirectory);
  const localState = await realpath(stateDirectory).catch((error: unknown) => {
    if (hasCode(error, "ENOENT")) return stateDirectory;
    throw error;
  });
  if (isInside(stateDirectory, requested) || isInside(localState, path) ||
      isInside(join(repo.root, ".git"), requested) || isInside(await repo.commonDirectory(), path)) {
    throw new InputError("RECEIPT_OUTPUT_PROTECTED: choose a path outside Git metadata and AgentMesh state.");
  }
  if (isInside(repo.root, path) && !await repo.ignoresUntrackedPath(relative(repo.root, path).split(sep).join("/"))) {
    throw new InputError("RECEIPT_OUTPUT_WOULD_DIRTY: choose a new file outside the worktree or an ignored, untracked path.");
  }
  await writeFile(path, json, { flag: "wx", mode: 0o600 });
}

async function readRationale(path: string) {
  try {
    return dependencyRationaleInputSchema.parse(await readJson(path));
  } catch (error) {
    if (hasCode(error, "ENOENT")) throw new InputError("RATIONALE_FILE_MISSING: provide an existing rationale JSON file.");
    throw error;
  }
}

export function registerDependencyReceiptCommand(
  program: Command, openWorkspace: () => Promise<{ repo: GitRepository }>,
): void {
  program.command("dependency-receipt").description("Compare direct dependency declarations between two commits")
    .requiredOption("--task <id>", "Existing local contribution task ID")
    .requiredOption("--base <sha>", "Full base commit ID")
    .requiredOption("--head <sha>", "Full receiving commit ID")
    .option("--rationale <json-path>", "Operator declarations linked to local contribution records")
    .option("--out <json-path>", "Write JSON to a new file instead of stdout")
    .action(async (options: Options) => {
      recordIdSchema.parse(options.task);
      gitObjectIdSchema.parse(options.base);
      gitObjectIdSchema.parse(options.head);
      const rationale = options.rationale === undefined ? undefined : await readRationale(options.rationale);
      const { repo } = await openWorkspace();
      const receipt = await createDependencyReceipt(repo, options.task, options.base, options.head, rationale);
      const json = JSON.stringify(receipt, null, 2) + "\n";
      if (Buffer.byteLength(json) > MAX_DEPENDENCY_RECEIPT_BYTES) throw new InputError("Receipt exceeds 2 MiB.");
      if (options.out === undefined) process.stdout.write(json);
      else await writeDependencyReceipt(repo, options.out, json);
      if (receipt.comparison.status !== "complete") process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
    });
}
