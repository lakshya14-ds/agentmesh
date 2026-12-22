import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_REPORT_BYTES,
  describeContributionRangeReason,
  describeReasonCode,
  filterClaims,
  formatUtcTimestamp,
  getContributionUnknowns,
  getStatusCounts,
  joinContributionChecks,
  loadBundledSample,
  matchVerifierReport,
  parseReportJson,
  readReportFile,
} from "../src/report-loader.js";
import type { ContributionReceipt, ReconciliationReport, VerifyReport } from "@agentmesh/contracts";

function readFixtureRaw(name: string): string {
  const path = new URL(`../../../packages/contracts/fixtures/v1/${name}.json`, import.meta.url);
  return readFileSync(path, "utf8");
}

function readContributionFixtureRaw(): string {
  const path = new URL(
    "../../../packages/contracts/fixtures/contribution/v1/receipt.valid.json",
    import.meta.url,
  );
  return readFileSync(path, "utf8");
}

function readReconciliationFixtureRaw(): string {
  const path = new URL(
    "../../../packages/contracts/fixtures/reconciliation/v1/report.valid.json",
    import.meta.url,
  );
  return readFileSync(path, "utf8");
}

function makeFile(content: string, name: string): File {
  return new File([content], name, { type: "application/json" });
}

describe("report-loader", () => {
  it("loads and validates the bundled synthetic sample through the shared schema", () => {
    const result = loadBundledSample();
    expect(result.ok).toBe(true);
    if (!result.ok || !("results" in result.report)) throw new Error("Expected a verification report");
    expect(result.origin.kind).toBe("sample");
    expect(result.report.results).toHaveLength(4);
    expect(result.report.results.map((r) => r.reasonCode)).toEqual([
      "FILE_UNCHANGED",
      "TEST_COMMIT_CHANGED",
      "DECLARED_PENDING",
      "EVIDENCE_MISSING",
    ]);
  });

  it("accepts report.valid.json and report.missing-evidence.json fixtures", () => {
    const valid = parseReportJson(readFixtureRaw("report.valid"), {
      kind: "file",
      fileName: "report.valid.json",
      sizeBytes: 1000,
    });
    expect(valid.ok).toBe(true);

    const missingEvidence = parseReportJson(readFixtureRaw("report.missing-evidence"), {
      kind: "file",
      fileName: "report.missing-evidence.json",
      sizeBytes: 800,
    });
    expect(missingEvidence.ok).toBe(true);
    if (!missingEvidence.ok || !("results" in missingEvidence.report)) throw new Error("Expected a verification report");
    expect(missingEvidence.report.results).toHaveLength(1);
    expect(missingEvidence.report.results[0]?.status).toBe("unverified");
    expect(missingEvidence.report.results[0]?.supportingEvidenceIds).toEqual([]);
  });

  it("rejects report.invalid-version.json with unsupported-version diagnostic and path", () => {
    const result = parseReportJson(readFixtureRaw("report.invalid-version"), {
      kind: "file",
      fileName: "report.invalid-version.json",
      sizeBytes: 1000,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("unsupported-version");
    expect(result.error.issues.some((issue) => issue.path === "schemaVersion")).toBe(true);
    expect(result.error.message).toContain("2");
  });

  it("rejects report.malformed.json with field paths", () => {
    const result = parseReportJson(readFixtureRaw("report.malformed"), {
      kind: "file",
      fileName: "report.malformed.json",
      sizeBytes: 900,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("invalid-schema");
    const paths = result.error.issues.map((issue) => issue.path);
    expect(paths.some((path) => path.includes("targetCheckout.head") || path.includes("results[0]"))).toBe(true);
  });

  it("rejects missing required fields with missing-field kind and exact path", () => {
    const parsed = JSON.parse(readFixtureRaw("report.valid")) as Record<string, unknown>;
    delete parsed.checkpointId;
    const result = parseReportJson(JSON.stringify(parsed), {
      kind: "file",
      fileName: "missing-id.json",
      sizeBytes: 900,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("missing-field");
    expect(result.error.issues.some((issue) => issue.path === "checkpointId")).toBe(true);
  });

  it("rejects invalid JSON syntax (e.g. a Markdown resume packet) without raw Markdown backticks", () => {
    const result = parseReportJson("# AgentMesh Resume Packet\n- not json\n", {
      kind: "file",
      fileName: "RESUME.md",
      sizeBytes: 40,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("invalid-json");
    expect(result.error.guidance).not.toContain("`");
  });

  it("rejects unsupported CLI-only report kinds with a dedicated diagnostic", () => {
    const result = parseReportJson(JSON.stringify({ kind: "review-delta-report", schemaVersion: 1 }), {
      kind: "file",
      fileName: "compare.json",
      sizeBytes: 50,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("invalid-schema");
    expect(result.error.title).toBe("Unsupported report kind");
    expect(result.error.message).toContain("review-delta-report");
    expect(result.error.guidance).toContain("AM-26 through AM-30");
    expect(result.error.issues).toEqual([
      { path: "kind", message: 'Unsupported report kind "review-delta-report".' },
    ]);
  });

  it("enforces the 2 MB size cap before calling file.text()", async () => {
    const textSpy = vi.fn(() => Promise.resolve("{}"));
    const oversizedFile = {
      name: "huge-report.json",
      size: MAX_REPORT_BYTES + 1,
      text: textSpy,
    } as unknown as File;

    const result = await readReportFile(oversizedFile);
    expect(result.ok).toBe(false);
    expect(textSpy).not.toHaveBeenCalled();
    if (result.ok) return;
    expect(result.error.kind).toBe("oversized");
  });

  it("allows files at the exact 2 MB boundary through the size check", async () => {
    const base = readFixtureRaw("report.valid");
    const padded = base + " ".repeat(MAX_REPORT_BYTES - new TextEncoder().encode(base).byteLength);
    expect(new TextEncoder().encode(padded).byteLength).toBe(MAX_REPORT_BYTES);
    const result = await readReportFile(makeFile(padded, "exact-2mb.json"));
    expect(result.ok).toBe(true);
  });

  it("rejects multi-byte UTF-8 payloads over 2 MB even when JS string length is smaller", () => {
    const multiByte = "🎉".repeat(600_000);
    expect(multiByte.length).toBeLessThan(MAX_REPORT_BYTES);
    const result = parseReportJson(multiByte, {
      kind: "file",
      fileName: "multibyte.json",
      sizeBytes: multiByte.length,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("oversized");
  });

  it("returns unreadable error when file.text() rejects", async () => {
    const unreadable = {
      name: "locked.json",
      size: 128,
      text: () => Promise.reject(new Error("Permission denied")),
    } as unknown as File;
    const result = await readReportFile(unreadable);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("unreadable");
    expect(result.error.issues[0]?.message).toContain("Permission denied");
  });

  it("accepts a valid report with unknown target checkout and absent branch name", () => {
    const parsed = JSON.parse(readFixtureRaw("report.valid")) as Record<string, unknown>;
    const source = { ...(parsed.sourceCheckout as Record<string, unknown>) };
    delete source.branch;
    parsed.sourceCheckout = source;
    parsed.targetCheckout = { head: null, worktreeState: "unknown" };
    const result = parseReportJson(JSON.stringify(parsed), {
      kind: "file",
      fileName: "unknown-target.json",
      sizeBytes: 900,
    });
    expect(result.ok).toBe(true);
    if (!result.ok || !("results" in result.report)) throw new Error("Expected a verification report");
    expect(result.report.targetCheckout.head).toBeNull();
    expect(result.report.targetCheckout.worktreeState).toBe("unknown");
    expect(result.report.sourceCheckout.branch).toBeUndefined();
  });

  it("counts and filters claims while preserving original report order", () => {
    const loaded = loadBundledSample();
    expect(loaded.ok).toBe(true);
    if (!loaded.ok || !("results" in loaded.report)) throw new Error("Expected a verification report");
    const counts = getStatusCounts(loaded.report.results);
    expect(counts).toEqual({
      applicable: 1,
      "needs-fresh-check": 1,
      "historical-pending": 1,
      unverified: 1,
    });
    expect(filterClaims(loaded.report.results, "all").map((r) => r.claimId)).toEqual([
      "claim-decision",
      "claim-unit-pass",
      "claim-followup",
      "claim-manual",
    ]);
    expect(filterClaims(loaded.report.results, "needs-fresh-check").map((r) => r.claimId)).toEqual([
      "claim-unit-pass",
    ]);
  });

  it("formats UTC timestamps without duplicate Z suffix", () => {
    expect(formatUtcTimestamp("2026-12-21T04:00:00Z")).toBe("2026-12-21 04:00:00 UTC");
    expect(formatUtcTimestamp("2026-12-19T17:05:03.493Z")).toBe("2026-12-19 17:05:03.493 UTC");
  });

  it("explains TEST_COMMIT_CHANGED using the report's actual source and receiving checkouts", () => {
    const explanation = describeReasonCode("TEST_COMMIT_CHANGED", {
      sourceCheckout: { head: "e431472c6ab99e462e913b201194c34d428ee395", worktreeState: "clean" },
      targetCheckout: { head: "e3b585a3fc1096213d47f839a9576d5116b28d85", worktreeState: "clean" },
    });
    expect(explanation).toContain("e431472c6ab9");
    expect(explanation).toContain("e3b585a3fc10");
    expect(explanation).toContain("does not carry across commits");

    const unknownTarget = describeReasonCode("TEST_COMMIT_CHANGED", {
      sourceCheckout: { head: "e431472c6ab99e462e913b201194c34d428ee395", worktreeState: "clean" },
      targetCheckout: { head: null, worktreeState: "unknown" },
    });
    expect(unknownTarget).toContain("e431472c6ab9");
    expect(unknownTarget).toContain("an unknown commit");

    expect(
      describeReasonCode("CHECKOUT_DIRTY", {
        sourceCheckout: { head: "e431472c6ab99e462e913b201194c34d428ee395", worktreeState: "clean" },
        targetCheckout: { head: "e3b585a3fc1096213d47f839a9576d5116b28d85", worktreeState: "dirty" },
      }),
    ).toContain("local uncommitted changes");
  });

  it("loads and validates all three formats: verify, reconciliation, and contribution receipt", () => {
    const verify = parseReportJson(readFixtureRaw("report.valid"), {
      kind: "file",
      fileName: "verify.json",
      sizeBytes: 1000,
    });
    expect(verify.ok).toBe(true);
    if (verify.ok) expect("kind" in verify.report).toBe(false);

    const recon = parseReportJson(readReconciliationFixtureRaw(), {
      kind: "file",
      fileName: "reconcile.json",
      sizeBytes: 1200,
    });
    expect(recon.ok).toBe(true);
    if (recon.ok) expect("kind" in recon.report && recon.report.kind).toBe("reconciliation-report");

    const receipt = parseReportJson(readContributionFixtureRaw(), {
      kind: "file",
      fileName: "receipt.valid.json",
      sizeBytes: 1500,
    });
    expect(receipt.ok).toBe(true);
    if (!receipt.ok || !("kind" in receipt.report) || receipt.report.kind !== "contribution-receipt") {
      throw new Error("Expected a contribution receipt");
    }
    const joined = joinContributionChecks(receipt.report);
    const checkRecord = receipt.report.records.find((record) => record.role === "check-run");
    expect(checkRecord).toBeDefined();
    if (checkRecord && checkRecord.role === "check-run") {
      expect(joined.get(checkRecord.receiptId)?.namedCheck).toBe("unit");
      expect(joined.get(checkRecord.receiptId)?.outcome).toEqual({ status: "passed", exitCode: 0 });
    }
  });

  it("enforces the exact 2 MB size boundary on contribution receipts", async () => {
    const base = readContributionFixtureRaw();
    const exact = base + " ".repeat(MAX_REPORT_BYTES - new TextEncoder().encode(base).byteLength);
    expect(new TextEncoder().encode(exact).byteLength).toBe(MAX_REPORT_BYTES);
    expect((await readReportFile(makeFile(exact, "exact-receipt.json"))).ok).toBe(true);

    const over = exact + " ";
    const overResult = parseReportJson(over, {
      kind: "file",
      fileName: "over-receipt.json",
      sizeBytes: over.length,
    });
    expect(overResult.ok).toBe(false);
    if (!overResult.ok) expect(overResult.error.kind).toBe("oversized");
  });

  it("rejects invalid contribution references, unsupported version, unknown fields, and unattested declared edits", () => {
    const base = JSON.parse(readContributionFixtureRaw()) as ContributionReceipt;
    const cases: Array<{ name: string; value: unknown; expectedKind: string; expectedPath: string }> = [
      {
        name: "dangling receiptId",
        value: {
          ...base,
          records: base.records.map((r) =>
            r.role === "check-run" ? { ...r, receiptId: "missing-receipt-id" } : r,
          ),
        },
        expectedKind: "invalid-schema",
        expectedPath: "records[2].receiptId",
      },
      {
        name: "unreferenced checkReceipt",
        value: {
          ...base,
          records: base.records.filter((r) => r.role !== "check-run"),
        },
        expectedKind: "invalid-schema",
        expectedPath: "checkReceipts",
      },
      {
        name: "mismatched sessionId in checkReceipt",
        value: {
          ...base,
          checkReceipts: base.checkReceipts.map((c) => ({
            ...c,
            sessionId: "bbbbbbbb-0000-4000-8000-000000000002",
          })),
        },
        expectedKind: "invalid-schema",
        expectedPath: "checkReceipts[0]",
      },
      {
        name: "duplicate checkpointIds",
        value: { ...base, checkpointIds: ["ckpt-1", "ckpt-1"] },
        expectedKind: "invalid-schema",
        expectedPath: "checkpointIds",
      },
      {
        name: "schemaVersion 2",
        value: { ...base, schemaVersion: 2 },
        expectedKind: "unsupported-version",
        expectedPath: "schemaVersion",
      },
      {
        name: "missing task",
        value: { ...base, task: undefined },
        expectedKind: "missing-field",
        expectedPath: "task",
      },
      {
        name: "unknown verifierVerdict field",
        value: { ...base, verifierVerdict: "applicable" },
        expectedKind: "invalid-schema",
        expectedPath: "(root)",
      },
      {
        name: "declared attribution without single-writer attestation",
        value: {
          ...base,
          records: base.records.map((r) =>
            r.role === "implement" ? { ...r, singleWriterDeclared: false } : r,
          ),
        },
        expectedKind: "invalid-schema",
        expectedPath: "records[0].attribution",
      },
    ];

    for (const testCase of cases) {
      const result = parseReportJson(JSON.stringify(testCase.value), {
        kind: "file",
        fileName: `${testCase.name}.json`,
        sizeBytes: 1000,
      });
      expect(result.ok, testCase.name).toBe(false);
      if (result.ok) continue;
      expect(result.error.kind, testCase.name).toBe(testCase.expectedKind);
      expect(
        result.error.issues.some((issue) => issue.path === testCase.expectedPath),
        `${testCase.name}: expected path ${testCase.expectedPath} in ${JSON.stringify(result.error.issues)}`,
      ).toBe(true);
    }
  });

  it("surfaces Unknown fields and reasons honestly and matches existing verifier reports by receiptId", () => {
    const receipt = JSON.parse(readContributionFixtureRaw()) as ContributionReceipt;

    // Standalone receipt: applicability is Unknown, review boundary noted.
    const standaloneUnknowns = getContributionUnknowns(receipt, null);
    expect(standaloneUnknowns.some((item) => item.field === "current applicability")).toBe(true);
    expect(standaloneUnknowns.some((item) => item.field === "review scope & worktree state")).toBe(true);

    // Mixed author / null commit count / spawn-error / unknown endCheckout.
    const degraded: ContributionReceipt = {
      ...receipt,
      records: [
        {
          ...(receipt.records[0] as Extract<ContributionReceipt["records"][number], { role: "implement" }>),
          singleWriterDeclared: false,
          attribution: "Unknown",
          gitObservation: {
            checkout: { head: null, worktreeState: "unknown" },
            commitCount: null,
            changedPaths: [],
            reason: "RANGE_UNAVAILABLE",
          },
        },
        receipt.records[2]!,
      ],
      checkReceipts: [
        {
          ...receipt.checkReceipts[0]!,
          outcome: { status: "spawn-error", exitCode: null },
          endCheckout: { head: null, worktreeState: "unknown" },
        },
      ],
    };
    const degradedUnknowns = getContributionUnknowns(degraded, null);
    expect(degradedUnknowns.some((item) => item.field === "attribution" && item.reason.includes("RANGE_UNAVAILABLE"))).toBe(true);
    expect(degradedUnknowns.some((item) => item.field === "gitObservation.commitCount")).toBe(true);
    expect(degradedUnknowns.some((item) => item.field === "gitObservation.checkout.head")).toBe(true);
    expect(degradedUnknowns.some((item) => item.field === "gitObservation.changedPaths")).toBe(true);
    expect(degradedUnknowns.some((item) => item.field === "outcome" && item.reason.includes("spawn-error"))).toBe(true);
    expect(degradedUnknowns.some((item) => item.field === "endCheckout")).toBe(true);

    // Match against a VerifyReport citing the receiptId.
    const verifyReport = JSON.parse(readFixtureRaw("report.valid")) as VerifyReport;
    const receiptId = receipt.checkReceipts[0]!.receiptId;
    verifyReport.checkpointId = receipt.checkpointIds[0]!;
    verifyReport.results[1]!.supportingEvidenceIds = [receiptId];
    const verifyMatch = matchVerifierReport(receipt, verifyReport, {
      kind: "file",
      fileName: "verify.json",
      sizeBytes: 500,
    });
    expect(verifyMatch.linkedCheckpointIds).toEqual(["ckpt-fixture-01"]);
    expect(verifyMatch.byReceiptId.get(receiptId)?.claims[0]?.reasonCode).toBe("TEST_COMMIT_CHANGED");
    expect(getContributionUnknowns(receipt, verifyMatch).some((u) => u.field === "current applicability")).toBe(false);

    // Match against a ReconciliationReport receivingAttempt.
    const reconReport = JSON.parse(readReconciliationFixtureRaw()) as ReconciliationReport;
    reconReport.sources.left.checkpointId = receipt.checkpointIds[0]!;
    reconReport.checkGroups[0]!.members[0]!.checkpointId = receipt.checkpointIds[0]!;
    if (reconReport.receivingAttempt && "receipt" in reconReport.receivingAttempt) {
      reconReport.receivingAttempt.receipt.id = receiptId;
    }
    const reconMatch = matchVerifierReport(receipt, reconReport, {
      kind: "file",
      fileName: "reconcile.json",
      sizeBytes: 500,
    });
    expect(reconMatch.byReceiptId.get(receiptId)?.attempt?.reasonCode).toBe("TEST_PASS_MATCHED");

    expect(describeContributionRangeReason("RANGE_MIXED_AUTHORS")).toContain("Multiple distinct Git author identities");
  });
});
