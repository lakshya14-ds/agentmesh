import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { createLimitFixture } from "../../../fixtures/limit-demo.js";
import {
  captureCheck, captureCheckpoint, captureContributionCheck, checkFingerprint, readContributionCheckReceipt,
} from "../src/capture.js";
import { gitInspectionEnvironment } from "../src/git-environment.js";
import { GitRepository } from "../src/git.js";
import { LocalStore } from "../src/store.js";

async function setup() {
  const temp = await mkdtemp(join(tmpdir(), "agentmesh capture "));
  onTestFinished(() => rm(temp, { recursive: true, force: true, maxRetries: 3 }));
  const { root } = await createLimitFixture(join(temp, "repo"));
  const repo = await GitRepository.open(root);
  const store = new LocalStore(root);
  return { temp, root, repo, store, config: join(root, ".agentmesh", "checks.json") };
}

test("initializes concurrently and preserves custom checks and existing checkpoint state", async () => {
  const { repo, store, config } = await setup();
  expect(await repo.permitsLocalState()).toBe(true);
  await Promise.all([store.init(), store.init()]);
  const custom = JSON.stringify({ schemaVersion: 1, checks: { unit: { command: "node", args: ["--test"] } } });
  await writeFile(config, custom);
  const draft = {
    schemaVersion: 1, task: { title: "Task", goal: "Finish it" }, authoringAgent: "Codex",
    claims: [{ id: "decision", kind: "file-unchanged", text: "Decision", evidenceIds: [], paths: ["docs/limits.md"] }],
    constraints: [], failedAttempts: [], nextActions: [],
  };
  const a = await captureCheckpoint(repo, store, draft);
  const b = await captureCheckpoint(repo, store, draft);
  await store.init();
  expect(a.id).not.toBe(b.id);
  expect(await store.readCheckpoint(a.id)).toEqual(a);
  expect(await readFile(config, "utf8")).toBe(custom);
  const [evidenceId] = a.claims[0]?.evidenceIds ?? [];
  expect(await store.readEvidence(evidenceId!)).toMatchObject({ kind: "file", pathDirty: false });
  await expect(store.saveCheckpoint(a)).rejects.toMatchObject({ code: "EEXIST" });
  await expect(captureCheckpoint(repo, store, { ...draft, schemaVersion: 2 })).rejects.toThrow();
});

// Fixture creation and the snapshots for several real subprocesses can take
// longer than five seconds on Windows when test files run in parallel.
test("stores passing, failing, interrupted and dirty observations with local logs", { timeout: 20_000 }, async () => {
  const { root, repo, store, config } = await setup();
  await store.init();
  const checks = {
    unit: { command: "node", args: ["--test", "src/limit.test.mjs"] },
    fail: { command: "node", args: ["-e", "process.exit(7)"] },
    timeout: { command: "node", args: ["-e", "setTimeout(() => {}, 10000)"], timeoutMs: 100 },
    dirty: { command: "node", args: ["-e", "require('node:fs').writeFileSync('local.txt', 'd')"] },
    ...(process.platform === "win32" ? {} : {
      interrupted: { command: "node", args: ["-e", "process.kill(process.pid, 'SIGTERM')"] },
    }),
  };
  await writeFile(config, JSON.stringify({ schemaVersion: 1, checks }));
  const pass = await captureCheck(repo, store, "unit");
  expect(pass.outcome).toEqual({ status: "passed", exitCode: 0 });
  expect(pass.startCheckout).toEqual(pass.endCheckout);
  expect(await store.readEvidence(pass.id)).toEqual(pass);
  expect(await readFile(join(root, pass.localLogRef), "utf8")).toContain("passes through values below the limit");
  expect((await captureCheck(repo, store, "fail")).outcome).toEqual({ status: "failed", exitCode: 7 });
  expect((await captureCheck(repo, store, "timeout")).outcome.status).toBe("timed-out");
  if ("interrupted" in checks) {
    expect((await captureCheck(repo, store, "interrupted")).outcome.status).toBe("interrupted");
  }
  const dirty = await captureCheck(repo, store, "dirty");
  expect(dirty.endCheckout.worktreeState).toBe("dirty");
  await expect(captureCheck(repo, store, "unconfigured")).rejects.toThrow("Unknown named check");
});

test("refuses a guarded check when HEAD moves while its definition loads", async () => {
  const { root, repo, store, config } = await setup();
  await store.init();
  const definition = { command: "node", args: ["-e", "require('node:fs').writeFileSync('.agentmesh/started', '')"], timeoutMs: 30000 };
  await writeFile(config, JSON.stringify({ schemaVersion: 1, checks: { unit: definition } }));
  const guard = { expectHead: (await repo.snapshot()).checkout.head, expectConfig: checkFingerprint(definition) };
  const readChecks = store.checks.bind(store);
  vi.spyOn(store, "checks").mockImplementationOnce(async () => {
    const definitions = await readChecks();
    execFileSync("git", ["switch", "--quiet", "--detach", "HEAD^"], { cwd: root, env: gitInspectionEnvironment(root) });
    return definitions;
  });
  await expect(captureCheck(repo, store, "unit", guard)).rejects.toThrow("TEST_COMMIT_CHANGED");
  await expect(readFile(join(root, ".agentmesh", "started"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readdir(join(root, ".agentmesh", "logs"))).toEqual([]);
  expect(await readdir(join(root, ".agentmesh", "evidence"))).toEqual([]);
});

test("binds the exact emitted runner receipt and rejects another session's identical pass", { timeout: 20_000 }, async () => {
  const { repo, store, config } = await setup();
  await store.init();
  await writeFile(config, JSON.stringify({
    schemaVersion: 1, checks: { unit: { command: "node", args: ["--test", "src/limit.test.mjs"] } },
  }));
  const a = { taskId: "AM25-demo", sessionId: "aaaaaaaa-0000-4000-8000-000000000001" };
  const b = { ...a, sessionId: "bbbbbbbb-0000-4000-8000-000000000001" };
  const [first, second] = await Promise.all([
    captureContributionCheck(repo, store, a, "unit"),
    captureContributionCheck(repo, store, b, "unit"),
  ]);
  expect(first.receiptId).not.toBe(second.receiptId);
  expect(first.outcome).toEqual({ status: "passed", exitCode: 0 });
  expect(second).toMatchObject({
    namedCheck: first.namedCheck, startCheckout: first.startCheckout, endCheckout: first.endCheckout,
    checkConfigFingerprint: first.checkConfigFingerprint, outcome: first.outcome,
  });
  expect(await store.readEvidence(first.receiptId)).toMatchObject({ id: first.receiptId, kind: "test-run" });
  expect(await readContributionCheckReceipt(store, a, first.receiptId)).toEqual(first);
  expect(await readContributionCheckReceipt(store, b, second.receiptId)).toEqual(second);
  await expect(readContributionCheckReceipt(store, b, first.receiptId)).rejects.toThrow("CHECK_SESSION_MISMATCH");
  await expect(readContributionCheckReceipt(store, { ...a, taskId: "other-task" }, first.receiptId))
    .rejects.toThrow("CHECK_SESSION_MISMATCH");

  const ordinary = await captureCheck(repo, store, "unit");
  expect(ordinary.outcome).toEqual(first.outcome);
  expect(await store.readEvidence(ordinary.id)).toEqual(ordinary);
  await expect(readContributionCheckReceipt(store, a, ordinary.id)).rejects.toThrow("CHECK_SESSION_UNBOUND");

  await expect(captureContributionCheck(repo, store, a, "unit", {
    expectHead: "a".repeat(40), expectConfig: first.checkConfigFingerprint,
  })).rejects.toThrow("TEST_COMMIT_CHANGED");
  expect((await store.listEvidenceIds(10)).ids).toHaveLength(3);
});

test("retains bound failure history and requires matching local stored evidence", { timeout: 20_000 }, async () => {
  const { repo, store, root, config } = await setup();
  await store.init();
  await writeFile(config, JSON.stringify({
    schemaVersion: 1, checks: { unit: { command: "node", args: ["-e", "process.exit(7)"] } },
  }));
  const session = { taskId: "AM25-demo", sessionId: "aaaaaaaa-0000-4000-8000-000000000001" };
  const receipt = await captureContributionCheck(repo, store, session, "unit");
  expect(receipt.outcome).toEqual({ status: "failed", exitCode: 7 });
  expect(await readContributionCheckReceipt(store, session, receipt.receiptId)).toEqual(receipt);

  const evidencePath = join(root, ".agentmesh", "evidence", `${receipt.receiptId}.json`);
  const other = await captureCheck(repo, store, "unit");
  await writeFile(evidencePath, JSON.stringify(other));
  await expect(readContributionCheckReceipt(store, session, receipt.receiptId)).rejects.toThrow("CHECK_EVIDENCE_UNAVAILABLE");

  const bindingPath = join(root, ".agentmesh", "contribution-check-bindings", `${receipt.receiptId}.json`);
  await writeFile(bindingPath, JSON.stringify({ ...session, schemaVersion: 1, receiptId: other.id }));
  await expect(readContributionCheckReceipt(store, session, receipt.receiptId)).rejects.toThrow("CHECK_BINDING_INVALID");
});

test("rejects symlink state directories", async () => {
  const { root, store, temp } = await setup();
  const externalState = join(temp, "external-state");
  await mkdir(externalState);
  await symlink(externalState, join(root, ".agentmesh"), process.platform === "win32" ? "junction" : "dir");
  await expect(store.init()).rejects.toThrow("regular directories");
});
