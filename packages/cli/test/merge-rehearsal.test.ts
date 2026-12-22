import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { isMergeRehearsalComplete } from "@agentmesh/contracts";
import { createReconciliationFixture } from "../../../fixtures/reconciliation-demo.js";
import { ScratchGitError, withDisposableCheckout } from "../src/disposable-git.js";
import { GitRepository } from "../src/git.js";
import { mergeRehearsal } from "../src/merge-rehearsal.js";
import { LocalStore, type CheckDefinition } from "../src/store.js";

async function setup(definition: CheckDefinition) {
  const parent = await mkdtemp(join(tmpdir(), "agentmesh rehearsal test "));
  onTestFinished(() => rm(parent, { recursive: true, force: true, maxRetries: 3 }));
  const { worktrees, commits } = await createReconciliationFixture(join(parent, "Seats source"));
  const repo = await GitRepository.open(worktrees.receiving);
  const store = new LocalStore(repo.root);
  vi.spyOn(store, "checks").mockResolvedValue(new Map([["unit", definition]]));
  return { repo, store, options: { left: commits.a, right: commits.b, name: "unit" }, worktrees };
}

test("retains the nonzero combined process on a verified merge and resolves the definition only once",
  { timeout: 45_000 }, async () => {
    const { repo, store, options } = await setup({
      command: "node", args: ["--test", "--test-isolation=none", "src/seat-policy.test.mjs"], timeoutMs: 10_000,
    });
    const receipt = await mergeRehearsal(repo, store, options);
    expect(store.checks).toHaveBeenCalledTimes(1);
    expect(receipt.left.observation.reasonCode).toBe("CHECK_PASSED");
    expect(receipt.right.observation.reasonCode).toBe("CHECK_PASSED");
    expect(receipt.trial).toMatchObject({ outcome: "clean", synthetic: { parents: [options.left, options.right] } });
    expect(receipt.combined).toMatchObject({
      commit: receipt.trial.synthetic!.commit, process: { status: "failed", exitCode: 1 }, reasonCode: "CHECK_NONZERO_EXIT",
    });
    expect(isMergeRehearsalComplete(receipt)).toBe(true);
  });

test("preserves side observations across setup failure, check mutation and owned-directory cleanup failure",
  { timeout: 45_000 }, async () => {
    const { repo, store, options } = await setup({
      command: "node", args: ["-e", "require('node:fs').writeFileSync('src/max-seats.mjs', 'changed')"], timeoutMs: 10_000,
    });
    let calls = 0;
    const withCheckout: typeof withDisposableCheckout = async (root, pin, operation) => {
      calls++;
      if (calls === 1) return { status: "setup-failed", reason: "timeout", cleanup: "not-created" };
      const simulateCleanup = calls === 3;
      return withDisposableCheckout(root, pin, async (scratch) => {
        const value = await operation(scratch);
        if (simulateCleanup) {
          const owned = dirname(scratch.root);
          const moved = join(dirname(owned), `${basename(owned)} moved`);
          await rename(owned, moved);
          onTestFinished(async () => {
            await rm(moved, { recursive: true, force: true, maxRetries: 3 });
            await rm(owned, { recursive: true, force: true, maxRetries: 3 });
          });
          await mkdir(owned);
          await writeFile(join(owned, "replacement"), "keep");
        }
        return value;
      });
    };
    const receipt = await mergeRehearsal(repo, store, options, withCheckout);
    expect(calls).toBe(3);
    expect(receipt.left).toMatchObject({
      scratch: { status: "setup-failed", failure: "timeout" }, observation: { reasonCode: "SCRATCH_FAILED", process: null },
    });
    expect(receipt.right.observation).toMatchObject({ reasonCode: "CHECKOUT_CHANGED", process: { status: "passed", exitCode: 0 } });
    expect(receipt.trial).toMatchObject({ outcome: "clean", scratch: { status: "completed", cleanup: "failed" } });
    expect(receipt.combined).toMatchObject({ reasonCode: "CHECKOUT_CHANGED", process: { status: "passed", exitCode: 0 } });
    expect(isMergeRehearsalComplete(receipt)).toBe(false);
  });

test("retains a spawn error distinctly from nonzero exits and from a Git merge failure",
  { timeout: 45_000 }, async () => {
    const { repo, store, options } = await setup({
      command: join(tmpdir(), "missing AM30 executable"), args: [], timeoutMs: 10_000,
    });
    const receipt = await mergeRehearsal(repo, store, options);
    expect(receipt.trial.outcome).toBe("clean");
    for (const observation of [receipt.left.observation, receipt.right.observation, receipt.combined]) {
      expect(observation).toMatchObject({ reasonCode: "CHECK_SPAWN_FAILED", process: { status: "spawn-error", exitCode: null } });
    }
    expect(isMergeRehearsalComplete(receipt)).toBe(false);
  });

test.each(["timeout", "interrupted"] as const)(
  "keeps a Git %s failure visible even when the merge left unmerged index entries", { timeout: 45_000 },
  async (reason) => {
    const { repo, store, options, worktrees } = await setup({ command: "node", args: ["-e", ""], timeoutMs: 10_000 });
    const git = (...args: string[]) => execFileSync("git", [
      "-c", "user.name=AgentMesh Fixture", "-c", "user.email=fixture@agentmesh.invalid", ...args,
    ], { cwd: worktrees.right, encoding: "utf8", timeout: 15_000 }).trim();
    await writeFile(join(worktrees.right, "src", "max-seats.mjs"), "export const maxSeats = 9;\n");
    git("commit", "--no-gpg-sign", "-am", "Competing maximum");
    options.right = git("rev-parse", "HEAD");
    let calls = 0;
    const withCheckout: typeof withDisposableCheckout = (root, pin, operation) => {
      calls++;
      const trial = calls === 3;
      return withDisposableCheckout(root, pin, (scratch) => operation(trial ? {
        ...scratch,
        git: async (args) => {
          if (!args.includes("merge")) return scratch.git(args);
          await expect(scratch.git(args)).rejects.toMatchObject({ cause: { code: 1 } });
          throw new ScratchGitError(reason, new Error("Injected bounded-process failure"));
        },
      } : scratch));
    };
    const receipt = await mergeRehearsal(repo, store, options, withCheckout);
    expect(receipt.trial).toMatchObject({ outcome: "failed", process: { status: reason, exitCode: null }, conflictPaths: ["src/max-seats.mjs"] });
    expect(receipt.trial.reasonCode).toBe(reason === "timeout" ? "MERGE_TIMEOUT" : "MERGE_INTERRUPTED");
    expect(receipt.combined.process).toBeNull();
    expect(receipt.left.observation.reasonCode).toBe("CHECK_PASSED");
    expect(receipt.right.observation.reasonCode).toBe("CHECK_PASSED");
  },
);
