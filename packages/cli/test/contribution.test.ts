import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, onTestFinished, test } from "vitest";
import { contributionReceiptSchema } from "@agentmesh/contracts";
import { createLimitFixture } from "../../../fixtures/limit-demo.js";
import { captureCheckpoint } from "../src/capture.js";
import { contributionHandlers } from "../src/contribution.js";
import { GitRepository } from "../src/git.js";
import { LocalStore } from "../src/store.js";
import { verifyCheckpoint } from "../src/verify.js";

const runFile = promisify(execFile);

// Automated fixture labels. They mark synthetic test declarations and must not
// be read as evidence that any real agent participated.
const IMPLEMENTER = "fixture-implementer";
const REVIEWER = "fixture-reviewer";
const RUNNER = "fixture-runner";

async function setup() {
  const temp = await mkdtemp(join(tmpdir(), "agentmesh contribution "));
  onTestFinished(() => rm(temp, { recursive: true, force: true, maxRetries: 3 }));
  const { root, commitA, commitB } = await createLimitFixture(join(temp, "repo with spaces"));
  const repo = await GitRepository.open(root);
  const store = new LocalStore(root);
  await store.init();
  await writeFile(
    join(root, ".agentmesh", "checks.json"),
    JSON.stringify({ schemaVersion: 1, checks: { unit: { command: "node", args: ["-e", "process.exit(0)"] } } }),
  );
  return { temp, root, repo, store, commitA, commitB };
}

async function commit(root: string, message: string, author = "AgentMesh Fixture") {
  await runFile(
    "git",
    ["-c", `user.name=${author}`, "-c", "user.email=fixture@agentmesh.invalid", "commit",
      "--allow-empty", "--no-verify", "--no-gpg-sign", "-m", message],
    { cwd: root, windowsHide: true },
  );
  return runFile("git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true }).then(({ stdout }) => stdout.trim());
}

async function exportTo(workspace: { repo: GitRepository; store: LocalStore }, task: string, temp: string, name: string, checkpoint?: string[]) {
  const dir = join(temp, "exports dir");
  await mkdir(dir, { recursive: true });
  const out = join(dir, `${name}.json`);
  const mdOut = join(dir, `${name} #1.md`);
  await contributionHandlers.exportReceipt(workspace, {
    task, out, mdOut, ...(checkpoint === undefined ? {} : { checkpoint }),
  });
  return { out, mdOut };
}

test("records a happy-path session and exports validated JSON plus readable Markdown", { timeout: 30_000 }, async () => {
  const workspace = await setup();
  const { repo, store, root, temp, commitA, commitB } = workspace;
  const task = "AM25-happy";
  const sessionId = await contributionHandlers.begin(workspace, { task, title: "Happy path", goal: "Edit, review and run one check" });
  expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);

  const editId = await contributionHandlers.recordEdit(workspace, {
    task, tool: IMPLEMENTER, role: "implement", base: commitA, head: commitB,
    paths: ["src/limit.mjs"], singleWriter: true,
  });
  const reviewId = await contributionHandlers.recordReview(workspace, {
    task, tool: REVIEWER, role: "review", at: commitB, action: "approved",
  });
  const receipt = await contributionHandlers.runCheck(workspace, {
    task, tool: RUNNER, role: "check-run", name: "unit",
  });
  expect(receipt.outcome).toEqual({ status: "passed", exitCode: 0 });

  const checkpoint = await captureCheckpoint(repo, store, {
    schemaVersion: 1,
    task: { title: "Happy path", goal: "Edit, review and run one check" },
    authoringAgent: IMPLEMENTER,
    claims: [{ id: "unit-pass", kind: "test-passed", text: "Unit check passed", evidenceIds: [receipt.receiptId], namedCheck: "unit" }],
    constraints: [], failedAttempts: [], nextActions: [],
  });

  const { out, mdOut } = await exportTo(workspace, task, temp, "happy", [checkpoint.id]);
  const exported = contributionReceiptSchema.parse(JSON.parse(await readFile(out, "utf8")));
  expect(exported.taskId).toBe(task);
  expect(exported.sessionId).toBe(sessionId);
  expect(exported.records.map(({ role }) => role)).toEqual(["implement", "review", "check-run"]);
  expect(exported.records.map(({ id }) => id)).toEqual(expect.arrayContaining([editId, reviewId]));
  expect(new Set(exported.records.map(({ id }) => id)).size).toBe(3);
  expect(exported.checkReceipts).toHaveLength(1);
  expect(exported.checkReceipts[0]).toMatchObject({ receiptId: receipt.receiptId, namedCheck: "unit" });
  expect(exported.checkpointIds).toEqual([checkpoint.id]);

  const markdown = await readFile(mdOut, "utf8");
  expect(markdown).toContain(IMPLEMENTER);
  expect(markdown).toContain(REVIEWER);
  expect(markdown).toContain("Attribution: fixture-implementer (declared");
  expect(markdown).toContain(receipt.receiptId);
  expect(markdown).toContain(commitA);
  expect(markdown).toContain(commitB);
  expect(markdown).toContain("Git observation (RANGE_CONFIRMED): src/limit.mjs");
  expect(markdown).toContain("Current applicability: Unknown");
  const raw = `${await readFile(out, "utf8")}\n${markdown}`;
  expect(raw).not.toContain(root);
  expect(raw).not.toContain("localLogRef");
  expect(raw).not.toContain('"command"');
});

test("preserves Unknown attribution with the observed Git facts", { timeout: 30_000 }, async () => {
  const workspace = await setup();
  const { root, temp, commitA, commitB } = workspace;

  async function unknownTask(task: string, edit: Record<string, unknown>, dirtyBefore = false) {
    await contributionHandlers.begin(workspace, { task, title: task, goal: "Unknown case" });
    if (dirtyBefore) await writeFile(join(root, "unrelated.txt"), "dirty\n");
    const id = await contributionHandlers.recordEdit(workspace, {
      task, tool: IMPLEMENTER, role: "implement", base: commitA, head: commitB, ...edit,
    } as never);
    if (dirtyBefore) await rm(join(root, "unrelated.txt"));
    const { out, mdOut } = await exportTo(workspace, task, temp, task);
    const exported = contributionReceiptSchema.parse(JSON.parse(await readFile(out, "utf8")));
    const record = exported.records.find(({ id: candidate }) => candidate === id);
    expect(record).toMatchObject({ role: "implement", attribution: "Unknown" });
    const markdown = await readFile(mdOut, "utf8");
    expect(markdown).toContain("Attribution: Unknown");
    return exported;
  }

  // Missing single-writer declaration keeps the confirmed range facts.
  const noWriter = await unknownTask("AM25-unknown-writer", { paths: ["src/limit.mjs"] });
  expect(noWriter.records[0]).toMatchObject({
    role: "implement",
    gitObservation: { reason: "RANGE_CONFIRMED", changedPaths: ["src/limit.mjs"] },
  });

  // Dirty checkout, unscoped paths, and an unreadable base each stay Unknown.
  await unknownTask("AM25-unknown-dirty", { paths: ["src/limit.mjs"], singleWriter: true }, true);
  await unknownTask("AM25-unknown-scope", { singleWriter: true });
  const missing = await unknownTask("AM25-unknown-missing", {
    base: "f".repeat(40), paths: ["src/limit.mjs"], singleWriter: true,
  });
  expect(missing.records[0]).toMatchObject({ role: "implement", gitObservation: { reason: "RANGE_UNAVAILABLE" } });

  // Mixed Git author metadata cannot identify the tool.
  await commit(root, "Second writer edit");
  await runFile("git", ["-c", "user.name=Someone Else", "-c", "user.email=other@agentmesh.invalid",
    "commit", "--allow-empty", "--no-verify", "--no-gpg-sign", "-m", "Other author"],
    { cwd: root, windowsHide: true });
  const { stdout } = await runFile("git", ["rev-parse", "HEAD"], { cwd: root, windowsHide: true });
  const mixed = await unknownTask("AM25-unknown-mixed", {
    head: stdout.trim(), paths: ["src/limit.mjs"], singleWriter: true,
  });
  expect(mixed.records[0]).toMatchObject({
    role: "implement", gitObservation: { reason: "RANGE_MIXED_AUTHORS" },
  });
});

test("keeps the recorded pass as history with a stale verdict after the checkout moves", { timeout: 30_000 }, async () => {
  const workspace = await setup();
  const { repo, store, root, temp, commitA, commitB } = workspace;
  const task = "AM25-stale";
  await contributionHandlers.begin(workspace, { task, title: "Stale pass", goal: "Move past a recorded pass" });
  await contributionHandlers.recordEdit(workspace, {
    task, tool: IMPLEMENTER, role: "implement", base: commitA, head: commitB,
    paths: ["src/limit.mjs"], singleWriter: true,
  });
  const receipt = await contributionHandlers.runCheck(workspace, {
    task, tool: RUNNER, role: "check-run", name: "unit",
  });
  const checkpoint = await captureCheckpoint(repo, store, {
    schemaVersion: 1,
    task: { title: "Stale pass", goal: "Move past a recorded pass" },
    authoringAgent: IMPLEMENTER,
    claims: [{ id: "unit-pass", kind: "test-passed", text: "Unit check passed", evidenceIds: [receipt.receiptId], namedCheck: "unit" }],
    constraints: [], failedAttempts: [], nextActions: [],
  });
  await commit(root, "Later checkout");

  const { mdOut } = await exportTo(workspace, task, temp, "stale");
  const markdown = await readFile(mdOut, "utf8");
  expect(markdown).toContain("Current applicability: Unknown");
  expect(markdown).toContain("passed (historical;");
  expect(markdown).toContain(receipt.receiptId);
  expect(markdown).toContain(commitB);

  const { report } = await verifyCheckpoint(repo, store, checkpoint.id);
  expect(report.results).toMatchObject([{ claimId: "unit-pass", status: "needs-fresh-check", reasonCode: "TEST_COMMIT_CHANGED" }]);
});

test("surfaces a receipt from another session instead of exporting it", { timeout: 30_000 }, async () => {
  const workspace = await setup();
  const { repo, temp } = workspace;
  await contributionHandlers.begin(workspace, { task: "AM25-wrong-a", title: "A", goal: "Owns no checks" });
  await contributionHandlers.begin(workspace, { task: "AM25-wrong-b", title: "B", goal: "Owns the check" });
  const receipt = await contributionHandlers.runCheck(workspace, {
    task: "AM25-wrong-b", tool: RUNNER, role: "check-run", name: "unit",
  });
  const { mkdir: makeDir } = await import("node:fs/promises");
  const foreignDir = join(repo.root, ".agentmesh", "contribution-records", "AM25-wrong-a");
  await makeDir(foreignDir, { recursive: true });
  await writeFile(join(foreignDir, "foreign-check.json"), JSON.stringify({
    id: "foreign-check", role: "check-run", tool: RUNNER, declaredBy: "operator",
    recordedAt: new Date().toISOString(), receiptId: receipt.receiptId,
  }));
  const dir = join(temp, "exports dir");
  await makeDir(dir, { recursive: true });
  await expect(contributionHandlers.exportReceipt(workspace, {
    task: "AM25-wrong-a", out: join(dir, "wrong.json"), mdOut: join(dir, "wrong.md"),
  })).rejects.toThrow(`CHECK_RECEIPT_UNEXPORTABLE ${receipt.receiptId}`);
});

test("appends repeated saves without rewriting earlier records", { timeout: 30_000 }, async () => {
  const workspace = await setup();
  const { root, temp, commitA, commitB } = workspace;
  const task = "AM25-repeat";
  await contributionHandlers.begin(workspace, { task, title: "Repeat", goal: "Save twice" });
  const first = await contributionHandlers.recordEdit(workspace, {
    task, tool: IMPLEMENTER, role: "implement", base: commitA, head: commitB,
    paths: ["src/limit.mjs"], singleWriter: true,
  });
  const later = await commit(root, "Follow-up edit");
  const second = await contributionHandlers.recordEdit(workspace, {
    task, tool: IMPLEMENTER, role: "implement", base: commitB, head: later,
    paths: ["src/limit.mjs"], singleWriter: true,
  });
  expect(second).not.toBe(first);
  const { out } = await exportTo(workspace, task, temp, "repeat");
  const exported = contributionReceiptSchema.parse(JSON.parse(await readFile(out, "utf8")));
  expect(exported.records.map(({ id }) => id)).toEqual([first, second]);
});

test("rejects review pins, unknown tasks, and overwrites", { timeout: 30_000 }, async () => {
  const workspace = await setup();
  const { temp, commitA } = workspace;
  await contributionHandlers.begin(workspace, { task: "AM25-guards", title: "Guards", goal: "Reject bad input" });
  await expect(contributionHandlers.recordReview(workspace, {
    task: "AM25-guards", tool: REVIEWER, role: "review", at: commitA, action: "inspected",
  })).rejects.toThrow("REVIEW_CHECKOUT_MISMATCH");
  await expect(contributionHandlers.runCheck(workspace, {
    task: "AM25-missing", tool: RUNNER, role: "check-run", name: "unit",
  })).rejects.toThrow("CONTRIBUTION_UNKNOWN_TASK");
  await expect(contributionHandlers.begin(workspace, { task: "AM25-guards", title: "Again", goal: "Duplicate" }))
    .rejects.toThrow("CONTRIBUTION_SESSION_EXISTS");
  const { out, mdOut } = await exportTo(workspace, "AM25-guards", temp, "guards");
  expect(out).toContain(" ");
  await expect(contributionHandlers.exportReceipt(workspace, { task: "AM25-guards", out, mdOut }))
    .rejects.toThrow(/EEXIST/);
  const newJson = join(temp, "new receipt.json");
  const priorMarkdown = await readFile(mdOut, "utf8");
  await expect(contributionHandlers.exportReceipt(workspace, { task: "AM25-guards", out: newJson, mdOut }))
    .rejects.toThrow(/EEXIST/);
  await expect(readFile(newJson, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(mdOut, "utf8")).toBe(priorMarkdown);
});
