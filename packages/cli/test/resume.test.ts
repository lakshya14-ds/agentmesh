import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, expect, test, vi } from "vitest";
import { RESUME_BUDGET_BYTES } from "@agentmesh/ai";
import { verifyReportSchema } from "@agentmesh/contracts";
import { createLimitFixture } from "../../../fixtures/limit-demo.js";
import { runResume } from "../src/resume.js";
import { captureCheckpoint } from "../src/capture.js";
import { GitRepository } from "../src/git.js";
import { InputError, LocalStore } from "../src/store.js";

const runFile = promisify(execFile);
let temp: string | undefined;

async function git(root: string, ...args: string[]) {
  await runFile("git", ["--no-optional-locks", ...args], { cwd: root });
}

function draftFor(testEvidenceId: string) {
  return {
    schemaVersion: 1,
    task: { title: "Resume the limit change", goal: "Finish the limit regression coverage." },
    authoringAgent: "Codex",
    claims: [
      {
        id: "claim-decision",
        kind: "file-unchanged",
        text: "The limit decision is recorded in docs/limits.md.",
        evidenceIds: [],
        paths: ["docs/limits.md"],
      },
      {
        id: "claim-unit-pass",
        kind: "test-passed",
        text: "Unit tests passed on the source checkout.",
        evidenceIds: [testEvidenceId],
        namedCheck: "unit",
      },
      {
        id: "claim-followup",
        kind: "workflow",
        text: "Add a regression test for the upper limit.",
        evidenceIds: [],
        workflowState: "pending",
      },
      {
        id: "claim-manual",
        kind: "assertion",
        text: "The happy path was manually validated.",
        evidenceIds: [],
      },
    ],
    constraints: ["Preserve existing inputs at the boundary."],
    failedAttempts: ["Tried the upper bound first."],
    nextActions: ["Run the approved unit check on the receiving checkout."],
  };
}

async function setupAtB() {
  temp = await mkdtemp(join(tmpdir(), "agentmesh resume "));
  const { root, commitA, commitB } = await createLimitFixture(join(temp, "repo"));
  await git(root, "switch", "--detach", commitA);
  const repo = await GitRepository.open(root);
  const store = new LocalStore(root);
  await store.init();
  const receiptId = "run-unit-a";
  await store.saveEvidence({
    schemaVersion: 1,
    id: receiptId,
    kind: "test-run",
    namedCheck: "unit",
    checkConfigFingerprint: "c".repeat(64),
    startCheckout: { head: commitA, worktreeState: "clean" },
    endCheckout: { head: commitA, worktreeState: "clean" },
    outcome: { status: "passed", exitCode: 0 },
    observedAt: "2026-12-21T04:00:00Z",
    localLogRef: ".agentmesh/logs/run-unit-a.txt",
  });
  const checkpoint = await captureCheckpoint(repo, store, draftFor(receiptId));
  await git(root, "switch", "--detach", commitB);
  return { root, repo, store, checkpoint, commitA, commitB };
}

afterEach(async () => {
  if (temp) await rm(temp, { recursive: true, force: true });
  temp = undefined;
});

test("packet carries all four fixture outcomes with evidence and commits", async () => {
  const { repo, store, checkpoint, commitA, commitB } = await setupAtB();
  const result = await runResume(repo, store, checkpoint.id);
  expect(result.mode).toBe("none");
  expect(result.inspectionFailed).toBe(false);
  expect(result.spilled).toBe(false);
  const reasons = result.report.results.map((item) => item.reasonCode);
  expect(reasons).toEqual(["FILE_UNCHANGED", "TEST_COMMIT_CHANGED", "DECLARED_PENDING", "EVIDENCE_MISSING"]);
  expect(result.markdown).toContain(commitA);
  expect(result.markdown).toContain(commitB);
  expect(result.markdown).toContain("`run-unit-a`");
  expect(result.markdown).toContain("Rerun the approved named check on the receiving checkout.");
  expect(result.markdown).toContain("## Recommended next action");
  expect(result.markdown).toContain("ranking: `none`");
  expect(result.packet.carryForward).toHaveLength(1);
});

test("explicit output honors paths with spaces and protects existing files", async () => {
  const { root, repo, store, checkpoint } = await setupAtB();
  const out = join(root, "packet dir", "RESUME.md");
  await mkdir(join(root, "packet dir"), { recursive: true });
  const first = await runResume(repo, store, checkpoint.id, { out });
  expect(await readFile(out, "utf8")).toBe(first.markdown);
  await expect(runResume(repo, store, checkpoint.id, { out })).rejects.toMatchObject({ code: "EEXIST" });
  expect(await readFile(out, "utf8")).toBe(first.markdown);
});

test("failed paired exports preserve existing files and allow a retry at the same paths", async () => {
  const { repo, store, checkpoint } = await setupAtB();
  const reportOut = join(temp!, "report.json");
  const packetDir = join(temp!, "packet dir");
  const out = join(packetDir, "resume.md");
  const exportBoth = () => runResume(repo, store, checkpoint.id, { out, reportOut });

  await expect(exportBoth()).rejects.toMatchObject({ code: "ENOENT" });
  await expect(readFile(reportOut)).rejects.toMatchObject({ code: "ENOENT" });

  await mkdir(packetDir);
  await writeFile(out, "existing packet");
  await expect(exportBoth()).rejects.toMatchObject({ code: "EEXIST" });
  expect(await readFile(out, "utf8")).toBe("existing packet");
  await expect(readFile(reportOut)).rejects.toMatchObject({ code: "ENOENT" });

  await rm(out);
  const result = await exportBoth();
  expect(await readFile(out, "utf8")).toBe(result.markdown);
  const saved = await readFile(reportOut, "utf8");
  expect(verifyReportSchema.parse(JSON.parse(saved))).toEqual(result.report);
  await expect(exportBoth()).rejects.toMatchObject({ code: "EEXIST" });
  expect(await readFile(reportOut, "utf8")).toBe(saved);
});

test("missing or invalid checkpoints fail without claiming success", async () => {
  const { repo, store } = await setupAtB();
  // A well-formed but absent ID surfaces the store read error, mirroring verify.
  await expect(runResume(repo, store, "no-such-checkpoint")).rejects.toMatchObject({ code: "ENOENT" });
  await writeFile(join(temp!, "repo", ".agentmesh", "checkpoints", "bogus-checkpoint.json"), "{}\n");
  await expect(runResume(repo, store, "bogus-checkpoint")).rejects.toThrow();
  await expect(runResume(repo, store, "not an id!!")).rejects.toThrow();
});

test("partial Git inspection still emits available results", async () => {
  const { root, repo, store, checkpoint } = await setupAtB();
  const indexBefore = await readFile(join(root, ".git", "index"));
  const checkpointsBefore = await readFile(
    join(root, ".agentmesh", "checkpoints", `${checkpoint.id}.json`),
    "utf8",
  );
  // Removing HEAD breaks the snapshot while the repo root still opens, so the
  // verifier keeps workflow and evidence-gap results without a target.
  await rm(join(root, ".git", "HEAD"), { force: true });
  const result = await runResume(repo, store, checkpoint.id);
  expect(result.inspectionFailed).toBe(true);
  expect(result.markdown).toContain("unknown checkout");
  expect(result.markdown).toContain("INSPECTION_FAILED");
  expect(result.markdown).toContain("DECLARED_PENDING");
  expect(result.markdown).toContain("EVIDENCE_MISSING");
  expect(await readFile(join(root, ".git", "index"))).toEqual(indexBefore);
  expect(await readFile(join(root, ".agentmesh", "checkpoints", `${checkpoint.id}.json`), "utf8")).toBe(
    checkpointsBefore,
  );
});

test("resume leaves status, index, sources and stored records intact", async () => {
  const { root, repo, store, checkpoint } = await setupAtB();
  const statusBefore = await runFile("git", ["status", "--porcelain"], { cwd: root }).then(({ stdout }) => stdout);
  const indexBefore = await readFile(join(root, ".git", "index"));
  const checkpointBefore = await readFile(
    join(root, ".agentmesh", "checkpoints", `${checkpoint.id}.json`),
    "utf8",
  );
  await runResume(repo, store, checkpoint.id, { out: join(temp!, "RESUME.md") });
  expect(await runFile("git", ["status", "--porcelain"], { cwd: root }).then(({ stdout }) => stdout)).toBe(statusBefore);
  expect(await readFile(join(root, ".git", "index"))).toEqual(indexBefore);
  expect(await readFile(join(root, ".agentmesh", "checkpoints", `${checkpoint.id}.json`), "utf8")).toBe(checkpointBefore);
});

test("offline resume makes zero provider calls", async () => {
  const { repo, store, checkpoint } = await setupAtB();
  const provider = vi.fn(async () => {
    throw new Error("must not be called");
  });
  const result = await runResume(repo, store, checkpoint.id, { provider });
  expect(result.mode).toBe("none");
  expect(provider).not.toHaveBeenCalled();
});

test("failed ranking falls back to the deterministic packet", async () => {
  const { repo, store, checkpoint } = await setupAtB();
  let calls = 0;
  const result = await runResume(repo, store, checkpoint.id, {
    ai: true,
    provider: async () => {
      calls += 1;
      throw Object.assign(new Error("boom"), { status: 500 });
    },
  });
  expect(calls).toBe(2);
  expect(result.mode).toBe("fallback");
  expect(result.fallbackReason).toBe("transient-failure");
  expect(result.markdown).toContain("ranking: `fallback (transient-failure)`");
  expect(result.markdown).toContain("TEST_COMMIT_CHANGED");
  expect(result.markdown).toContain("Rerun the approved named check on the receiving checkout.");
});

test("empty ranking selections fall back without touching claims", async () => {
  const { repo, store, checkpoint } = await setupAtB();
  const result = await runResume(repo, store, checkpoint.id, {
    ai: true,
    provider: async () => JSON.stringify({ focusOrder: ["unknown-id"], recommendedAction: "unknown-action" }),
  });
  expect(result.mode).toBe("fallback");
  expect(result.fallbackReason).toBe("empty-ranking");
  expect(result.report.results.map((item) => item.claimId)).toEqual([
    "claim-decision",
    "claim-unit-pass",
    "claim-followup",
    "claim-manual",
  ]);
});

test("successful ranking orders known claims and names a known action", async () => {
  const { repo, store, checkpoint } = await setupAtB();
  const result = await runResume(repo, store, checkpoint.id, {
    ai: true,
    provider: async () =>
      JSON.stringify({ focusOrder: ["claim-manual", "claim-unit-pass"], recommendedAction: "v0" }),
  });
  expect(result.mode).toBe("gemini");
  expect(result.markdown).toContain("ranking: `gemini`");
  expect(result.markdown).toContain("## Suggested focus order");
  expect(result.markdown).toContain("`claim-manual`");
  // Verdicts and evidence stay exactly as verified.
  expect(result.markdown).toContain("`TEST_COMMIT_CHANGED`");
  expect(result.markdown).toContain("`run-unit-a`");
});

test("missing key falls back with its category", async () => {
  const { repo, store, checkpoint } = await setupAtB();
  const previous = process.env["GEMINI_API_KEY"];
  delete process.env["GEMINI_API_KEY"];
  try {
    const result = await runResume(repo, store, checkpoint.id, { ai: true });
    expect(result.mode).toBe("fallback");
    expect(result.fallbackReason).toBe("missing-api-key");
    expect(result.markdown).toContain("TEST_COMMIT_CHANGED");
  } finally {
    if (previous !== undefined) process.env["GEMINI_API_KEY"] = previous;
  }
});

test("spillover requires the report file and links the validated one", async () => {
  const { repo, store } = await setupAtB();
  const big = {
    ...draftFor("run-unit-a"),
    claims: Array.from({ length: 60 }, (_, index) => ({
      id: `bulk-${index}`,
      kind: "assertion",
      text: `Bulk narrative ${index} with enough words to consume the Markdown budget quickly.`,
      evidenceIds: [],
    })),
  };
  const bulky = await captureCheckpoint(repo, store, big);
  await expect(runResume(repo, store, bulky.id)).rejects.toBeInstanceOf(InputError);
  const packetDir = join(temp!, "packet folder");
  await mkdir(packetDir);
  const out = join(packetDir, "resume packet.md");
  const reportOut = join(temp!, "full report #1 (é).json");
  const result = await runResume(repo, store, bulky.id, { out, reportOut });
  expect(result.spilled).toBe(true);
  const markdown = await readFile(out, "utf8");
  expect(markdown).toBe(result.markdown);
  expect(Buffer.byteLength(markdown, "utf8")).toBeLessThanOrEqual(RESUME_BUDGET_BYTES);
  const link = markdown.match(/\[Open the full JSON report\]\(<([^>]+)>\)/)?.[1];
  expect(link).toBe("../full%20report%20%231%20(%C3%A9).json");
  const linkedReport = new URL(link!, pathToFileURL(out));
  expect(fileURLToPath(linkedReport)).toBe(reportOut);
  const saved = verifyReportSchema.parse(JSON.parse(await readFile(linkedReport, "utf8")));
  expect(saved.results).toHaveLength(60);
  expect(saved.checkpointId).toBe(bulky.id);
  expect(saved).toEqual(result.report);
  expect(result.markdown).toContain(`${result.omitted.evidenceGaps} evidence gaps`);
});

test("an oversized Unicode header requires a report and produces a bounded stdout packet", { timeout: 20_000 }, async () => {
  const { repo, store } = await setupAtB();
  const draft = draftFor("run-unit-a");
  const goal = "境界🎉".repeat(1500);
  const checkpoint = await captureCheckpoint(repo, store, { ...draft, task: { ...draft.task, goal }, claims: [] });
  await expect(runResume(repo, store, checkpoint.id)).rejects.toThrow("--report-out");

  const reportOut = join(temp!, "full Unicode report.json");
  const { markdown, spilled } = await runResume(repo, store, checkpoint.id, { reportOut });
  expect(spilled).toBe(true);
  expect(markdown).toContain(`Full results: [Open the full JSON report](<${pathToFileURL(reportOut).href}>)`);
  expect(markdown).toContain("Header or ranking details shortened");
  expect(markdown.isWellFormed()).toBe(true);
  expect(Buffer.byteLength(markdown, "utf8")).toBeLessThanOrEqual(RESUME_BUDGET_BYTES);
  const saved = verifyReportSchema.parse(JSON.parse(await readFile(reportOut, "utf8")));
  expect(saved.task.goal).toBe(goal);
});
