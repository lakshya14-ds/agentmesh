import { CLAIM_STATUS_LABELS, type ReconciliationReport } from "@agentmesh/contracts";
import { CheckoutCard } from "./CheckoutCard";

const panel = "min-w-0 space-y-3 rounded-lg border border-border-subtle bg-surface p-4 wrap-anywhere";
const heading = "text-lg font-semibold text-ink";
const metadata = "text-xs text-text-secondary";

export function ReconciliationView({ report }: { report: ReconciliationReport }) {
  const attempt = report.receivingAttempt;
  const receipt = attempt && "receipt" in attempt ? attempt.receipt : undefined;
  return (
    <article className="space-y-5" aria-label="Reconciliation report">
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
            return <div key={group.namedCheck} className="border-t border-border-subtle pt-2">
              <h4 className="font-semibold">{group.namedCheck} · {resolved ? "Resolved" : "Open"}</h4>
              <ul className="flex flex-wrap gap-3 text-sm">
                {group.members.map(member => <li key={member.source + ":" + member.claimId}>
                  <a className="underline" href={"#claim-" + member.source + "-" + member.claimId}>
                    {member.source} / {member.claimId}
                  </a>
                </li>)}
              </ul>
              <details className={metadata}><summary>Check definition fingerprint</summary><code>{group.checkConfigFingerprint}</code></details>
            </div>;
          })}
        </section>
        <section className={panel}>
          <h3 className={heading}>Receiving result</h3>
          {receipt ? <>
            <p className="font-semibold">{receipt.namedCheck} · {receipt.outcome.status}</p>
            <p>{attempt?.reasonCode}{receipt.outcome.exitCode !== null && ` · Exit ${receipt.outcome.exitCode}`}</p>
            <details className={metadata}><summary>Receipt definition fingerprint</summary><code>{receipt.checkConfigFingerprint}</code></details>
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
            <CheckoutCard label="Source checkout" checkout={source.sourceCheckout} />
            <p>{source.ancestry === "target-not-descendant" ? "Outside receiving history" : source.ancestry}</p>
            <p className={metadata}>{source.authoringAgent} · Checkpoint <code>{source.checkpointId}</code></p>
            {source.results.map(({ result, namedCheck }) => <div key={result.claimId} tabIndex={-1}
              id={"claim-" + slot + "-" + result.claimId} className="space-y-1 border-t border-border-subtle pt-2">
              <h4 className="font-semibold">{result.text}</h4>
              <p className="text-sm">{CLAIM_STATUS_LABELS[result.status]} · {result.reasonCode}</p>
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
