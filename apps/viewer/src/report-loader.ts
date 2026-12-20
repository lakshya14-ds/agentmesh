import {
  CLAIM_STATUS_LABELS,
  SCHEMA_VERSION,
  verifyReportSchema, reconciliationReportSchema, MAX_RECONCILIATION_REPORT_BYTES, type ReconciliationReport,
  type ClaimResult,
  type ClaimStatus,
  type ReasonCode,
  type VerifyReport,
} from "@agentmesh/contracts";
import sampleReportRaw from "../../../packages/contracts/fixtures/v1/report.valid.json?raw";

/** Maximum accepted size for imported local JSON reports (2 MiB / 2,097,152 bytes). */
export const MAX_REPORT_BYTES = MAX_RECONCILIATION_REPORT_BYTES;

export const SAMPLE_REPORT_FILENAME = "report.valid.json";

export const CLAIM_STATUS_ORDER: readonly ClaimStatus[] = [
  "applicable",
  "needs-fresh-check",
  "historical-pending",
  "unverified",
] as const;

export type ClaimFilter = "all" | ClaimStatus;

export type ReportOrigin =
  | { kind: "sample"; label: string }
  | { kind: "file"; fileName: string; sizeBytes: number };

export type ReportLoadErrorKind =
  | "oversized"
  | "unreadable"
  | "invalid-json"
  | "unsupported-version"
  | "missing-field"
  | "invalid-schema";

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ReportLoadError {
  kind: ReportLoadErrorKind;
  title: string;
  message: string;
  guidance: string;
  fileName?: string | undefined;
  sizeBytes?: number | undefined;
  issues: ValidationIssue[];
}

export type ReportLoadResult =
  | { ok: true; report: VerifyReport | ReconciliationReport; origin: ReportOrigin }
  | { ok: false; error: ReportLoadError };

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} bytes`;
}

function formatIssuePath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return "(root)";
  let formatted = "";
  for (const segment of path) {
    if (typeof segment === "number") {
      formatted += `[${segment}]`;
    } else if (typeof segment === "symbol") {
      formatted += formatted ? `.${String(segment)}` : String(segment);
    } else {
      formatted += formatted ? `.${segment}` : segment;
    }
  }
  return formatted;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasValueAtPath(root: unknown, path: readonly PropertyKey[]): boolean {
  let current: unknown = root;
  for (const segment of path) {
    if (current === null || typeof current !== "object") {
      return false;
    }
    if (Array.isArray(current)) {
      if (typeof segment !== "number" || segment < 0 || segment >= current.length) {
        return false;
      }
      current = current[segment];
      continue;
    }
    const record = current as Record<PropertyKey, unknown>;
    if (!(segment in record) || record[segment] === undefined) {
      return false;
    }
    current = record[segment];
  }
  return true;
}

function fileContext(origin: ReportOrigin): { fileName?: string; sizeBytes?: number } {
  if (origin.kind === "file") {
    return { fileName: origin.fileName, sizeBytes: origin.sizeBytes };
  }
  return { fileName: SAMPLE_REPORT_FILENAME };
}

function oversizedError(fileName: string | undefined, sizeBytes: number): ReportLoadError {
  return {
    kind: "oversized",
    title: "Report file exceeds the 2 MB limit",
    message: `The selected file is ${formatBytes(sizeBytes)}, which exceeds the ${formatBytes(MAX_REPORT_BYTES)} import limit.`,
    guidance: "The file was not read into memory. Choose a verification or reconciliation report within the import limit.",
    fileName,
    sizeBytes,
    issues: [
      {
        path: "(file)",
        message: `File size ${sizeBytes.toLocaleString()} bytes exceeds maximum ${MAX_REPORT_BYTES.toLocaleString()} bytes.`,
      },
    ],
  };
}

/**
 * Validate unknown JSON with the verification or reconciliation contract.
 * Uses the same path for bundled samples and
 * imported local files. Never returns partial report data.
 */
export function parseReportJson(rawText: string, origin: ReportOrigin): ReportLoadResult {
  const ctx = fileContext(origin);
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > MAX_REPORT_BYTES) {
    return { ok: false, error: oversizedError(ctx.fileName, byteLength) };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Syntax error while parsing JSON.";
    return {
      ok: false,
      error: {
        kind: "invalid-json",
        title: "Invalid JSON file",
        message: "The selected file could not be parsed as valid JSON.",
        guidance: "Verify you selected an exported JSON report (such as `.agentmesh/report.json`), not a Markdown resume packet or truncated output.",
        ...ctx,
        issues: [{ path: "(root)", message: detail }],
      },
    };
  }

  const schema = isPlainObject(parsed) && parsed.kind === "reconciliation-report" ? reconciliationReportSchema : verifyReportSchema;
  const validation = schema.safeParse(parsed, { jitless: true });
  if (validation.success) {
    return { ok: true, report: validation.data, origin };
  }

  const issues: ValidationIssue[] = validation.error.issues.map((issue) => ({
    path: formatIssuePath(issue.path),
    message: issue.message,
  }));

  if (isPlainObject(parsed) && "schemaVersion" in parsed && parsed.schemaVersion !== SCHEMA_VERSION) {
    const found =
      typeof parsed.schemaVersion === "string" ||
      typeof parsed.schemaVersion === "number" ||
      typeof parsed.schemaVersion === "boolean" ||
      parsed.schemaVersion === null
        ? String(parsed.schemaVersion)
        : typeof parsed.schemaVersion;
    return {
      ok: false,
      error: {
        kind: "unsupported-version",
        title: "Unsupported report schema version",
        message: `Found schemaVersion ${found}, but this viewer supports schemaVersion ${SCHEMA_VERSION} only.`,
        guidance: "Preserve the original file for future migration or generate a v1 report with the current AgentMesh CLI.",
        ...ctx,
        issues: [
          {
            path: "schemaVersion",
            message: `Expected literal ${SCHEMA_VERSION}, received ${found}.`,
          },
          ...issues.filter((issue) => issue.path !== "schemaVersion"),
        ],
      },
    };
  }

  const missingIssue = validation.error.issues.find(
    (issue) =>
      issue.code === "invalid_type" &&
      issue.path.length > 0 &&
      !hasValueAtPath(parsed, issue.path),
  );

  if (missingIssue) {
    const missingPath = formatIssuePath(missingIssue.path);
    return {
      ok: false,
      error: {
        kind: "missing-field",
        title: "Missing required report field",
        message: `The report is missing required field "${missingPath}".`,
        guidance: "Regenerate the report with the corresponding AgentMesh verify or reconcile command and import it again.",
        ...ctx,
        issues,
      },
    };
  }

  const firstIssue = issues[0];
  return {
    ok: false,
    error: {
      kind: "invalid-schema",
      title: "Report failed v1 schema validation",
      message: firstIssue
        ? `Invalid value at "${firstIssue.path}": ${firstIssue.message}`
        : "The JSON structure does not match the AgentMesh v1 verify report contract.",
      guidance: "Choose a valid v1 JSON report generated by AgentMesh, or load the bundled sample report to verify the viewer.",
      ...ctx,
      issues,
    },
  };
}

/**
 * Load and validate a user-selected `File`. Enforces the 2 MB size limit
 * before calling `file.text()`.
 */
export async function readReportFile(file: File): Promise<ReportLoadResult> {
  if (file.size > MAX_REPORT_BYTES) {
    return {
      ok: false,
      error: oversizedError(file.name, file.size),
    };
  }

  let text: string;
  try {
    text = await file.text();
  } catch (error) {
    const detail = error instanceof Error ? error.message : "The browser could not read this file.";
    return {
      ok: false,
      error: {
        kind: "unreadable",
        title: "Unable to read selected file",
        message: "The browser could not read the contents of the selected file.",
        guidance: "Confirm the file still exists and is readable on disk, then try selecting it again.",
        fileName: file.name,
        sizeBytes: file.size,
        issues: [{ path: "(file)", message: detail }],
      },
    };
  }

  return parseReportJson(text, {
    kind: "file",
    fileName: file.name,
    sizeBytes: file.size,
  });
}

/**
 * Parse and validate the bundled synthetic sample (`report.valid.json`) using
 * the exact same validation pipeline as imported files.
 */
export function loadBundledSample(): ReportLoadResult {
  return parseReportJson(sampleReportRaw, {
    kind: "sample",
    label: `Bundled sample (${SAMPLE_REPORT_FILENAME})`,
  });
}

export function getStatusCounts(results: readonly ClaimResult[]): Record<ClaimStatus, number> {
  const counts: Record<ClaimStatus, number> = {
    applicable: 0,
    "needs-fresh-check": 0,
    "historical-pending": 0,
    unverified: 0,
  };
  for (const result of results) {
    counts[result.status] += 1;
  }
  return counts;
}

export function filterClaims(
  results: readonly ClaimResult[],
  filter: ClaimFilter,
): ClaimResult[] {
  if (filter === "all") return [...results];
  return results.filter((result) => result.status === filter);
}

export function getFilterLabel(filter: ClaimFilter): string {
  return filter === "all" ? "All" : CLAIM_STATUS_LABELS[filter];
}

export function shortenCommit(head: string, length = 12): string {
  return head.slice(0, length);
}

export function formatUtcTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return `${parsed.toISOString().replace(".000Z", "").replace("Z", "").replace("T", " ")} UTC`;
}

/**
 * Concise plain-English explanation of a verifier reason code, grounded in
 * the report's actual source and receiving checkouts.
 */
export function describeReasonCode(
  reasonCode: ReasonCode,
  checkouts: Pick<VerifyReport, "sourceCheckout" | "targetCheckout">,
): string {
  const sourceShort = shortenCommit(checkouts.sourceCheckout.head);
  const targetShort =
    checkouts.targetCheckout.head === null
      ? "an unknown commit"
      : shortenCommit(checkouts.targetCheckout.head);
  const sourceState = checkouts.sourceCheckout.worktreeState;
  const targetState = checkouts.targetCheckout.worktreeState;

  switch (reasonCode) {
    case "TEST_COMMIT_CHANGED":
      return `The recorded pass belongs to source commit ${sourceShort} (${sourceState}), while the receiving checkout is at ${targetShort} (${targetState}). A test pass does not carry across commits, so run the approved check again on the receiving checkout.`;
    case "CHECKOUT_DIRTY":
      return `The receiving checkout at ${targetShort} has local uncommitted changes (${targetState}). A clean run is required on the receiving checkout before treating this test pass as current.`;
    case "CHECK_CONFIG_CHANGED":
      return "The named check configuration no longer matches the recorded receipt. Rerun the approved check under the current configuration.";
    case "TARGET_NOT_DESCENDANT":
      return `Receiving commit ${targetShort} is earlier than or diverged from source commit ${sourceShort}. Inspect the intended branch and run a fresh check.`;
    case "PATH_CHANGED":
      return "The referenced path in the receiving checkout no longer matches the recorded file evidence. The file may have changed, moved, or been removed.";
    case "FILE_UNCHANGED":
      return `The tracked file matched the same blob and mode between source commit ${sourceShort} and the clean receiving path at ${targetShort}.`;
    case "TEST_PASS_MATCHED":
      return `An accepted passing receipt matches the current clean receiving commit ${targetShort} and named-check configuration.`;
    case "DECLARED_PENDING":
      return "Marked pending by the handoff author. AgentMesh never auto-promotes pending work to complete.";
    case "HISTORY_ONLY":
      return "Recorded as historical context only, not as a current verified result.";
    case "EVIDENCE_MISSING":
      return "No accepted local evidence receipt is linked to this claim, so it remains unverified.";
    case "EVIDENCE_UNSUPPORTED":
      return "The linked artifact is unsupported for deterministic verification in v1 (for example, pasted text or an unverified import).";
    case "EVIDENCE_MISMATCH":
      return "The linked evidence does not match this claim's kind or scope.";
    case "SOURCE_UNAVAILABLE":
      return `Source commit ${sourceShort} is missing from the receiving repository (such as a shallow clone), so continuity cannot be verified.`;
    case "INSPECTION_FAILED":
      return "Git inspection could not complete cleanly on the receiving checkout, leaving this claim unverified.";
    case "NO_VALID_PASS":
      return "The linked check run exited nonzero or did not produce a valid passing receipt.";
    case "SNAPSHOT_CHANGED":
      return "The Git checkout changed while the check was running, so the receipt cannot prove a stable pass.";
  }
}
