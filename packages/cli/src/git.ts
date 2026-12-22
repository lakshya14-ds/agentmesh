import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { TextDecoder, promisify } from "node:util";
import {
  CLI_DEFAULTS, checkoutSchema, gitObjectIdSchema, repoPathSchema, type Checkout, type ContributionEditObservation,
} from "@agentmesh/contracts";
import { gitInspectionEnvironment } from "./git-environment.js";

const runFile = promisify(execFile);
const gitOptions = ["--no-optional-locks", "-c", "core.fsmonitor=false"];

export class GitInspectionError extends Error {}
export class GitTargetUnavailableError extends GitInspectionError {}

export type GitChange = {
  path: string;
  indexStatus: string;
  worktreeStatus: string;
  originalPath?: string;
};

export type GitFileAtCommit =
  | { path: string; kind: "file"; blob: string; mode: "100644" | "100755" }
  | { path: string; kind: "missing" }
  | { path: string; kind: "unsupported"; mode: string };

export type GitSnapshot = {
  checkout: Checkout;
  changes: GitChange[];
  dirtyPaths: string[];
  files: Array<GitFileAtCommit & { pathDirty: boolean }>;
};

export type Ancestry =
  | "same"
  | "descendant"
  | "target-not-descendant"
  | "source-unavailable"
  | "history-incomplete";

async function readGitBytes(cwd: string, args: string[], absentCode?: number, maxBuffer = 16 * 1024 * 1024): Promise<Buffer | null> {
  try {
    const pathspec = args[0] === "check-ignore" ? [] : ["--literal-pathspecs"];
    const { stdout } = await runFile("git", [...gitOptions, ...pathspec, ...args], {
      cwd,
      env: gitInspectionEnvironment(cwd),
      encoding: "buffer",
      maxBuffer,
      timeout: 15_000,
      windowsHide: true,
    });
    return stdout;
  } catch (error) {
    if (absentCode !== undefined && error instanceof Error && "code" in error && error.code === absentCode) {
      return null;
    }
    throw new GitInspectionError(`Unable to read Git ${args[0] ?? "state"}`, { cause: error });
  }
}

async function readGit(cwd: string, args: string[], absentCode?: number): Promise<string | null> {
  const output = await readGitBytes(cwd, args, absentCode);
  if (output === null) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(output);
  } catch (error) {
    throw new GitInspectionError("Git output is not valid UTF-8", { cause: error });
  }
}

async function requireGit(cwd: string, args: string[]): Promise<string> {
  const output = await readGit(cwd, args);
  if (output === null) throw new GitInspectionError("Git output is unavailable");
  return output;
}

function removeLineEnd(output: string): string {
  return output.replace(/\r?\n$/, "");
}

function parsePathNames(output: string): string[] {
  if (!output) return [];
  if (!output.endsWith("\0")) throw new GitInspectionError("Incomplete Git path output");
  return output.slice(0, -1).split("\0").map((name) => {
    if (!repoPathSchema.safeParse(name).success) throw new GitInspectionError("Git returned an unsupported repository path");
    return name;
  });
}

async function diffPaths(root: string, base: string, target: string, filters: string[]): Promise<string[]> {
  gitObjectIdSchema.parse(base);
  gitObjectIdSchema.parse(target);
  const names = await requireGit(root, [
    "diff-tree", "-r", "--no-commit-id", "--no-ext-diff", "--no-renames", "--ignore-submodules=none",
    ...filters, "--name-only", "-z", `${base}^{commit}`, `${target}^{commit}`, "--",
  ]);
  return parsePathNames(names).sort();
}

function parseStatus(output: string): GitChange[] {
  if (!output) return [];
  if (!output.endsWith("\0")) throw new GitInspectionError("Incomplete Git status output");

  const fields = output.slice(0, -1).split("\0");
  const changes: GitChange[] = [];
  for (let index = 0; index < fields.length; index++) {
    const record = fields[index];
    if (!record || record.length < 4 || record[2] !== " ") {
      throw new GitInspectionError("Invalid Git status record");
    }
    const indexStatus = record.charAt(0);
    const worktreeStatus = record.charAt(1);
    const change: GitChange = { indexStatus, worktreeStatus, path: record.slice(3) };
    if (/[RC]/.test(indexStatus + worktreeStatus)) {
      const originalPath = fields[++index];
      if (!originalPath) throw new GitInspectionError("Missing Git rename or copy source");
      change.originalPath = originalPath;
    }
    changes.push(change);
  }
  return changes;
}

function dirtyPathsFor(changes: GitChange[]): string[] {
  const paths = new Set<string>();
  for (const change of changes) {
    paths.add(change.path);
    if (change.originalPath && (change.indexStatus === "R" || change.worktreeStatus === "R")) {
      paths.add(change.originalPath);
    }
  }
  return [...paths].sort();
}

export class GitRepository {
  private constructor(public readonly root: string) {}

  static async open(directory: string): Promise<GitRepository> {
    const cwd = await realpath(directory);
    const path = await requireGit(cwd, ["rev-parse", "--path-format=absolute", "--show-toplevel"]);
    return new GitRepository(await realpath(removeLineEnd(path)));
  }

  async commonDirectory(): Promise<string> {
    const path = await requireGit(this.root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    return realpath(removeLineEnd(path));
  }

  async permitsLocalState(): Promise<boolean> {
    const path = CLI_DEFAULTS.stateDirectory;
    const tracked = await requireGit(this.root, ["ls-files", "-z", "--", path]);
    return !tracked && await readGit(this.root, ["check-ignore", "-q", "--", `${path}/`], 1) !== null;
  }

  async ignoresUntrackedPath(repoPath: string): Promise<boolean> {
    const path = repoPathSchema.parse(repoPath);
    const tracked = await requireGit(this.root, ["ls-files", "-z", "--", path]);
    return !tracked && await readGit(this.root, ["check-ignore", "-q", "--", `./${path}`], 1) !== null;
  }

  async #readCheckout() {
    const head = removeLineEnd(await requireGit(this.root, ["rev-parse", "--verify", "HEAD^{commit}"]));
    const branch = await readGit(this.root, ["symbolic-ref", "--quiet", "--short", "HEAD"], 1);
    const status = await requireGit(this.root, [
      "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=none", "--renames",
    ]);
    const checkout = checkoutSchema.parse({
      head,
      worktreeState: status ? "dirty" : "clean",
      ...(branch === null ? {} : { branch: removeLineEnd(branch) }),
    });
    return { checkout, status };
  }

  async inspectFileAt(head: string, repoPath: string): Promise<GitFileAtCommit> {
    gitObjectIdSchema.parse(head);
    const path = repoPathSchema.parse(repoPath);
    const output = await requireGit(this.root, ["ls-tree", "-z", "--full-tree", `${head}^{commit}`, "--", path]);
    for (const record of output.split("\0")) {
      const tab = record.indexOf("\t");
      if (tab < 0 || record.slice(tab + 1) !== path) continue;
      const [mode, type, blob] = record.slice(0, tab).split(" ");
      if (!mode) throw new GitInspectionError("Invalid Git tree entry");
      if (type === "blob" && (mode === "100644" || mode === "100755")) {
        return { kind: "file", path, mode, blob: gitObjectIdSchema.parse(blob) };
      }
      return { kind: "unsupported", path, mode };
    }
    return { kind: "missing", path };
  }

  async mergeBases(left: string, right: string): Promise<{ bases: string[]; shallow: boolean }> {
    gitObjectIdSchema.parse(left);
    gitObjectIdSchema.parse(right);
    const shallow = (await requireGit(this.root, ["rev-parse", "--is-shallow-repository"])).trim();
    if (shallow !== "true" && shallow !== "false") throw new GitInspectionError("Invalid shallow history status");
    const output = await readGit(this.root, ["merge-base", "--all", left, right], 1);
    const bases = output === null ? [] : output.trim().split(/\s+/u);
    if (!bases.every((base) => gitObjectIdSchema.safeParse(base).success)) {
      throw new GitInspectionError("Invalid merge-base output");
    }
    return { bases: [...new Set(bases)].sort(), shallow: shallow === "true" };
  }

  async hasCommit(head: string): Promise<boolean> {
    gitObjectIdSchema.parse(head);
    const object = await readGit(this.root, ["rev-parse", "--verify", "--quiet", `${head}^{commit}`], 1);
    return object !== null && removeLineEnd(object) === head;
  }

  async readBlobBytes(blob: string, maxBytes: number): Promise<Buffer | null> {
    gitObjectIdSchema.parse(blob);
    if (removeLineEnd(await requireGit(this.root, ["cat-file", "-t", blob])) !== "blob") {
      throw new GitInspectionError("Expected a Git blob");
    }
    const size = removeLineEnd(await requireGit(this.root, ["cat-file", "-s", blob]));
    if (!/^\d+$/u.test(size)) throw new GitInspectionError("Invalid Git blob size");
    if (Number(size) > maxBytes) return null;
    const bytes = await readGitBytes(this.root, ["cat-file", "blob", blob], undefined, maxBytes);
    if (bytes === null || bytes.length !== Number(size)) throw new GitInspectionError("Git blob size changed");
    return bytes;
  }

  async readBlobText(blob: string, maxBytes: number): Promise<{ kind: "text"; text: string } | { kind: "oversized" }> {
    const bytes = await this.readBlobBytes(blob, maxBytes);
    if (bytes === null) return { kind: "oversized" };
    try {
      return { kind: "text", text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
    } catch (error) {
      throw new GitInspectionError("Git output is not valid UTF-8", { cause: error });
    }
  }

  async snapshot(repoPaths: readonly string[] = []): Promise<GitSnapshot> {
    const paths = [...new Set(repoPaths.map((path) => repoPathSchema.parse(path)))];
    const start = await this.#readCheckout();
    const changes = parseStatus(start.status);
    const dirtyPaths = dirtyPathsFor(changes);
    const files: GitSnapshot["files"] = [];
    for (const path of paths) {
      const file = await this.inspectFileAt(start.checkout.head, path);
      const pathDirty = dirtyPaths.some((dirtyPath) => dirtyPath === path || path.startsWith(`${dirtyPath}/`));
      files.push({ ...file, pathDirty });
    }
    const end = await this.#readCheckout();
    if (
      start.checkout.head !== end.checkout.head ||
      start.checkout.branch !== end.checkout.branch ||
      start.status !== end.status
    ) {
      throw new GitInspectionError("Git checkout changed during snapshot");
    }
    return { checkout: start.checkout, changes, dirtyPaths, files };
  }

  async inspectContributionRange(
    base: string, tip: string, repoPaths: readonly string[],
  ): Promise<ContributionEditObservation> {
    const baseHead = gitObjectIdSchema.parse(base);
    const head = gitObjectIdSchema.parse(tip);
    const scope = new Set(repoPaths.map((path) => repoPathSchema.parse(path)));
    const observation: ContributionEditObservation = {
      checkout: { head: null, worktreeState: "unknown" },
      commitCount: null, changedPaths: [], reason: "RANGE_UNAVAILABLE",
    };
    try {
      const start = await this.#readCheckout();
      observation.checkout = start.checkout;
      const ancestry = await this.compare(baseHead, head);
      if (ancestry === "same") return { ...observation, commitCount: 0, reason: "RANGE_EMPTY" };
      if (ancestry === "target-not-descendant") return { ...observation, reason: "RANGE_NOT_LINEAR" };
      if (ancestry !== "descendant") return observation;

      const log = await requireGit(this.root, [
        "log", "--topo-order", "--no-color", "--no-notes", "--no-show-signature",
        "-z", "--format=%H%x00%P%x00%an%x00%ae", `${baseHead}..${head}`, "--",
      ]);
      const fields = log.slice(0, -1).split("\0");
      if (!log.endsWith("\0") || fields.length % 4 !== 0) return observation;
      observation.commitCount = fields.length / 4;
      const commits: Array<{ commit: string; parent: string }> = [];
      const authors = new Set<string>();
      let expected = head;
      for (let index = 0; index < fields.length; index += 4) {
        const [commit, parent, author, email] = fields.slice(index, index + 4);
        if (commit !== expected || !parent || !gitObjectIdSchema.safeParse(parent).success) {
          return { ...observation, reason: "RANGE_NOT_LINEAR" };
        }
        commits.push({ commit, parent });
        authors.add(JSON.stringify([author, email]));
        expected = parent;
      }
      if (expected !== baseHead) return observation;

      const changed = new Set<string>();
      for (const { commit, parent } of commits) {
        const names = await requireGit(this.root, [
          "diff-tree", "-r", "--no-commit-id", "--no-ext-diff", "--no-renames", "--ignore-submodules=none",
          "--name-only", "-z", parent, commit, "--",
        ]);
        for (const name of parsePathNames(names)) changed.add(name);
      }
      observation.changedPaths = [...changed].sort();
      const end = await this.#readCheckout();
      observation.checkout = end.checkout;
      if (start.checkout.head !== head || end.checkout.head !== head ||
          start.checkout.branch !== end.checkout.branch || start.status !== end.status) {
        return { ...observation, reason: "CHECKOUT_CHANGED" };
      }
      if (end.checkout.worktreeState !== "clean") return { ...observation, reason: "CHECKOUT_DIRTY" };
      if (authors.size !== 1) return { ...observation, reason: "RANGE_MIXED_AUTHORS" };
      if (changed.size === 0) return { ...observation, reason: "RANGE_EMPTY" };
      if (scope.size !== changed.size || [...changed].some((path) => !scope.has(path))) {
        return { ...observation, reason: "PATH_SCOPE_MISMATCH" };
      }
      return { ...observation, reason: "RANGE_CONFIRMED" };
    } catch (error) {
      if (error instanceof GitInspectionError) return observation;
      throw error;
    }
  }

  /** List paths present only at the receiving endpoint, including rename destinations. */
  async inspectNewPaths(base: string, target: string): Promise<string[]> {
    return diffPaths(this.root, base, target, ["--diff-filter=A"]);
  }

  /** List literal paths changed between the committed trees, treating renames as delete and add. */
  async inspectChangedPaths(base: string, target: string): Promise<string[]> {
    return diffPaths(this.root, base, target, []);
  }

  async compare(sourceHead: string, targetHead: string): Promise<Ancestry> {
    gitObjectIdSchema.parse(sourceHead);
    gitObjectIdSchema.parse(targetHead);
    const source = await readGit(this.root, ["rev-parse", "--verify", "--quiet", `${sourceHead}^{commit}`], 1);
    if (source === null || removeLineEnd(source) !== sourceHead) return "source-unavailable";
    const target = await readGit(this.root, ["rev-parse", "--verify", "--quiet", `${targetHead}^{commit}`], 1);
    if (target === null || removeLineEnd(target) !== targetHead) throw new GitTargetUnavailableError("Target is not a Git commit");
    if (sourceHead === targetHead) return "same";
    const ancestor = await readGit(this.root, ["merge-base", "--is-ancestor", sourceHead, targetHead], 1);
    if (ancestor !== null) return "descendant";
    const shallow = await requireGit(this.root, ["rev-parse", "--is-shallow-repository"]);
    return removeLineEnd(shallow) === "true" ? "history-incomplete" : "target-not-descendant";
  }
}
