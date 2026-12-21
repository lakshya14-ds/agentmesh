import { realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { CLI_DEFAULTS } from "@agentmesh/contracts";
import type { GitRepository } from "./git.js";
import { InputError, hasCode } from "./store.js";

function isInside(root: string, path: string): boolean {
  const local = relative(root, path);
  return !isAbsolute(local) && local !== ".." && !local.startsWith(".." + sep);
}

export async function resolveReceiptOutput(repo: GitRepository, out: string): Promise<string> {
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
  return path;
}

export function writeReceiptFile(path: string, json: string) {
  return writeFile(path, json, { flag: "wx", mode: 0o600 });
}
