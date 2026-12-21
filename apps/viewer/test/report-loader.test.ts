import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_REPORT_BYTES,
  describeReasonCode,
  filterClaims,
  formatUtcTimestamp,
  getStatusCounts,
  loadBundledSample,
  parseReportJson,
  readReportFile,
} from "../src/report-loader.js";

function readFixtureRaw(name: string): string {
  const path = new URL(`../../../packages/contracts/fixtures/v1/${name}.json`, import.meta.url);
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

  it("rejects invalid JSON syntax (e.g. a Markdown resume packet)", () => {
    const result = parseReportJson("# AgentMesh Resume Packet\n- not json\n", {
      kind: "file",
      fileName: "RESUME.md",
      sizeBytes: 40,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("invalid-json");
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
});
