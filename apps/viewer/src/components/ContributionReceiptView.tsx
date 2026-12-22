import { useEffect, useMemo, useRef, useState, type ChangeEvent, type RefObject } from "react";
import {
  CLAIM_STATUS_LABELS,
  type ContributionCheckReceipt,
  type ContributionReceipt,
  type ContributionRecord,
} from "@agentmesh/contracts";
import {
  describeContributionRangeReason,
  formatUtcTimestamp,
  getContributionUnknowns,
  isRecordUnknown,
  joinContributionChecks,
  matchVerifierReport,
  readReportFile,
  shortenCommit,
  type ContributionVerifierMatch,
  type ReportLoadError,
  type ReportOrigin,
  type VerifierReport,
} from "../report-loader";
import { CheckoutCard } from "./CheckoutCard";
import { AlertIcon, ArrowLeftIcon, UploadIcon } from "./Icons";
import { StatusBadge } from "./StatusBadge";

type RoleFilter = "all" | "implement" | "review" | "check-run" | "unknown";

const ROLE_LABELS: Record<ContributionRecord["role"], string> = {
  implement: "Implement",
  review: "Review",
  "check-run": "Check run",
};

const ROLE_BADGE_STYLES: Record<ContributionRecord["role"], string> = {
  implement: "bg-pending-bg text-pending-fg border-pending-border",
  review: "bg-surface-muted text-ink border-border-strong",
  "check-run": "bg-surface-muted text-text-secondary border-border-strong",
};

const OUTCOME_BADGE_STYLES: Record<ContributionCheckReceipt["outcome"]["status"], string> = {
  passed: "bg-applicable-bg text-applicable-fg border-applicable-border",
  failed: "bg-danger-bg text-danger-fg border-danger-border",
  "timed-out": "bg-fresh-bg text-fresh-fg border-fresh-border",
  interrupted: "bg-fresh-bg text-fresh-fg border-fresh-border",
  "spawn-error": "bg-danger-bg text-danger-fg border-danger-border",
};

function matchesRoleFilter(
  record: ContributionRecord,
  filter: RoleFilter,
  checkMap: Map<string, ContributionCheckReceipt>,
  verifierMatch: ContributionVerifierMatch | null,
): boolean {
  if (filter === "all") return true;
  if (filter === "unknown") return isRecordUnknown(record, checkMap, verifierMatch);
  return record.role === filter;
}

function getVerifierSummaryLabel(
  receiptId: string,
  verifierMatch: ContributionVerifierMatch | null,
): { text: string; tone: "unknown" | "matched" } {
  if (!verifierMatch) {
    return { text: "Applicability Unknown", tone: "unknown" };
  }
  const match = verifierMatch.byReceiptId.get(receiptId);
  const claims = match?.claims ?? [];
  if (claims.length > 0) {
    const distinctStatuses = new Set(claims.map((claim) => claim.status));
    if (distinctStatuses.size === 1) {
      const status = claims[0]!.status;
      return {
        text:
          claims.length > 1
            ? `Verifier: ${CLAIM_STATUS_LABELS[status]} (${claims.length})`
            : `Verifier: ${CLAIM_STATUS_LABELS[status]}`,
        tone: "matched",
      };
    }
    return {
      text: `Verifier: ${claims.length} verdicts (mixed)`,
      tone: "matched",
    };
  }
  if (match?.attempt) {
    return {
      text: `Verifier: ${match.attempt.reasonCode}`,
      tone: "matched",
    };
  }
  return { text: "Applicability Unknown", tone: "unknown" };
}

function RecordDetailPanel({
  record,
  checkReceipt,
  verifierMatch,
  headingRef,
  onBackToList,
}: {
  record: ContributionRecord;
  checkReceipt: ContributionCheckReceipt | undefined;
  verifierMatch: ContributionVerifierMatch | null;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onBackToList: () => void;
}) {
  const receiptMatch =
    record.role === "check-run" ? verifierMatch?.byReceiptId.get(record.receiptId) : undefined;

  return (
    <aside
      id="contribution-detail-panel"
      aria-labelledby="contribution-detail-heading"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onBackToList();
        }
      }}
      className="min-w-0 rounded-xl border border-border-subtle bg-surface p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3.5">
        <div className="min-w-0 space-y-2">
          <button
            type="button"
            onClick={onBackToList}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-muted px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-border-strong hover:bg-surface"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            <span>Back to contributions</span>
          </button>
          <h3
            id="contribution-detail-heading"
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold tracking-tight text-ink focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Contribution details
          </h3>
        </div>
        <span
          className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${ROLE_BADGE_STYLES[record.role]}`}
        >
          {record.role === "review"
            ? `Review action: ${record.reviewAction}`
            : ROLE_LABELS[record.role]}
        </span>
      </div>

      <div className="mt-4 space-y-4">
        {/* 1. Operator declaration (always separate from observed Git / runner data) */}
        <section
          aria-label="Operator declaration"
          className="min-w-0 rounded-lg border border-border-subtle bg-canvas p-3"
        >
          <h4 className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
            Operator declaration
          </h4>
          <dl className="mt-2 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Declared tool
              </dt>
              <dd className="mt-0.5 font-mono font-semibold text-ink wrap-anywhere">
                {record.tool}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Declared role
              </dt>
              <dd className="mt-0.5 font-mono font-medium text-ink">{record.role}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Declared by
              </dt>
              <dd className="mt-0.5 font-mono text-ink">{record.declaredBy}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Recorded at
              </dt>
              <dd className="mt-0.5 font-mono text-ink wrap-anywhere">
                {formatUtcTimestamp(record.recordedAt)}
              </dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Record ID
              </dt>
              <dd className="mt-0.5 font-mono text-ink wrap-anywhere">{record.id}</dd>
            </div>

            {record.role === "implement" && (
              <>
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                    Single-writer attestation
                  </dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {record.singleWriterDeclared ? "Declared (--single-writer)" : "Not declared"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                    Edit attribution
                  </dt>
                  <dd className="mt-0.5">
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                        record.attribution === "declared"
                          ? "border-pending-border bg-pending-bg text-pending-fg"
                          : "border-unverified-border bg-unverified-bg text-unverified-fg"
                      }`}
                    >
                      {record.attribution === "declared" ? "declared (operator)" : "Unknown"}
                    </span>
                  </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                    Declared commit range
                  </dt>
                  <dd className="mt-0.5 space-y-1 font-mono text-[11px] text-ink wrap-anywhere">
                    <div>
                      <span className="text-text-muted">base:</span> {record.baseHead}
                    </div>
                    <div>
                      <span className="text-text-muted">head:</span> {record.head}
                    </div>
                  </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                    Declared repo-relative paths
                  </dt>
                  <dd className="mt-1">
                    {record.repoPaths.length > 0 ? (
                      <ul className="flex flex-wrap gap-1.5">
                        {record.repoPaths.map((path) => (
                          <li
                            key={path}
                            className="rounded border border-border-subtle bg-surface px-2 py-0.5 font-mono text-[11px] text-ink wrap-anywhere"
                          >
                            {path}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="italic text-text-muted">None declared.</span>
                    )}
                  </dd>
                </div>
              </>
            )}

            {record.role === "review" && (
              <>
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                    Review action
                  </dt>
                  <dd className="mt-0.5 font-mono font-semibold text-ink">
                    {record.reviewAction}
                  </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                    Reviewed commit (atHead)
                  </dt>
                  <dd className="mt-0.5 font-mono text-[11px] text-ink wrap-anywhere">
                    <span className="mr-2 inline-block rounded border border-border-subtle bg-surface px-1.5 py-0.5 font-semibold">
                      {shortenCommit(record.atHead)}
                    </span>
                    <span className="block pt-1 text-text-muted">{record.atHead}</span>
                  </dd>
                </div>
              </>
            )}

            {record.role === "check-run" && (
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                  Linked check receipt ID
                </dt>
                <dd className="mt-0.5 font-mono text-xs font-semibold text-ink wrap-anywhere">
                  {record.receiptId}
                </dd>
              </div>
            )}
          </dl>
          <p className="mt-2.5 text-[11px] leading-relaxed text-text-muted">
            Git author metadata cannot identify the coding tool; this tool label is an operator declaration.
          </p>
        </section>

        {/* 2. Role-specific observed evidence / boundary */}
        {record.role === "implement" && (
          <GitObservationSection record={record} />
        )}

        {record.role === "review" && (
          <section
            aria-label="Review boundary"
            className="min-w-0 rounded-lg border border-border-strong bg-surface-muted/50 p-3"
          >
            <h4 className="text-[11px] font-semibold tracking-wider text-text-secondary uppercase">
              What this review action records
            </h4>
            <p className="mt-1.5 text-xs leading-relaxed text-ink">
              Recorded as an operator-declared review action (<span className="font-mono font-semibold">{record.reviewAction}</span>) pinned to commit{" "}
              <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px]">
                {shortenCommit(record.atHead)}
              </code>.
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
              A review action carries no observed code changes, no path-level approval, and no worktree cleanliness state.
            </p>
          </section>
        )}

        {record.role === "check-run" && (
          <>
            <HistoricalCheckSection checkReceipt={checkReceipt} receiptId={record.receiptId} />
            <CurrentApplicabilitySection
              receiptId={record.receiptId}
              verifierMatch={verifierMatch}
              receiptMatch={receiptMatch}
            />
          </>
        )}

        <p className="border-t border-border-subtle pt-3 text-[11px] leading-relaxed text-text-muted">
          Imported receipt strings are untrusted data rendered strictly as plain text.
        </p>
      </div>
    </aside>
  );
}

function GitObservationSection({
  record,
}: {
  record: Extract<ContributionRecord, { role: "implement" }>;
}) {
  const { gitObservation, repoPaths } = record;
  const declaredSet = new Set(repoPaths);
  const observedSet = new Set(gitObservation.changedPaths);
  const declaredOnly = repoPaths.filter((path) => !observedSet.has(path));
  const observedOnly = gitObservation.changedPaths.filter((path) => !declaredSet.has(path));
  const hasMismatch = declaredOnly.length > 0 || observedOnly.length > 0;
  const isConfirmed = gitObservation.reason === "RANGE_CONFIRMED";

  return (
    <section
      aria-label="Git observation"
      className={`min-w-0 rounded-lg border p-3 ${
        isConfirmed
          ? "border-applicable-border bg-applicable-bg/25"
          : "border-unverified-border bg-unverified-bg/30"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[11px] font-semibold tracking-wider text-text-secondary uppercase">
          Git observation
        </h4>
        <span
          className={`inline-flex rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
            isConfirmed
              ? "border-applicable-border bg-applicable-bg text-applicable-fg"
              : "border-unverified-border bg-unverified-bg text-unverified-fg"
          }`}
        >
          {gitObservation.reason}
        </span>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-ink">
        {describeContributionRangeReason(gitObservation.reason)}
      </p>

      <dl className="mt-3 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
        <div className="min-w-0 rounded border border-border-subtle bg-surface p-2">
          <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
            Observed commits in range
          </dt>
          <dd className="mt-0.5 font-mono font-semibold text-ink">
            {gitObservation.commitCount === null ? (
              <span className="text-unverified-fg">Unknown (null)</span>
            ) : (
              `${gitObservation.commitCount} ${gitObservation.commitCount === 1 ? "commit" : "commits"}`
            )}
          </dd>
        </div>
        <div className="min-w-0 rounded border border-border-subtle bg-surface p-2">
          <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
            Observed range status
          </dt>
          <dd className="mt-0.5 font-semibold text-ink">
            {isConfirmed ? "Confirmed by Git" : "Not confirmed"}
          </dd>
        </div>
      </dl>

      <div className="mt-3">
        <CheckoutCard label="Observed checkout" checkout={gitObservation.checkout} headingLevel="h5" />
      </div>

      <div className="mt-3 min-w-0">
        <h5 className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
          Git-observed changed paths
        </h5>
        {gitObservation.changedPaths.length > 0 ? (
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {gitObservation.changedPaths.map((path) => (
              <li
                key={path}
                className="rounded border border-border-subtle bg-surface px-2 py-0.5 font-mono text-[11px] text-ink wrap-anywhere"
              >
                {path}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs italic text-text-muted">
            No changed repo-relative paths observed.
          </p>
        )}
      </div>

      {hasMismatch && (
        <div className="mt-3 space-y-2 rounded border border-fresh-border bg-fresh-bg/40 p-2.5 text-xs">
          <p className="font-semibold text-fresh-fg">
            Declared path scope differs from Git-observed paths
          </p>
          {declaredOnly.length > 0 && (
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-text-secondary">Declared only (not observed changed):</p>
              <p className="mt-0.5 font-mono text-[11px] text-ink wrap-anywhere">
                {declaredOnly.join(", ")}
              </p>
            </div>
          )}
          {observedOnly.length > 0 && (
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-text-secondary">Observed only (not in declared scope):</p>
              <p className="mt-0.5 font-mono text-[11px] text-ink wrap-anywhere">
                {observedOnly.join(", ")}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function HistoricalCheckSection({
  checkReceipt,
  receiptId,
}: {
  checkReceipt: ContributionCheckReceipt | undefined;
  receiptId: string;
}) {
  if (!checkReceipt) {
    return (
      <section
        aria-label="Historical check outcome"
        className="min-w-0 rounded-lg border border-danger-border bg-danger-bg p-3 text-xs text-danger-fg"
      >
        <h4 className="text-[11px] font-semibold tracking-wider uppercase">
          Historical check outcome
        </h4>
        <p className="mt-1.5">
          Linked check receipt <code className="font-mono font-semibold">{receiptId}</code> was not found in <code className="font-mono">checkReceipts</code>.
        </p>
      </section>
    );
  }

  const headChanged = checkReceipt.startCheckout.head !== checkReceipt.endCheckout.head;

  return (
    <section
      aria-label="Historical check outcome"
      className="min-w-0 rounded-lg border border-border-subtle bg-surface-muted/45 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[11px] font-semibold tracking-wider text-text-secondary uppercase">
          Historical check outcome
        </h4>
        <span
          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${OUTCOME_BADGE_STYLES[checkReceipt.outcome.status]}`}
        >
          {checkReceipt.outcome.status}
        </span>
      </div>

      <dl className="mt-2.5 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
            Named check
          </dt>
          <dd className="mt-0.5 font-mono font-semibold text-ink wrap-anywhere">
            {checkReceipt.namedCheck}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
            Process exit code
          </dt>
          <dd className="mt-0.5 font-mono text-ink">
            {checkReceipt.outcome.exitCode === null
              ? "None (null)"
              : String(checkReceipt.outcome.exitCode)}
          </dd>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
            Observed at
          </dt>
          <dd className="mt-0.5 font-mono text-ink wrap-anywhere">
            {formatUtcTimestamp(checkReceipt.observedAt)}
          </dd>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
            Joined receipt ID
          </dt>
          <dd className="mt-0.5 font-mono text-[11px] text-ink wrap-anywhere">
            {checkReceipt.receiptId}
          </dd>
        </div>
      </dl>

      {checkReceipt.outcome.status === "spawn-error" && (
        <p className="mt-2 rounded border border-danger-border bg-danger-bg px-2.5 py-1.5 text-[11px] text-danger-fg">
          Attempted invocation — the named check process could not start.
        </p>
      )}
      {headChanged && (
        <p className="mt-2 rounded border border-fresh-border bg-fresh-bg px-2.5 py-1.5 text-[11px] text-fresh-fg">
          Checkout HEAD changed between the start and end of this check run.
        </p>
      )}

      <details className="mt-2.5 text-xs text-text-secondary">
        <summary className="cursor-pointer rounded-sm font-medium text-ink">
          Check config fingerprint
        </summary>
        <code className="mt-1.5 block rounded border border-border-subtle bg-surface px-2 py-1.5 font-mono text-[11px] text-ink wrap-anywhere">
          {checkReceipt.checkConfigFingerprint}
        </code>
      </details>

      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <CheckoutCard label="Run start checkout" checkout={checkReceipt.startCheckout} headingLevel="h5" />
        <CheckoutCard label="Run end checkout" checkout={checkReceipt.endCheckout} headingLevel="h5" />
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
        Historical invocation from the local named runner only. Does not establish current checkout applicability.
      </p>
    </section>
  );
}

function CurrentApplicabilitySection({
  receiptId,
  verifierMatch,
  receiptMatch,
}: {
  receiptId: string;
  verifierMatch: ContributionVerifierMatch | null;
  receiptMatch:
    | ContributionVerifierMatch["byReceiptId"] extends Map<string, infer V>
      ? V | undefined
      : never;
}) {
  const hasClaims = (receiptMatch?.claims.length ?? 0) > 0;
  const hasAttempt = receiptMatch?.attempt !== undefined;

  return (
    <section
      aria-label="Current checkout applicability"
      className="min-w-0 rounded-lg border border-border-strong bg-surface p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[11px] font-semibold tracking-wider text-text-secondary uppercase">
          Current checkout applicability
        </h4>
        {!verifierMatch || (!hasClaims && !hasAttempt) ? (
          <span className="inline-flex rounded-full border border-unverified-border bg-unverified-bg px-2 py-0.5 text-[11px] font-semibold text-unverified-fg">
            Applicability Unknown
          </span>
        ) : null}
      </div>

      {!verifierMatch ? (
        <p className="mt-2 text-xs leading-relaxed text-text-secondary">
          Not included in a standalone contribution receipt. Attach an existing <code className="font-mono">verify</code> or <code className="font-mono">reconcile</code> JSON report above to view current verifier verdicts for this receipt.
        </p>
      ) : !hasClaims && !hasAttempt ? (
        <p className="mt-2 text-xs leading-relaxed text-text-secondary">
          The attached {verifierMatch.reportKind} report does not reference receipt <code className="font-mono">{receiptId}</code>, so current applicability remains Unknown.
        </p>
      ) : (
        <div className="mt-2 space-y-2.5">
          {receiptMatch?.claims.map((claim) => (
            <div
              key={`${claim.sourceKind}:${claim.checkpointId}:${claim.claimId}`}
              className="space-y-1.5 rounded-md border border-border-subtle bg-canvas p-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusBadge status={claim.status} compact />
                <span className="font-mono text-[11px] font-semibold text-text-secondary wrap-anywhere">
                  {claim.reasonCode}
                </span>
              </div>
              <p className="text-[11px] text-text-secondary wrap-anywhere">
                From {claim.label} · Claim <code className="font-mono">{claim.claimId}</code>
              </p>
              <p className="text-[11px] text-text-muted wrap-anywhere">
                Receiving checkout:{" "}
                {claim.targetCheckout.head === null
                  ? `unknown (${claim.targetCheckout.worktreeState})`
                  : `${shortenCommit(claim.targetCheckout.head)} (${claim.targetCheckout.worktreeState})`}
              </p>
              {!claim.checkpointLinked && (
                <p className="rounded border border-fresh-border bg-fresh-bg px-2 py-1 text-[11px] text-fresh-fg">
                  Warning: checkpoint <code className="font-mono">{claim.checkpointId}</code> is not listed in this receipt&apos;s <code className="font-mono">checkpointIds</code>.
                </p>
              )}
              {claim.additionalReasonCodes && claim.additionalReasonCodes.length > 0 && (
                <p className="font-mono text-[11px] text-text-muted wrap-anywhere">
                  Additional reasons: {claim.additionalReasonCodes.join(", ")}
                </p>
              )}
              {claim.nextAction && (
                <p className="text-[11px] font-medium text-ink wrap-anywhere">
                  Next action: {claim.nextAction}
                </p>
              )}
            </div>
          ))}
          {receiptMatch?.attempt && (
            <div className="space-y-1 rounded-md border border-border-subtle bg-canvas p-2.5 text-xs">
              <p className="font-semibold text-ink">
                Reconciliation receiving attempt: <span className="font-mono">{receiptMatch.attempt.reasonCode}</span>
              </p>
              <p className="text-[11px] text-text-muted wrap-anywhere">
                Receiving checkout:{" "}
                {receiptMatch.attempt.targetCheckout.head === null
                  ? `unknown (${receiptMatch.attempt.targetCheckout.worktreeState})`
                  : `${shortenCommit(receiptMatch.attempt.targetCheckout.head)} (${receiptMatch.attempt.targetCheckout.worktreeState})`}
              </p>
              {receiptMatch.attempt.matchedCheckpoints.length === 0 && (
                <p className="rounded border border-fresh-border bg-fresh-bg px-2 py-1 text-[11px] text-fresh-fg">
                  Warning: neither source checkpoint in this reconciliation report is listed in this receipt&apos;s <code className="font-mono">checkpointIds</code>.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function ContributionReceiptView({
  receipt,
  onAnnounce,
}: {
  receipt: ContributionReceipt;
  onAnnounce?: (message: string) => void;
}) {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [attachedVerifier, setAttachedVerifier] = useState<{
    report: VerifierReport;
    origin: ReportOrigin;
  } | null>(null);
  const [verifierError, setVerifierError] = useState<ReportLoadError | null>(null);

  const verifierInputRef = useRef<HTMLInputElement | null>(null);
  const verifierSeqRef = useRef(0);
  const detailHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const rowButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocusRef = useRef<{ target: "detail" } | { target: "row"; recordId: string } | null>(
    null,
  );

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    if (pending.target === "detail") {
      detailHeadingRef.current?.focus();
    } else {
      rowButtonRefs.current.get(pending.recordId)?.focus();
    }
  }, [selectedRecordId]);

  const checkMap = useMemo(() => joinContributionChecks(receipt), [receipt]);

  const verifierMatch = useMemo(
    () =>
      attachedVerifier
        ? matchVerifierReport(receipt, attachedVerifier.report, attachedVerifier.origin)
        : null,
    [receipt, attachedVerifier],
  );

  const unknowns = useMemo(
    () => getContributionUnknowns(receipt, verifierMatch),
    [receipt, verifierMatch],
  );

  const filteredRecords = useMemo(
    () =>
      receipt.records.filter((record) =>
        matchesRoleFilter(record, roleFilter, checkMap, verifierMatch),
      ),
    [receipt.records, roleFilter, checkMap, verifierMatch],
  );

  const selectedRecord = useMemo(() => {
    if (!selectedRecordId) return null;
    return filteredRecords.find((item) => item.id === selectedRecordId) ?? null;
  }, [filteredRecords, selectedRecordId]);

  const declaredPairs = useMemo(() => {
    const seen = new Set<string>();
    const pairs: Array<{ tool: string; role: ContributionRecord["role"] }> = [];
    for (const record of receipt.records) {
      const key = `${record.tool}\0${record.role}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ tool: record.tool, role: record.role });
    }
    return pairs;
  }, [receipt.records]);

  const counts = useMemo(() => {
    let implement = 0;
    let review = 0;
    let checkRun = 0;
    let unknown = 0;
    for (const record of receipt.records) {
      if (record.role === "implement") implement += 1;
      else if (record.role === "review") review += 1;
      else checkRun += 1;
      if (isRecordUnknown(record, checkMap, verifierMatch)) unknown += 1;
    }
    return {
      all: receipt.records.length,
      implement,
      review,
      "check-run": checkRun,
      unknown,
    };
  }, [receipt.records, checkMap, verifierMatch]);

  async function handleVerifierFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    const requestId = ++verifierSeqRef.current;
    const result = await readReportFile(file);
    if (requestId !== verifierSeqRef.current) return;

    if (!result.ok) {
      setVerifierError(result.error);
      onAnnounce?.(`${result.error.title}. ${result.error.message}`);
      return;
    }
    if ("kind" in result.report && result.report.kind === "contribution-receipt") {
      const error: ReportLoadError = {
        kind: "invalid-schema",
        title: "Expected a verify or reconciliation report",
        message: "Contribution receipts do not contain current checkout verdicts.",
        guidance: "Select a v1 verify report or AM-17 reconciliation report JSON file to link current applicability.",
        fileName: file.name,
        sizeBytes: file.size,
        issues: [{ path: "kind", message: 'Received "contribution-receipt".' }],
      };
      setVerifierError(error);
      onAnnounce?.(`${error.title}. ${error.message}`);
      return;
    }

    const report = result.report;
    setVerifierError(null);
    setAttachedVerifier({ report, origin: result.origin });
    onAnnounce?.(
      `Attached ${"kind" in report ? "reconciliation" : "verify"} report ${file.name}.`,
    );
  }

  function handleClearVerifier() {
    verifierSeqRef.current += 1;
    setAttachedVerifier(null);
    setVerifierError(null);
    onAnnounce?.("Detached verifier report. Current applicability is now Unknown.");
  }

  function handleFilterChange(next: RoleFilter) {
    setRoleFilter(next);
    const nextList = receipt.records.filter((record) =>
      matchesRoleFilter(record, next, checkMap, verifierMatch),
    );
    if (selectedRecordId && !nextList.some((record) => record.id === selectedRecordId)) {
      setSelectedRecordId(null);
    }
    const label =
      next === "all"
        ? "All"
        : next === "unknown"
          ? "Needs review / Unknown"
          : ROLE_LABELS[next];
    onAnnounce?.(
      `Showing ${nextList.length} of ${receipt.records.length} contribution records for filter ${label}.`,
    );
  }

  function handleSelectRecord(recordId: string) {
    pendingFocusRef.current = { target: "detail" };
    if (selectedRecordId === recordId) {
      pendingFocusRef.current = null;
      detailHeadingRef.current?.focus();
      return;
    }
    setSelectedRecordId(recordId);
  }

  function handleBackToList() {
    const previousId = selectedRecordId;
    if (previousId) {
      pendingFocusRef.current = { target: "row", recordId: previousId };
    }
    setSelectedRecordId(null);
  }

  function setRowRef(recordId: string, element: HTMLButtonElement | null) {
    if (element) {
      rowButtonRefs.current.set(recordId, element);
    } else {
      rowButtonRefs.current.delete(recordId);
    }
  }

  const filterButtons: Array<{ value: RoleFilter; label: string; count: number }> = [
    { value: "all", label: "All", count: counts.all },
    { value: "implement", label: "Implement", count: counts.implement },
    { value: "review", label: "Review", count: counts.review },
    { value: "check-run", label: "Check run", count: counts["check-run"] },
    { value: "unknown", label: "Needs review / Unknown", count: counts.unknown },
  ];

  return (
    <article className="min-w-0 space-y-4" aria-label="Contribution receipt">
      {/* Task & session context header */}
      <section
        aria-labelledby="contribution-task-title"
        className="rounded-xl border border-border-subtle bg-surface p-4 shadow-xs sm:p-5"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
              Contribution receipt
            </p>
            <h2
              id="contribution-task-title"
              className="mt-1 text-lg font-bold tracking-tight text-ink wrap-anywhere sm:text-xl"
            >
              {receipt.task.title}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-text-secondary wrap-anywhere">
              {receipt.task.goal}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-ink">Declared tools &amp; roles:</span>
              {declaredPairs.length > 0 ? (
                declaredPairs.map((pair) => (
                  <span
                    key={`${pair.tool}:${pair.role}`}
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold wrap-anywhere ${ROLE_BADGE_STYLES[pair.role]}`}
                  >
                    {pair.tool} · {pair.role}
                  </span>
                ))
              ) : (
                <span className="italic text-text-muted">None recorded.</span>
              )}
            </div>
          </div>

          <dl className="grid min-w-0 grid-cols-1 gap-x-5 gap-y-2 rounded-lg border border-border-subtle bg-surface-muted/50 px-3.5 py-2.5 text-xs sm:grid-cols-2 lg:max-w-md lg:shrink-0">
            <div className="min-w-0">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Task ID
              </dt>
              <dd className="mt-0.5 font-mono font-semibold text-ink wrap-anywhere">
                {receipt.taskId}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Session ID
              </dt>
              <dd className="mt-0.5 font-mono text-[11px] text-ink wrap-anywhere">
                {receipt.sessionId}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Exported
              </dt>
              <dd className="mt-0.5 font-mono text-ink wrap-anywhere">
                {formatUtcTimestamp(receipt.exportedAt)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Schema
              </dt>
              <dd className="mt-0.5 font-mono text-ink">
                v{receipt.schemaVersion} · {receipt.kind}
              </dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                Linked checkpoints
              </dt>
              <dd className="mt-0.5 font-mono text-[11px] text-ink wrap-anywhere">
                {receipt.checkpointIds.length > 0
                  ? receipt.checkpointIds.join(", ")
                  : "None recorded"}
              </dd>
            </div>
          </dl>
        </div>

        <p className="mt-3 border-t border-border-subtle pt-2.5 text-[11px] leading-relaxed text-text-muted">
          Operator declarations, Git observations, and historical check outcomes are displayed separately. Current checkout applicability is supplied only by existing verifier results.
        </p>
      </section>

      {/* Optional local verifier report linkage */}
      <section
        aria-label="Verifier applicability source"
        className="rounded-xl border border-border-subtle bg-surface p-4 shadow-xs"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-ink">
              Current applicability source
            </h3>
            {attachedVerifier && verifierMatch ? (
              <div className="mt-1 space-y-1 text-xs text-text-secondary">
                <p className="wrap-anywhere">
                  Linked{" "}
                  <span className="font-mono font-semibold text-ink">
                    {verifierMatch.reportKind}
                  </span>{" "}
                  report:{" "}
                  <span className="font-mono font-semibold text-ink">
                    {attachedVerifier.origin.kind === "file"
                      ? attachedVerifier.origin.fileName
                      : attachedVerifier.origin.label}
                  </span>{" "}
                  · receiving checkout{" "}
                  <code className="font-mono text-ink">
                    {verifierMatch.targetCheckout.head === null
                      ? `unknown (${verifierMatch.targetCheckout.worktreeState})`
                      : `${shortenCommit(verifierMatch.targetCheckout.head)} (${verifierMatch.targetCheckout.worktreeState})`}
                  </code>
                </p>
                {verifierMatch.linkedCheckpointIds.length > 0 ? (
                  <p className="text-[11px] text-applicable-fg wrap-anywhere">
                    Matched checkpoint IDs: {verifierMatch.linkedCheckpointIds.join(", ")}
                  </p>
                ) : (
                  <p className="text-[11px] text-fresh-fg wrap-anywhere">
                    Warning: attached report checkpoints ({verifierMatch.unmatchedReportCheckpointIds.join(", ") || "none"}) are not listed in this receipt&apos;s <code className="font-mono">checkpointIds</code>.
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                No verifier report attached. Historical check outcomes below do not prove current applicability. Attach an existing local <code className="font-mono">verify</code> or <code className="font-mono">reconcile</code> JSON report (max 2 MB, stays in memory) to display producer verdicts.
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <input
              ref={verifierInputRef}
              id="verifier-report-file-input"
              type="file"
              accept=".json,application/json"
              aria-label="Attach verifier report JSON file"
              className="hidden"
              onChange={(event) => {
                void handleVerifierFileChange(event);
              }}
            />
            <button
              type="button"
              onClick={() => verifierInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted"
            >
              <UploadIcon className="h-3.5 w-3.5" />
              <span>{attachedVerifier ? "Replace verifier report" : "Attach verifier report"}</span>
            </button>
            {attachedVerifier && (
              <button
                type="button"
                onClick={handleClearVerifier}
                className="rounded-md border border-border-subtle bg-surface-muted px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:border-border-strong hover:text-ink"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {verifierError && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2.5 rounded-lg border border-danger-border bg-danger-bg p-3 text-xs text-danger-fg"
          >
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-semibold">{verifierError.title}</p>
              <p className="wrap-anywhere">{verifierError.message}</p>
              <p className="text-[11px] text-ink/80">{verifierError.guidance}</p>
            </div>
          </div>
        )}
      </section>

      {/* Role filters */}
      <nav aria-label="Filter contributions by role" className="flex flex-wrap gap-2">
        {filterButtons.map((button) => {
          const isActive = roleFilter === button.value;
          return (
            <button
              key={button.value}
              type="button"
              aria-pressed={isActive}
              onClick={() => handleFilterChange(button.value)}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                isActive
                  ? "border-ink bg-ink text-white"
                  : "border-border-subtle bg-surface text-text-secondary hover:border-border-strong hover:text-ink"
              }`}
            >
              <span>{button.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none ${
                  isActive ? "bg-white/20 text-white" : "bg-surface-muted text-ink"
                }`}
              >
                {button.count}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Contribution records list & detail */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(340px,1fr)] lg:items-start">
        <section
          aria-labelledby="contribution-records-heading"
          className="min-w-0 rounded-xl border border-border-subtle bg-surface p-3.5 shadow-xs sm:p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
            <h3 id="contribution-records-heading" className="text-sm font-semibold text-ink">
              Contribution records
            </h3>
            <p className="text-xs text-text-muted">
              Showing {filteredRecords.length} of {receipt.records.length}
            </p>
          </div>

          {receipt.records.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm font-semibold text-ink">
                This contribution receipt has no records.
              </p>
              <p className="mt-1 text-xs text-text-muted">
                No edit, review, or check-run declarations were exported for this session.
              </p>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm font-semibold text-ink">
                No records match this filter.
              </p>
              <button
                type="button"
                onClick={() => handleFilterChange("all")}
                className="mt-3 rounded-md border border-border-strong bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas"
              >
                Show all {receipt.records.length} records
              </button>
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {filteredRecords.map((record) => {
                const isSelected = selectedRecord?.id === record.id;
                const check = record.role === "check-run" ? checkMap.get(record.receiptId) : undefined;
                const applicability =
                  record.role === "check-run"
                    ? getVerifierSummaryLabel(record.receiptId, verifierMatch)
                    : null;

                return (
                  <li key={record.id} className="min-w-0">
                    <button
                      type="button"
                      ref={(el) => setRowRef(record.id, el)}
                      aria-pressed={isSelected}
                      aria-controls="contribution-detail-panel"
                      onClick={() => handleSelectRecord(record.id)}
                      className={`w-full min-w-0 rounded-lg border px-3.5 py-3 text-left transition-colors ${
                        isSelected
                          ? "border-ink bg-surface-muted/85 shadow-xs"
                          : "border-border-subtle bg-surface hover:border-border-strong hover:bg-canvas/70"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${ROLE_BADGE_STYLES[record.role]}`}
                          >
                            {record.role === "review"
                              ? `Review action: ${record.reviewAction}`
                              : ROLE_LABELS[record.role]}
                          </span>
                          <span className="font-mono text-xs font-semibold text-ink wrap-anywhere">
                            {record.tool}
                          </span>
                        </div>
                        <span className="text-[11px] text-text-muted">
                          declared by <span className="font-mono">{record.declaredBy}</span>
                        </span>
                      </div>

                      {record.role === "implement" && (
                        <div className="mt-2 space-y-1 text-xs">
                          <p className="font-mono text-[11px] text-ink wrap-anywhere">
                            Range: {shortenCommit(record.baseHead)} → {shortenCommit(record.head)} ·{" "}
                            <span className="font-semibold">{record.gitObservation.reason}</span>
                          </p>
                          <p className="text-[11px] text-text-secondary wrap-anywhere">
                            Git paths:{" "}
                            {record.gitObservation.changedPaths.length > 0
                              ? record.gitObservation.changedPaths.join(", ")
                              : "none observed"}{" "}
                            · Attribution:{" "}
                            <span
                              className={`font-semibold ${
                                record.attribution === "Unknown"
                                  ? "text-unverified-fg"
                                  : "text-ink"
                              }`}
                            >
                              {record.attribution === "declared" ? "declared" : "Unknown"}
                            </span>
                          </p>
                        </div>
                      )}

                      {record.role === "review" && (
                        <div className="mt-2 space-y-1 text-xs">
                          <p className="font-mono text-[11px] text-ink wrap-anywhere">
                            Reviewed commit: {shortenCommit(record.atHead)}
                          </p>
                          <p className="text-[11px] text-text-muted">
                            Operator review declaration · no observed diff or path-level approval
                          </p>
                        </div>
                      )}

                      {record.role === "check-run" && (
                        <div className="mt-2 space-y-1.5 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-ink wrap-anywhere">
                              {check ? check.namedCheck : "missing receipt"}
                            </span>
                            {check && (
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${OUTCOME_BADGE_STYLES[check.outcome.status]}`}
                              >
                                {check.outcome.status} (historical)
                              </span>
                            )}
                            {applicability && (
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                  applicability.tone === "unknown"
                                    ? "border-unverified-border bg-unverified-bg text-unverified-fg"
                                    : "border-border-strong bg-surface-muted text-ink"
                                }`}
                              >
                                {applicability.text}
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-text-muted wrap-anywhere">
                            Receipt: {record.receiptId}
                          </p>
                        </div>
                      )}

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-text-muted">
                        <span className="font-mono wrap-anywhere">{record.id}</span>
                        <span className="font-mono">{formatUtcTimestamp(record.recordedAt)}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="min-w-0 lg:sticky lg:top-4">
          {selectedRecord ? (
            <RecordDetailPanel
              record={selectedRecord}
              checkReceipt={
                selectedRecord.role === "check-run"
                  ? checkMap.get(selectedRecord.receiptId)
                  : undefined
              }
              verifierMatch={verifierMatch}
              headingRef={detailHeadingRef}
              onBackToList={handleBackToList}
            />
          ) : (
            <aside
              id="contribution-detail-panel"
              aria-label="Contribution detail placeholder"
              className="rounded-xl border border-dashed border-border-strong bg-surface/60 p-5 text-center"
            >
              <p className="text-sm font-semibold text-ink">
                Select a contribution to inspect details
              </p>
              <p className="mt-1 text-xs leading-relaxed text-text-muted">
                Choose any record with click, tap, or keyboard (Enter / Space) to separate the operator declaration, Git observation, historical check outcome, and current applicability.
              </p>
            </aside>
          )}
        </div>
      </div>

      {/* Unknown contributions & fields summary */}
      <section
        aria-labelledby="contribution-unknowns-heading"
        className="rounded-xl border border-unverified-border bg-unverified-bg/30 p-4 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            id="contribution-unknowns-heading"
            className="text-sm font-semibold text-unverified-fg"
          >
            Unknown contributions &amp; fields
          </h3>
          <span className="rounded-full border border-unverified-border bg-surface px-2 py-0.5 font-mono text-[11px] font-semibold text-unverified-fg">
            {unknowns.length}
          </span>
        </div>

        {unknowns.length === 0 ? (
          <p className="mt-2 text-xs text-text-secondary">
            No Unknown fields or unadjudicated check applicability reported for this receipt and attached verifier report. Note: Git author metadata never identifies which tool wrote the edits.
          </p>
        ) : (
          <ul className="mt-2.5 space-y-2">
            {unknowns.map((item, index) => (
              <li
                key={`${item.recordId ?? "receipt"}-${item.field}-${index}`}
                className="rounded-lg border border-unverified-border/70 bg-surface px-3 py-2 text-xs wrap-anywhere"
              >
                <p className="font-semibold text-ink">
                  {item.recordId && (
                    <code className="mr-1.5 rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px]">
                      {item.recordId}
                    </code>
                  )}
                  <span className="font-mono text-[11px] text-unverified-fg">{item.field}</span>
                </p>
                <p className="mt-1 leading-relaxed text-text-secondary">{item.reason}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
