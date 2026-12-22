import {
  CLAIM_STATUS_LABELS,
  CONTRIBUTION_RECEIPT_VERSION,
  MAX_CONTRIBUTION_RECEIPT_BYTES,
  MAX_RECONCILIATION_REPORT_BYTES,
  RECONCILIATION_REPORT_VERSION,
  SCHEMA_VERSION,
  contributionReceiptSchema,
  reconciliationReportSchema,
  verifyReportSchema,
  type ClaimResult,
  type ClaimStatus,
  type ContributionCheckReceipt,
  type ContributionEditObservation,
  type ContributionReceipt,
  type ContributionRecord,
  type ReasonCode,
  type ReconciliationReport,
  type VerifyReport,
} from "@agentmesh/contracts";
import sampleReportRaw from "../../../packages/contracts/fixtures/v1/report.valid.json?raw";

/** Maximum accepted size for imported local JSON reports (2 MiB / 2,097,152 bytes). */
export const MAX_REPORT_BYTES = Math.min(
  MAX_RECONCILIATION_REPORT_BYTES,
  MAX_CONTRIBUTION_RECEIPT_BYTES,
);

export type LoadedReport = VerifyReport | ReconciliationReport | ContributionReceipt;
export type VerifierReport = VerifyReport | ReconciliationReport;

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
  | { ok: true; report: LoadedReport; origin: ReportOrigin }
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
    guidance: "The file was not read into memory. Choose a verification report, reconciliation report, or contribution receipt within the import limit.",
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
 * Validate unknown JSON with the verification report, reconciliation report,
 * or contribution receipt contract. Uses the same path for bundled samples and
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
        guidance: "Verify you selected an exported JSON report (such as .agentmesh/report.json), not a Markdown resume packet or truncated output.",
        ...ctx,
        issues: [{ path: "(root)", message: detail }],
      },
    };
  }

  const parsedKind = isPlainObject(parsed) ? parsed.kind : undefined;
  if (
    typeof parsedKind === "string" &&
    parsedKind !== "reconciliation-report" &&
    parsedKind !== "contribution-receipt"
  ) {
    return {
      ok: false,
      error: {
        kind: "invalid-schema",
        title: "Unsupported report kind",
        message: `Found kind "${parsedKind}", which this viewer does not render.`,
        guidance:
          "This viewer supports v1 verify reports, reconciliation-report, and contribution-receipt JSON files. Inspect AM-26 through AM-30 CLI receipts in their CLI JSON or Markdown output.",
        ...ctx,
        issues: [
          {
            path: "kind",
            message: `Unsupported report kind "${parsedKind}".`,
          },
        ],
      },
    };
  }
  const schema =
    parsedKind === "reconciliation-report"
      ? reconciliationReportSchema
      : parsedKind === "contribution-receipt"
        ? contributionReceiptSchema
        : verifyReportSchema;
  const expectedVersion =
    parsedKind === "reconciliation-report"
      ? RECONCILIATION_REPORT_VERSION
      : parsedKind === "contribution-receipt"
        ? CONTRIBUTION_RECEIPT_VERSION
        : SCHEMA_VERSION;
  const formatLabel =
    parsedKind === "reconciliation-report"
      ? "reconciliation report"
      : parsedKind === "contribution-receipt"
        ? "contribution receipt"
        : "verify report";
  const regenerateHint =
    parsedKind === "contribution-receipt"
      ? "Regenerate the receipt with `agentmesh contribution export` and import it again."
      : "Regenerate the report with the corresponding AgentMesh verify or reconcile command and import it again.";

  const validation = schema.safeParse(parsed, { jitless: true });
  if (validation.success) {
    return { ok: true, report: validation.data, origin };
  }

  const issues: ValidationIssue[] = validation.error.issues.map((issue) => ({
    path: formatIssuePath(issue.path),
    message: issue.message,
  }));

  if (isPlainObject(parsed) && "schemaVersion" in parsed && parsed.schemaVersion !== expectedVersion) {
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
        message: `Found schemaVersion ${found}, but this viewer supports schemaVersion ${expectedVersion} only.`,
        guidance: "Preserve the original file for future migration or generate a v1 report with the current AgentMesh CLI.",
        ...ctx,
        issues: [
          {
            path: "schemaVersion",
            message: `Expected literal ${expectedVersion}, received ${found}.`,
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
        message: `The ${formatLabel} is missing required field "${missingPath}".`,
        guidance: regenerateHint,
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
        : `The JSON structure does not match the AgentMesh v1 ${formatLabel} contract.`,
      guidance: `Choose a valid v1 ${formatLabel} JSON generated by AgentMesh, or load the bundled sample report to verify the viewer.`,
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

export function describeContributionRangeReason(
  reason: ContributionEditObservation["reason"],
): string {
  switch (reason) {
    case "RANGE_CONFIRMED":
      return "Git observed a linear commit range with consistent author metadata on a clean matching checkout and exact repo-relative path scope. Author metadata shows consistency only; it does not identify which tool wrote the edits.";
    case "RANGE_UNAVAILABLE":
      return "Git could not read or confirm the requested commit range or checkout state.";
    case "RANGE_NOT_LINEAR":
      return "The range is not a linear parent chain ending at the declared head (for example, a merge commit, earlier commit, or divergent history).";
    case "RANGE_MIXED_AUTHORS":
      return "Multiple distinct Git author identities appear in the commit range, so edit attribution stays Unknown.";
    case "RANGE_EMPTY":
      return "No commits or no changed files were observed between base and head.";
    case "CHECKOUT_CHANGED":
      return "The selected checkout HEAD, branch, or status did not match the declared head commit or changed during inspection.";
    case "CHECKOUT_DIRTY":
      return "The selected checkout had local uncommitted changes when inspected, so edit attribution stays Unknown.";
    case "PATH_SCOPE_MISMATCH":
      return "The paths Git observed in the commit range do not exactly match the declared repo-relative path scope.";
  }
}

export function joinContributionChecks(
  receipt: ContributionReceipt,
): Map<string, ContributionCheckReceipt> {
  const joined = new Map<string, ContributionCheckReceipt>();
  for (const checkReceipt of receipt.checkReceipts) {
    joined.set(checkReceipt.receiptId, checkReceipt);
  }
  return joined;
}

export interface VerifierClaimMatch {
  sourceKind: "verify" | "reconciliation";
  label: string;
  checkpointId: string;
  checkpointLinked: boolean;
  claimId: string;
  status: ClaimStatus;
  reasonCode: ReasonCode;
  additionalReasonCodes?: readonly ReasonCode[] | undefined;
  targetCheckout: VerifyReport["targetCheckout"];
  nextAction?: string | undefined;
}

export interface VerifierAttemptMatch {
  sourceKind: "reconciliation";
  reasonCode: ReasonCode;
  targetCheckout: ReconciliationReport["targetCheckout"];
  matchedCheckpoints: readonly ("left" | "right")[];
  outcomeStatus?: ContributionCheckReceipt["outcome"]["status"] | undefined;
}

export interface ContributionVerifierMatch {
  reportKind: "verify" | "reconciliation";
  reportOrigin: ReportOrigin;
  targetCheckout: VerifyReport["targetCheckout"];
  linkedCheckpointIds: string[];
  unmatchedReportCheckpointIds: string[];
  byReceiptId: Map<
    string,
    {
      claims: VerifierClaimMatch[];
      attempt?: VerifierAttemptMatch | undefined;
    }
  >;
}

/**
 * Look up existing producer verifier verdicts for each receiptId in a
 * contribution receipt. Never synthesizes or recomputes a claim status.
 */
export function matchVerifierReport(
  receipt: ContributionReceipt,
  verifierReport: VerifierReport,
  reportOrigin: ReportOrigin,
): ContributionVerifierMatch {
  const knownCheckpoints = new Set(receipt.checkpointIds);
  const byReceiptId = new Map<
    string,
    { claims: VerifierClaimMatch[]; attempt?: VerifierAttemptMatch | undefined }
  >();
  for (const check of receipt.checkReceipts) {
    byReceiptId.set(check.receiptId, { claims: [] });
  }

  if ("kind" in verifierReport) {
    const slots = ["left", "right"] as const;
    const matchedCheckpoints: ("left" | "right")[] = [];
    const linkedCheckpointIds: string[] = [];
    const unmatchedReportCheckpointIds: string[] = [];

    for (const slot of slots) {
      const source = verifierReport.sources[slot];
      const isLinked = knownCheckpoints.has(source.checkpointId);
      if (isLinked) {
        matchedCheckpoints.push(slot);
        if (!linkedCheckpointIds.includes(source.checkpointId)) {
          linkedCheckpointIds.push(source.checkpointId);
        }
      } else if (!unmatchedReportCheckpointIds.includes(source.checkpointId)) {
        unmatchedReportCheckpointIds.push(source.checkpointId);
      }

      for (const { result } of source.results) {
        for (const evidenceId of result.supportingEvidenceIds) {
          const entry = byReceiptId.get(evidenceId);
          if (!entry) continue;
          entry.claims.push({
            sourceKind: "reconciliation",
            label: `${slot} source (${source.authoringAgent})`,
            checkpointId: source.checkpointId,
            checkpointLinked: isLinked,
            claimId: result.claimId,
            status: result.status,
            reasonCode: result.reasonCode,
            additionalReasonCodes: result.additionalReasonCodes,
            targetCheckout: verifierReport.targetCheckout,
            nextAction: result.nextAction,
          });
        }
      }
    }

    const attempt = verifierReport.receivingAttempt;
    if (attempt) {
      const attemptId = "receipt" in attempt ? attempt.receipt.id : attempt.receiptId;
      const entry = byReceiptId.get(attemptId);
      if (entry) {
        entry.attempt = {
          sourceKind: "reconciliation",
          reasonCode: attempt.reasonCode,
          targetCheckout: verifierReport.targetCheckout,
          matchedCheckpoints,
          outcomeStatus: "receipt" in attempt ? attempt.receipt.outcome.status : undefined,
        };
      }
    }

    return {
      reportKind: "reconciliation",
      reportOrigin,
      targetCheckout: verifierReport.targetCheckout,
      linkedCheckpointIds,
      unmatchedReportCheckpointIds,
      byReceiptId,
    };
  }

  const isLinked = knownCheckpoints.has(verifierReport.checkpointId);
  for (const result of verifierReport.results) {
    for (const evidenceId of result.supportingEvidenceIds) {
      const entry = byReceiptId.get(evidenceId);
      if (!entry) continue;
      entry.claims.push({
        sourceKind: "verify",
        label: `verify report (${verifierReport.checkpointId})`,
        checkpointId: verifierReport.checkpointId,
        checkpointLinked: isLinked,
        claimId: result.claimId,
        status: result.status,
        reasonCode: result.reasonCode,
        additionalReasonCodes: result.additionalReasonCodes,
        targetCheckout: verifierReport.targetCheckout,
        nextAction: result.nextAction,
      });
    }
  }

  return {
    reportKind: "verify",
    reportOrigin,
    targetCheckout: verifierReport.targetCheckout,
    linkedCheckpointIds: isLinked ? [verifierReport.checkpointId] : [],
    unmatchedReportCheckpointIds: isLinked ? [] : [verifierReport.checkpointId],
    byReceiptId,
  };
}

export interface ContributionUnknownItem {
  recordId?: string | undefined;
  field: string;
  reason: string;
}

export function isRecordUnknown(
  record: ContributionRecord,
  checkMap: Map<string, ContributionCheckReceipt>,
  verifierMatch: ContributionVerifierMatch | null,
): boolean {
  if (record.role === "implement") {
    return (
      record.attribution === "Unknown" ||
      record.gitObservation.commitCount === null ||
      record.gitObservation.checkout.head === null ||
      record.gitObservation.checkout.worktreeState !== "clean"
    );
  }
  if (record.role === "review") {
    return false;
  }
  const check = checkMap.get(record.receiptId);
  if (!check) return true;
  if (
    check.outcome.status !== "passed" ||
    check.endCheckout.head === null ||
    check.endCheckout.worktreeState !== "clean" ||
    check.startCheckout.worktreeState !== "clean" ||
    check.startCheckout.head !== check.endCheckout.head
  ) {
    return true;
  }
  const match = verifierMatch?.byReceiptId.get(record.receiptId);
  return !match || (match.claims.length === 0 && !match.attempt);
}

/**
 * Summarize every Unknown contribution, missing/unobserved field, and
 * unadjudicated applicability state with an explicit reason.
 */
export function getContributionUnknowns(
  receipt: ContributionReceipt,
  verifierMatch: ContributionVerifierMatch | null = null,
): ContributionUnknownItem[] {
  const items: ContributionUnknownItem[] = [];
  const checkMap = joinContributionChecks(receipt);

  if (receipt.records.length === 0) {
    items.push({
      field: "records",
      reason: "No contribution records are present in this receipt.",
    });
  }

  for (const record of receipt.records) {
    if (record.role === "implement") {
      if (record.attribution === "Unknown") {
        const why =
          record.gitObservation.reason === "RANGE_CONFIRMED" && !record.singleWriterDeclared
            ? "Git confirmed the linear range, but the operator did not provide a single-writer declaration (--single-writer)."
            : `${record.gitObservation.reason}: ${describeContributionRangeReason(record.gitObservation.reason)}`;
        items.push({
          recordId: record.id,
          field: "attribution",
          reason: why,
        });
      }
      if (record.gitObservation.commitCount === null) {
        items.push({
          recordId: record.id,
          field: "gitObservation.commitCount",
          reason: `Commit count could not be observed (${record.gitObservation.reason}).`,
        });
      }
      if (record.gitObservation.checkout.head === null) {
        items.push({
          recordId: record.id,
          field: "gitObservation.checkout.head",
          reason: "Checkout HEAD commit could not be read during Git inspection.",
        });
      } else if (!("branch" in record.gitObservation.checkout) || !record.gitObservation.checkout.branch) {
        items.push({
          recordId: record.id,
          field: "gitObservation.checkout.branch",
          reason: "Branch name was not recorded (detached HEAD or unavailable).",
        });
      }
      if (record.gitObservation.changedPaths.length === 0) {
        items.push({
          recordId: record.id,
          field: "gitObservation.changedPaths",
          reason: "No changed repo-relative paths were observed in this range.",
        });
      }
    } else if (record.role === "review") {
      items.push({
        recordId: record.id,
        field: "review scope & worktree state",
        reason: "A review record is an operator-declared action pinned to atHead. It carries no observed code changes, path-level approval, or worktree cleanliness state.",
      });
    } else {
      const check = checkMap.get(record.receiptId);
      if (!check) {
        items.push({
          recordId: record.id,
          field: "checkReceipt",
          reason: `Linked receiptId ${record.receiptId} was not found in checkReceipts.`,
        });
        continue;
      }
      if (check.outcome.status === "spawn-error") {
        items.push({
          recordId: record.id,
          field: "outcome",
          reason: "Attempted invocation failed before the process started (spawn-error; exit code null).",
        });
      } else if (check.outcome.exitCode === null) {
        items.push({
          recordId: record.id,
          field: "outcome.exitCode",
          reason: `Check ended with status "${check.outcome.status}" and no exit code (null).`,
        });
      }
      if (check.endCheckout.head === null || check.endCheckout.worktreeState === "unknown") {
        items.push({
          recordId: record.id,
          field: "endCheckout",
          reason: "Post-check Git snapshot was unreadable or unknown.",
        });
      }
      if (check.startCheckout.head !== check.endCheckout.head) {
        items.push({
          recordId: record.id,
          field: "snapshot continuity",
          reason: "HEAD changed between check start and check end.",
        });
      }
      if (!verifierMatch) {
        items.push({
          recordId: record.id,
          field: "current applicability",
          reason: "Not included in a standalone contribution receipt. A historical check outcome does not prove applicability on the current checkout without an existing verify or reconcile report.",
        });
      } else {
        const match = verifierMatch.byReceiptId.get(record.receiptId);
        if (!match || (match.claims.length === 0 && !match.attempt)) {
          items.push({
            recordId: record.id,
            field: "current applicability",
            reason: `Attached ${verifierMatch.reportKind} report does not reference receiptId ${record.receiptId}.`,
          });
        } else if (
          match.claims.length > 0 &&
          match.claims.every((claim) => !claim.checkpointLinked) &&
          !match.attempt
        ) {
          items.push({
            recordId: record.id,
            field: "checkpoint linkage",
            reason: `Attached ${verifierMatch.reportKind} report matched receiptId ${record.receiptId}, but its checkpointId is not listed in this receipt's checkpointIds.`,
          });
        }
      }
    }
  }

  return items;
}
