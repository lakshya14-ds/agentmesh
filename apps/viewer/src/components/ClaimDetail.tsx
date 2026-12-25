import type { RefObject } from "react";
import { CLAIM_STATUS_LABELS, type ClaimResult, type VerifyReport } from "@agentmesh/contracts";
import { describeReasonCode, shortenCommit } from "../report-loader";
import { ArrowLeftIcon } from "./Icons";
import { StatusBadge } from "./StatusBadge";

interface ClaimDetailProps {
  claim: ClaimResult;
  sourceCheckout: VerifyReport["sourceCheckout"];
  targetCheckout: VerifyReport["targetCheckout"];
  headingRef: RefObject<HTMLHeadingElement | null>;
  onBackToResults: () => void;
}

const CHECKOUT_COMPARISON_REASONS = new Set([
  "TEST_COMMIT_CHANGED",
  "CHECKOUT_DIRTY",
  "CHECK_CONFIG_CHANGED",
  "TARGET_NOT_DESCENDANT",
  "PATH_CHANGED",
  "SOURCE_UNAVAILABLE",
]);

export function ClaimDetail({
  claim,
  sourceCheckout,
  targetCheckout,
  headingRef,
  onBackToResults,
}: ClaimDetailProps) {
  const additionalReasons = claim.additionalReasonCodes ?? [];
  const reasonExplanation = describeReasonCode(claim.reasonCode, {
    sourceCheckout,
    targetCheckout,
  });
  const showCheckoutComparison = CHECKOUT_COMPARISON_REASONS.has(claim.reasonCode);
  const isTestClaim = claim.kind === "test-passed";
  const evidenceHeading = isTestClaim ? "Supporting receipt IDs" : "Supporting evidence IDs";
  const nextActionHeading =
    claim.status === "needs-fresh-check"
      ? "Recommended next action — receiving checkout"
      : "Recommended next action";

  return (
    <aside
      id="claim-detail-panel"
      aria-labelledby="claim-detail-heading"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onBackToResults();
        }
      }}
      className="min-w-0 rounded-xl border border-border-subtle bg-surface p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3.5">
        <div className="min-w-0 space-y-2">
          <button
            type="button"
            onClick={onBackToResults}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-muted px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-border-strong hover:bg-surface"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            <span>Back to results</span>
          </button>
          <h2
            id="claim-detail-heading"
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold tracking-tight text-ink focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Claim details
          </h2>
        </div>
        <StatusBadge status={claim.status} />
      </div>

      <div className="mt-4 space-y-4">
        <section aria-label="Claim statement" className="min-w-0">
          <h3 className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
            Claim text
          </h3>
          <p className="mt-1 rounded-lg border border-border-subtle bg-canvas px-3 py-2.5 text-sm leading-relaxed text-ink whitespace-pre-wrap wrap-anywhere">
            {claim.text}
          </p>
        </section>

        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 rounded-lg border border-border-subtle bg-surface-muted/40 p-2.5">
            <dt className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
              Claim ID
            </dt>
            <dd className="mt-1 font-mono text-xs font-medium text-ink wrap-anywhere">
              {claim.claimId}
            </dd>
          </div>
          <div className="min-w-0 rounded-lg border border-border-subtle bg-surface-muted/40 p-2.5">
            <dt className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
              Kind
            </dt>
            <dd className="mt-1 font-mono text-xs font-medium text-ink wrap-anywhere">
              {claim.kind}
            </dd>
          </div>
          <div className="min-w-0 rounded-lg border border-border-subtle bg-surface-muted/40 p-2.5">
            <dt className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
              Status
            </dt>
            <dd className="mt-1 text-xs font-medium text-ink">
              {CLAIM_STATUS_LABELS[claim.status]}{" "}
              <span className="font-mono text-[11px] text-text-muted whitespace-nowrap">({claim.status})</span>
            </dd>
          </div>
          <div className="min-w-0 rounded-lg border border-border-subtle bg-surface-muted/40 p-2.5">
            <dt className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
              Primary reason code
            </dt>
            <dd className="mt-1 font-mono text-xs font-semibold text-ink wrap-anywhere">
              {claim.reasonCode}
            </dd>
          </div>
        </dl>

        <section aria-label="Reason explanation" className="min-w-0">
          <h3 className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
            Why this status applies
          </h3>
          <p className="mt-1 rounded-lg border border-border-subtle bg-surface-muted/50 px-3 py-2 text-xs leading-relaxed text-text-primary wrap-anywhere">
            {reasonExplanation}
          </p>
        </section>

        {showCheckoutComparison && (
          <section
            aria-label="Checkout comparison"
            className="min-w-0 rounded-lg border border-fresh-border bg-fresh-bg/35 p-3"
          >
            <h3 className="text-[11px] font-semibold tracking-wider text-fresh-fg uppercase">
              {isTestClaim ? "Recorded pass vs receiving checkout" : "Source and receiving checkouts"}
            </h3>
            <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <div className="flex min-w-0 flex-col rounded border border-border-subtle bg-surface p-2">
                <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                  {isTestClaim ? "Source (recorded here)" : "Source checkout"}
                </dt>
                <dd className="mt-auto pt-0.5 space-y-0.5">
                  <span className="font-mono font-semibold text-ink">
                    {shortenCommit(sourceCheckout.head)}
                  </span>{" "}
                  <span className="text-[11px] text-text-secondary">
                    ({sourceCheckout.worktreeState})
                  </span>
                  <span className="block font-mono text-[10px] text-text-muted wrap-anywhere">
                    {sourceCheckout.head}
                  </span>
                </dd>
              </div>
              <div className="flex min-w-0 flex-col rounded border border-border-subtle bg-surface p-2">
                <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                  {isTestClaim ? "Receiving (action applies here)" : "Receiving checkout"}
                </dt>
                <dd className="mt-auto pt-0.5 space-y-0.5">
                  {targetCheckout.head === null ? (
                    <span className="font-semibold text-unverified-fg">
                      Unknown receiving checkout ({targetCheckout.worktreeState})
                    </span>
                  ) : (
                    <>
                      <span className="font-mono font-semibold text-ink">
                        {shortenCommit(targetCheckout.head)}
                      </span>{" "}
                      <span className="text-[11px] text-text-secondary">
                        ({targetCheckout.worktreeState})
                      </span>
                      <span className="block font-mono text-[10px] text-text-muted wrap-anywhere">
                        {targetCheckout.head}
                      </span>
                    </>
                  )}
                </dd>
              </div>
            </dl>
          </section>
        )}

        <section aria-label="Additional reason codes" className="min-w-0">
          <h3 className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
            Additional reason codes
          </h3>
          {additionalReasons.length > 0 ? (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {additionalReasons.map((code, index) => (
                <li
                  key={`${code}-${index}`}
                  className="rounded border border-border-strong bg-surface-muted px-2 py-0.5 font-mono text-xs text-ink wrap-anywhere"
                >
                  {code}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-text-muted italic">
              None recorded.
            </p>
          )}
        </section>

        <section aria-label={evidenceHeading} className="min-w-0">
          <h3 className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
            {evidenceHeading}
          </h3>
          {claim.supportingEvidenceIds.length > 0 ? (
            <>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {claim.supportingEvidenceIds.map((id) => (
                  <li
                    key={id}
                    className="rounded-md border border-border-strong bg-canvas px-2 py-1 font-mono text-xs font-medium text-ink wrap-anywhere"
                  >
                    {id}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                Local reference tokens from the verified report. Check receipts remain in the repository&apos;s ignored <code className="font-mono">.agentmesh/evidence/</code> directory.
              </p>
            </>
          ) : (
            <p className="mt-1 rounded-lg border border-dashed border-border-strong bg-surface-muted/40 px-3 py-2 text-xs text-text-secondary">
              No supporting evidence IDs recorded for this claim.
            </p>
          )}
        </section>

        <section aria-label={nextActionHeading} className="min-w-0">
          <h3 className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
            {nextActionHeading}
          </h3>
          {claim.nextAction ? (
            <div className="mt-1.5 rounded-lg border border-border-strong bg-surface-muted/70 px-3 py-2.5">
              <p className="text-sm font-medium leading-relaxed text-ink whitespace-pre-wrap wrap-anywhere">
                {claim.nextAction}
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                Recommendation only for the receiving developer. This viewer only displays the report and never executes commands or changes the checkout.
              </p>
            </div>
          ) : (
            <p className="mt-1 text-xs text-text-muted italic">
              No next action recorded.
            </p>
          )}
        </section>

        <p className="border-t border-border-subtle pt-3 text-[11px] leading-relaxed text-text-muted">
          Imported report strings are untrusted data rendered strictly as plain text.
        </p>
      </div>
    </aside>
  );
}
