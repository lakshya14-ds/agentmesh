import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  CLI_DEFAULTS,
  CLI_EXIT_CODES,
  SCHEMA_VERSION,
  STATUS_BY_REASON,
  checkpointInputSchema,
  checkpointSchema,
  evidenceSchema,
  reasonCodeSchema,
  repoPathSchema,
  resumePacketSchema,
  verifyReportSchema,
} from "../src/index.js";

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../fixtures/v1/${name}.json`, import.meta.url), "utf8"));
}

describe("checkpoint and evidence boundaries", () => {
  test("accepts a persisted checkpoint and its authoring input separately", () => {
    const checkpoint = checkpointSchema.parse(fixture("checkpoint.valid"));
    const { id, createdAt, sourceCheckout, ...input } = checkpoint;
    expect(id).toBe("checkpoint-limit");
    expect(createdAt.endsWith("Z")).toBe(true);
    expect(sourceCheckout.worktreeState).toBe("clean");
    expect(checkpointInputSchema.parse(input).task).toEqual(checkpoint.task);
    expect(checkpointInputSchema.safeParse(checkpoint).success).toBe(false);
  });

  test("keeps drafted claims without evidence and rejects supplied verdicts and duplicate IDs", () => {
    const checkpoint = checkpointSchema.parse(fixture("checkpoint.valid"));
    const claim = checkpoint.claims.find((item) => item.kind === "assertion");
    expect(claim?.evidenceIds).toEqual([]);
    expect(checkpointSchema.safeParse({ ...checkpoint, claims: [{ ...claim, status: "applicable" }] }).success).toBe(false);
    expect(checkpointSchema.safeParse({ ...checkpoint, claims: [claim, claim] }).success).toBe(false);
  });

  test("uses evidence records for files and observed check outcomes", () => {
    const file = evidenceSchema.parse(fixture("evidence.file.valid"));
    const run = evidenceSchema.parse(fixture("evidence.test.valid"));
    expect(file.kind).toBe("file");
    expect(run.kind).toBe("test-run");
    expect(evidenceSchema.safeParse({ ...run, outcome: { status: "passed", exitCode: 1 } }).success).toBe(false);
    expect(evidenceSchema.safeParse({ ...run, outcome: { status: "timed-out", exitCode: null } }).success).toBe(true);
    expect(evidenceSchema.safeParse({ ...file, path: "../limits.md" }).success).toBe(false);
  });

  test.each(["/tmp/limits.md", "C:/limits.md", "C:limits.md", "docs\\limits.md", "docs/../limits.md", "./docs/limits.md", "docs//limits.md"])(
    "rejects nonliteral or nonrelative paths (%s)",
    (path) => expect(repoPathSchema.safeParse(path).success).toBe(false),
  );

  test("accepts literal repo paths with spaces and Unicode", () => {
    expect(repoPathSchema.parse("docs/plan June.md")).toBe("docs/plan June.md");
    expect(repoPathSchema.parse("docs/café.md")).toBe("docs/café.md");
  });
});

describe("v1 consumer contracts", () => {
  test("loads the same golden report with all four results", () => {
    const report = verifyReportSchema.parse(fixture("report.valid"));
    expect(report.results.map((claim) => [claim.status, claim.reasonCode])).toEqual([
      ["applicable", "FILE_UNCHANGED"],
      ["needs-fresh-check", "TEST_COMMIT_CHANGED"],
      ["historical-pending", "DECLARED_PENDING"],
      ["unverified", "EVIDENCE_MISSING"],
    ]);
  });

  test("represents missing evidence as a valid unverified result", () => {
    const report = verifyReportSchema.parse(fixture("report.missing-evidence"));
    expect(report.results[0]).toMatchObject({ supportingEvidenceIds: [], status: "unverified" });
  });

  test.each(["report.invalid-version", "report.malformed"])("rejects %s", (name) => {
    expect(verifyReportSchema.safeParse(fixture(name)).success).toBe(false);
  });

  test("rejects unsupported reason codes, status mismatches, and applicable results without evidence", () => {
    const report = verifyReportSchema.parse(fixture("report.valid"));
    const first = report.results[0];
    for (const update of [
      { reasonCode: "UNKNOWN_CODE" },
      { reasonCode: "EVIDENCE_MISSING" },
      { reasonCode: "TEST_PASS_MATCHED" },
      { supportingEvidenceIds: [] },
    ]) {
      expect(verifyReportSchema.safeParse({ ...report, results: [{ ...first, ...update }] }).success).toBe(false);
    }
    expect(reasonCodeSchema.options).toEqual(Object.keys(STATUS_BY_REASON));
  });

  test("keeps the resume sections aligned with verified statuses", () => {
    const { verifierVersion, providerMode, results, ...base } = verifyReportSchema.parse(fixture("report.valid"));
    expect(verifierVersion).toBe("0.1.0");
    expect(providerMode).toBe("none");
    const packet = {
      ...base,
      carryForward: results.filter((item) => item.status === "applicable"),
      recheck: results.filter((item) => item.status === "needs-fresh-check"),
      pendingOrHistorical: results.filter((item) => item.status === "historical-pending"),
      evidenceGaps: results.filter((item) => item.status === "unverified"),
      constraints: [],
      failedAttempts: [],
      nextActions: [],
    };
    expect(resumePacketSchema.safeParse(packet).success).toBe(true);
    expect(resumePacketSchema.safeParse({ ...packet, carryForward: packet.recheck }).success).toBe(false);
  });

  test("shares the schema version, private-state paths, and CLI exit codes", () => {
    expect(SCHEMA_VERSION).toBe(1);
    expect(CLI_DEFAULTS).toMatchObject({
      stateDirectory: ".agentmesh",
      verifyOutput: "stdout",
      resumeOutput: "stdout",
      aiEnabled: false,
    });
    expect(CLI_EXIT_CODES).toEqual({ success: 0, invalidInput: 2, inspectionOrIo: 3 });
  });
});
