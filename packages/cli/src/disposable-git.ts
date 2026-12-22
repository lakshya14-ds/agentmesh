import { execFile } from "node:child_process";
import { lstat, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { gitObjectIdSchema } from "@agentmesh/contracts";
import { gitInspectionEnvironment } from "./git-environment.js";

const runFile = promisify(execFile);
const prefix = "agentmesh scratch ";

export type ScratchCleanup = "removed" | "failed" | "not-created";

export type DisposableCheckout = {
  root: string;
  privateDirectory: string;
  env: NodeJS.ProcessEnv;
  git(args: readonly string[]): Promise<string>;
  gitBytes(args: readonly string[]): Promise<Buffer>;
};

type OperationResult<T> =
  | { status: "completed"; value: T }
  | { status: "setup-failed" | "operation-failed"; reason: "timeout" | "interrupted" | "error" };

export type ScratchResult<T> = OperationResult<T> & { cleanup: ScratchCleanup };

export class ScratchGitError extends Error {
  constructor(readonly reason: "timeout" | "interrupted" | "error", cause: unknown) {
    super("Disposable Git operation failed", { cause });
  }
}

function isInside(root: string, target: string) {
  const rel = relative(root, target);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
}

async function cleanOwnedDirectory(path: string, parent: string, identity: { dev: number; ino: number }) {
  try {
    const current = await lstat(path);
    if (dirname(path) !== parent || !current.isDirectory() || current.dev !== identity.dev ||
        current.ino !== identity.ino || await realpath(path) !== path) return "failed";
    await rm(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    return "removed";
  } catch {
    return "failed";
  }
}

function failureReason(error: unknown) {
  return error instanceof ScratchGitError ? error.reason : "error";
}

/** A callback may mutate its private checkout. The checkout and private directory expire on return. */
export async function withDisposableCheckout<T>(
  sourceRoot: string, revision: string, operation: (checkout: DisposableCheckout) => Promise<T>,
): Promise<ScratchResult<T>> {
  const commit = gitObjectIdSchema.parse(revision);
  let cleanup: ScratchCleanup = "not-created";
  let result: OperationResult<T>;
  let setupFinished = false;
  let owned: { path: string; parent: string; identity: { dev: number; ino: number } } | undefined;
  try {
    const source = await realpath(sourceRoot);
    const parent = await realpath(tmpdir());
    if (isInside(source, parent)) throw new Error("Scratch location must be outside the source checkout");
    const path = await mkdtemp(join(parent, prefix));
    cleanup = "failed";
    owned = { path, parent, identity: await lstat(path) };
    const root = join(path, "checkout");
    const privateDirectory = join(path, "private");
    await mkdir(root);
    await mkdir(privateDirectory);
    const env: NodeJS.ProcessEnv = {
      ...gitInspectionEnvironment(root),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: join(privateDirectory, "empty-git-config"),
      GIT_ALLOW_PROTOCOL: "file",
      GIT_TERMINAL_PROMPT: "0",
      TEMP: privateDirectory,
      TMP: privateDirectory,
      TMPDIR: privateDirectory,
    };
    // Start the trusted command in the pinned Node runtime without inherited preloads.
    for (const key of Object.keys(env)) {
      if (/^(?:NODE_OPTIONS|NODE_PATH|NODE_TEST_CONTEXT|NODE_V8_COVERAGE)$/iu.test(key)) delete env[key];
    }
    const gitBytes: DisposableCheckout["gitBytes"] = async (args) => {
      try {
        const { stdout } = await runFile("git", [
          "--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "core.autocrlf=false",
          "-c", `core.hooksPath=${join(privateDirectory, "hooks")}`, "-c", `safe.directory=${source}`, ...args,
        ], {
          cwd: root, env, encoding: "buffer", timeout: 30_000, killSignal: "SIGKILL",
          maxBuffer: 4 * 1024 * 1024, windowsHide: true,
        });
        return stdout;
      } catch (error) {
        const processError = error as { killed?: boolean; signal?: string };
        const reason = processError.killed ? "timeout" : processError.signal ? "interrupted" : "error";
        throw new ScratchGitError(reason, error);
      }
    };
    const git: DisposableCheckout["git"] = async (args) => {
      const stdout = await gitBytes(args);
      try {
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(stdout);
      } catch (error) {
        throw new ScratchGitError("error", error);
      }
    };
    await git(["init", "--template=", `--object-format=${commit.length === 64 ? "sha256" : "sha1"}`]);
    await git(["fetch", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--update-shallow", "--", source, commit]);
    await git(["checkout", "--detach", commit, "--"]);
    if ((await git(["rev-parse", "--verify", "HEAD^{commit}"])).trim() !== commit) throw new Error("Unexpected scratch HEAD");
    setupFinished = true;
    result = { status: "completed", value: await operation({ root, privateDirectory, env, git, gitBytes }) };
  } catch (error) {
    result = { status: setupFinished ? "operation-failed" : "setup-failed", reason: failureReason(error) };
  } finally {
    if (owned) cleanup = await cleanOwnedDirectory(owned.path, owned.parent, owned.identity);
  }
  return { ...result, cleanup };
}
