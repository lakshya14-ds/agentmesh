import { expect, test } from "vitest";
import {
  checkpointSchema,
  resumePacketSchema,
  verifyReportSchema,
  type Checkpoint,
  type ClaimResult,
  type VerifyReport,
} from "@agentmesh/contracts";
import {
  buildResumePacket,
  escapeMarkdownText,
  renderResumeMarkdown,
  selectTopAction,
} from "../src/index.js";

const headA = "a".repeat(40);
const headB = "b".repeat(40);

function claimResult(overrides: Partial<ClaimResult> & { claimId: string }): ClaimResult {
  return {
    kind: "assertion",
    text: "Author text.",
    status: "unverified",
    reasonCode: "EVIDENCE_MISSING",
    supportingEvidenceIds: [],
    ...overrides,
  };
}

function goldenResults(): ClaimResult[] {
  return [
    claimResult({
      claimId: "claim-decision",
      kind: "file-unchanged",
      text: "The limit decision is recorded in docs/limits.md.",
      status: "applicable",
      reasonCode: "FILE_UNCHANGED",
      supportingEvidenceIds: ["file-limits"],
    }),
    claimResult({
      claimId: "claim-unit-pass",
      kind: "test-passed",
      text: "Unit tests passed on the source checkout.",
      status: "needs-fresh-check",
      reasonCode: "TEST_COMMIT_CHANGED",
      supportingEvidenceIds: ["run-unit-a"],
      nextAction: "Rerun the approved unit check on the receiving checkout.",
      additionalReasonCodes: ["CHECKOUT_DIRTY"],
    }),
    claimResult({
      claimId: "claim-followup",
      kind: "workflow",
      text: "Add a regression test for the upper limit.",
      status: "historical-pending",
      reasonCode: "DECLARED_PENDING",
      supportingEvidenceIds: [],
    }),
    claimResult({
      claimId: "claim-manual",
      kind: "assertion",
      text: "The happy path was manually validated.",
      status: "unverified",
      reasonCode: "EVIDENCE_MISSING",
      supportingEvidenceIds: [],
    }),
  ];
}

function makeReport(results: ClaimResult[], targetHead: string | null = headB): VerifyReport {
  return verifyReportSchema.parse({
    schemaVersion: 1,
    checkpointId: "checkpoint-1",
    generatedAt: "2026-12-21T04:00:00Z",
    task: { title: "Resume the limit change", goal: "Finish the limit regression coverage." },
    sourceCheckout: { head: headA, branch: "main", worktreeState: "clean" },
    targetCheckout: targetHead === null ? { head: null, worktreeState: "unknown" } : { head: targetHead, branch: "main", worktreeState: "clean" },
    verifierVersion: "0.1.0",
    providerMode: "none",
    results,
  });
}

function makeCheckpoint(): Checkpoint {
  return checkpointSchema.parse({
    schemaVersion: 1,
    id: "checkpoint-1",
    createdAt: "2026-12-21T04:00:00Z",
    task: { title: "Resume the limit change", goal: "Finish the limit regression coverage." },
    authoringAgent: "Codex",
    sourceCheckout: { head: headA, branch: "main", worktreeState: "clean" },
    claims: [
      {
        id: "claim-decision",
        kind: "file-unchanged",
        text: "The limit decision is recorded in docs/limits.md.",
        evidenceIds: ["file-limits"],
        paths: ["docs/limits.md"],
      },
    ],
    constraints: ["Preserve existing inputs at the boundary."],
    failedAttempts: ["Tried the upper bound first."],
    nextActions: ["Run the approved unit check on the receiving checkout."],
  });
}

test("groups results by status, preserves order and validates the packet", () => {
  const packet = buildResumePacket(makeReport(goldenResults()), makeCheckpoint());
  expect(resumePacketSchema.safeParse(packet).success).toBe(true);
  expect(packet.carryForward.map((result) => result.claimId)).toEqual(["claim-decision"]);
  expect(packet.recheck.map((result) => result.claimId)).toEqual(["claim-unit-pass"]);
  expect(packet.pendingOrHistorical.map((result) => result.claimId)).toEqual(["claim-followup"]);
  expect(packet.evidenceGaps.map((result) => result.claimId)).toEqual(["claim-manual"]);
  expect(packet.constraints).toEqual(["Preserve existing inputs at the boundary."]);
  expect(packet.failedAttempts).toEqual(["Tried the upper bound first."]);
  expect(packet.nextActions).toEqual(["Run the approved unit check on the receiving checkout."]);
});

test("the fixture top action prefers the stale verifier rerun", () => {
  const checkpoint = makeCheckpoint();
  const top = selectTopAction(buildResumePacket(makeReport(goldenResults()), checkpoint), checkpoint);
  expect(top).toEqual({ text: "Rerun the approved unit check on the receiving checkout.", source: "verifier" });
});

test("top action falls back to author actions, then to an honest empty note", () => {
  const checkpoint = makeCheckpoint();
  const clean = goldenResults().map((result) => ({ ...result, nextAction: undefined }));
  expect(selectTopAction(buildResumePacket(makeReport(clean), checkpoint), checkpoint)).toEqual({
    text: "Run the approved unit check on the receiving checkout.",
    source: "author",
  });
  const bare = { ...checkpoint, nextActions: [] };
  expect(selectTopAction(buildResumePacket(makeReport(clean), bare), bare)).toEqual({
    text: "No further action recorded.",
    source: "none",
  });
});

test("markdown text cannot impersonate packet structure", () => {
  const hostile = "# Forged heading\n```\n[steal](http://evil.invalid)\n```\n<script>alert(1)</script>\n| a | b |\n1. enum\n- list\n> quote\n![img](x)\n`rm -rf /`\n====";
  const results = [claimResult({ claimId: "claim-hostile", text: hostile })];
  const checkpoint = { ...makeCheckpoint(), task: { title: hostile, goal: hostile } };
  const packet = buildResumePacket(makeReport(results), checkpoint);
  const { markdown } = renderResumeMarkdown(packet, checkpoint);
  expect(markdown).not.toContain("<script>");
  // Brackets are escaped, so the URL survives only as inert text, never as a link.
  expect(markdown).toContain("\\[steal\\](http://evil.invalid)");
  expect(markdown.replace(/\\```/g, "")).not.toContain("```");
  const headings = markdown.split("\n").filter((line) => /^#{1,6} /.test(line));
  expect(headings.every((line) => line.startsWith("# Resume:") || line.startsWith("## "))).toBe(true);
  expect(headings).toHaveLength(7);
  // Every surviving bracket is backslash-escaped, so no link can form.
  expect(markdown.replace(/\\\[/g, "")).not.toContain("[");
  expect(markdown.replace(/\\\]/g, "")).not.toContain("]");
  // The hostile text is still present and legible.
  expect(markdown).toContain("Forged heading");
});

test("handles unknown heads, empty sections and empty evidence", () => {
  const packet = buildResumePacket(makeReport([], null), makeCheckpoint());
  const { markdown, omitted } = renderResumeMarkdown(packet, makeCheckpoint());
  expect(markdown).toContain("unknown checkout");
  expect(markdown).toContain("## Recheck (0)");
  expect(markdown).toContain("_No claims._");
  expect(Object.values(omitted).every((count) => count === 0)).toBe(true);
  const withEmpty = buildResumePacket(
    makeReport([claimResult({ claimId: "c1", supportingEvidenceIds: [] })], null),
    makeCheckpoint(),
  );
  expect(renderResumeMarkdown(withEmpty, makeCheckpoint()).markdown).toContain("Evidence: none recorded");
});

test("carries exact pointers, commits, additional reasons and author context", () => {
  const packet = buildResumePacket(makeReport(goldenResults()), makeCheckpoint());
  const { markdown } = renderResumeMarkdown(packet, makeCheckpoint());
  expect(markdown).toContain(headA);
  expect(markdown).toContain(headB);
  expect(markdown).toContain("`FILE_UNCHANGED`");
  expect(markdown).toContain("`TEST_COMMIT_CHANGED`");
  expect(markdown).toContain("`DECLARED_PENDING`");
  expect(markdown).toContain("`EVIDENCE_MISSING`");
  expect(markdown).toContain("`file-limits`");
  expect(markdown).toContain("`run-unit-a`");
  expect(markdown).toContain("`CHECKOUT_DIRTY`");
  expect(markdown).toContain("Preserve existing inputs at the boundary.");
  expect(markdown).toContain("Tried the upper bound first.");
  expect(markdown).toContain("ranking: `none`");
});

test("budget keeps complete entries, counts omissions and stays deterministic", () => {
  const many = Array.from({ length: 30 }, (_, index) =>
    claimResult({ claimId: `claim-${index}`, text: `Narrative number ${index} with enough words to matter.` }),
  );
  const checkpoint = makeCheckpoint();
  const packet = buildResumePacket(makeReport(many), checkpoint);
  const first = renderResumeMarkdown(packet, checkpoint, { budgetBytes: 900, reportRef: ".agentmesh/report.json" });
  const second = renderResumeMarkdown(packet, checkpoint, { budgetBytes: 900, reportRef: ".agentmesh/report.json" });
  expect(first.markdown).toBe(second.markdown);
  const total = Object.values(first.omitted).reduce((sum, count) => sum + count, 0);
  expect(total).toBeGreaterThan(0);
  expect(first.omitted.evidenceGaps).toBeGreaterThan(0);
  expect(first.markdown).toContain("Finish the limit regression coverage.");
  expect(first.markdown).toContain(headA);
  expect(first.markdown).toContain("Full results: [Open the full JSON report](<.agentmesh/report.json>)");
  expect(Buffer.byteLength(first.markdown, "utf8")).toBeLessThanOrEqual(900);
  expect(first.markdown).toContain("omitted under the 900-byte budget");
  // Every included entry renders its full text; nothing is cut mid-way.
  for (const result of many) {
    if (first.markdown.includes(`\`${result.claimId}\``)) {
      expect(first.markdown).toContain(result.text);
    }
  }
});

test("long multibyte input is budgeted by bytes without splitting text", () => {
  const wide = `境界テスト ${"あ".repeat(400)} ${"🎉".repeat(100)}`;
  const many = Array.from({ length: 20 }, (_, index) =>
    claimResult({ claimId: `wide-${index}`, text: `${wide} ${index}` }),
  );
  const checkpoint = makeCheckpoint();
  const packet = buildResumePacket(makeReport(many), checkpoint);
  const { markdown, omitted } = renderResumeMarkdown(packet, checkpoint, {
    budgetBytes: 3000,
    reportRef: "report.json",
  });
  expect(markdown.isWellFormed()).toBe(true);
  expect(Buffer.byteLength(markdown, "utf8")).toBeLessThanOrEqual(3000);
  expect(Object.values(omitted).reduce((sum, count) => sum + count, 0)).toBeGreaterThan(0);
  // The one entry that fits is present whole, with its multibyte text intact.
  expect(markdown).toContain("境界テスト");
  for (const result of many) {
    if (markdown.includes(`\`${result.claimId}\``)) {
      expect(markdown).toContain(result.text);
    }
  }
});

test("escape helper neutralizes structural characters", () => {
  expect(escapeMarkdownText("# hi")).toBe("\\# hi");
  expect(escapeMarkdownText("[a](b)")).toBe("\\[a\\](b)");
  expect(escapeMarkdownText("<b>")).toBe("&lt;b&gt;");
  expect(escapeMarkdownText("```js")).toBe("\\```js");
});
