import type { ReconciliationReport } from "@agentmesh/contracts";
import { CheckoutCard } from "./CheckoutCard";
import { STATUS_STYLES, StatusBadge } from "./StatusBadge";

const panel = "min-w-0 space-y-3 rounded-lg border border-border-subtle bg-surface p-4 wrap-anywhere";
const heading = "text-lg font-semibold text-ink";
const metadata = "text-xs text-text-secondary";

const ANCESTRY_LABELS: Record<ReconciliationReport["sources"]["left"]["ancestry"], string> = {
  same: "Same commit as receiving checkout",
  descendant: "Source is in receiving history",
  "target-not-descendant": "Outside receiving history",
  "source-unavailable": "Source unavailable",
  "history-incomplete": "History incomplete (shallow)",
  "inspection-failed": "Inspection failed",
};

export function ReconciliationView({ report }: { report: ReconciliationReport }) {
  const attempt = report.receivingAttempt;
  const receipt = attempt && "receipt" in attempt ? attempt.receipt : undefined;
  return (
    <article className="min-w-0 space-y-5" aria-label="Reconciliation report">
      <header>
        <h2 className="text-2xl font-bold text-ink">Reconciliation review</h2>
        <p className="text-sm text-text-secondary">Receiving inspection {report.inspection}</p>
      </header>
      <CheckoutCard label="Receiving checkout" checkout={report.targetCheckout} />
      <div className="grid gap-4 md:grid-cols-2">
        <section className={panel}>
          <h3 className={heading}>Shared checks</h3>
          {!report.checkGroups.length && <p>{report.inspection === "incomplete" ? "Check eligibility could not be established." : "No eligible checks on this checkout."}</p>}
          {report.checkGroups.map(group => {
            const resolved = attempt?.reasonCode === "TEST_PASS_MATCHED" &&
              receipt?.namedCheck === group.namedCheck && receipt.checkConfigFingerprint === group.checkConfigFingerprint;
            return <div key={`${group.namedCheck}:${group.checkConfigFingerprint}`} className="space-y-2 border-t border-border-subtle pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${resolved ? STATUS_STYLES.applicable.dot : STATUS_STYLES["needs-fresh-check"].dot}`} aria-hidden="true" />
                <h4 className="font-semibold text-ink">{group.namedCheck} · {resolved ? "Resolved" : "Open"}</h4>
              </div>
              <ul className="flex flex-wrap gap-3 text-sm">
                {group.members.map(member => <li key={member.source + ":" + member.claimId}>
                  <a className="font-medium underline underline-offset-2 hover:text-ink" href={"#claim-" + member.source + "-" + member.claimId}>
                    {member.source} / {member.claimId}
                  </a>
                </li>)}
              </ul>
              <details className={metadata}>
                <summary className="cursor-pointer rounded-sm font-medium text-ink">Check definition fingerprint</summary>
                <code className="mt-1.5 block rounded border border-border-subtle bg-canvas px-2 py-1.5 font-mono text-[11px] text-ink wrap-anywhere">{group.checkConfigFingerprint}</code>
              </details>
            </div>;
          })}
        </section>
        <section className={panel}>
          <h3 className={heading}>Receiving result</h3>
          {receipt ? <>
            <p className="font-semibold">{receipt.namedCheck} · {receipt.outcome.status}</p>
            <p>{attempt?.reasonCode}{receipt.outcome.exitCode !== null && ` · Exit ${receipt.outcome.exitCode}`}</p>
            <details className={metadata}>
              <summary className="cursor-pointer rounded-sm font-medium text-ink">Receipt definition fingerprint</summary>
              <code className="mt-1.5 block rounded border border-border-subtle bg-canvas px-2 py-1.5 font-mono text-[11px] text-ink wrap-anywhere">{receipt.checkConfigFingerprint}</code>
            </details>
            <p className={metadata}>Receipt <code>{receipt.id}</code></p>
            <p className={metadata}>Run started at <code>{receipt.startCheckout.head}</code> ({receipt.startCheckout.worktreeState})</p>
            <p className={metadata}>Run ended at <code>{receipt.endCheckout.head ?? "unknown"}</code> ({receipt.endCheckout.worktreeState})</p>
          </> : attempt && "receiptId" in attempt ? <p>{attempt.reasonCode} · {attempt.receiptId}</p> : <p>No receiving receipt supplied.</p>}
        </section>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(["left", "right"] as const).map(slot => {
          const source = report.sources[slot];
          return <section key={slot} className={panel} aria-label={slot + " source"}>
            <h3 className={heading}>{slot === "left" ? "Left" : "Right"} source · {source.task.title}</h3>
            <CheckoutCard label="Source checkout" checkout={source.sourceCheckout} headingLevel="h4" />
            <p className="text-sm">
              <span className="inline-flex rounded border border-border-strong bg-surface-muted px-2 py-0.5 text-xs font-medium text-ink">
                {ANCESTRY_LABELS[source.ancestry]}
              </span>
            </p>
            <p className={metadata}>{source.authoringAgent} · Checkpoint <code>{source.checkpointId}</code></p>
            {source.results.map(({ result, namedCheck }) => <div key={result.claimId} tabIndex={-1}
              id={"claim-" + slot + "-" + result.claimId}
              className="-mx-2 scroll-mt-4 space-y-1 rounded-md border-t border-border-subtle px-2 py-2.5 focus:outline-2 focus:outline-offset-2 focus:outline-ink target:bg-surface-muted/85 target:ring-2 target:ring-ink/35">
              <h4 className="font-semibold text-ink">{result.text}</h4>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <StatusBadge status={result.status} compact />
                <span className="font-mono text-xs font-semibold text-text-secondary">{result.reasonCode}</span>
              </div>
              {result.additionalReasonCodes?.length ? <p className={metadata}>{result.additionalReasonCodes.join(", ")}</p> : null}
              <p className={metadata}>Claim {result.claimId}{namedCheck && " · Check " + namedCheck}</p>
              {result.supportingEvidenceIds.length > 0 && <p className={metadata}>Evidence {result.supportingEvidenceIds.join(", ")}</p>}
            </div>)}
          </section>;
        })}
      </div>
    </article>
  );
}
