import type { ReportCheckout } from "@agentmesh/contracts";
import { shortenCommit } from "../report-loader";

interface CheckoutCardProps {
  label: string;
  checkout: ReportCheckout;
  headingLevel?: "h3" | "h4" | "h5";
}

const WORKTREE_META: Record<
  ReportCheckout["worktreeState"],
  { label: string; className: string }
> = {
  clean: {
    label: "Worktree: clean",
    className: "bg-applicable-bg text-applicable-fg border-applicable-border",
  },
  dirty: {
    label: "Worktree: dirty",
    className: "bg-fresh-bg text-fresh-fg border-fresh-border",
  },
  unknown: {
    label: "Worktree: unknown",
    className: "bg-unverified-bg text-unverified-fg border-unverified-border",
  },
};

export function CheckoutCard({ label, checkout, headingLevel = "h3" }: CheckoutCardProps) {
  const Heading = headingLevel;
  const isUnknownHead = checkout.head === null;
  const worktree = WORKTREE_META[checkout.worktreeState];
  const branch = "branch" in checkout ? checkout.branch : undefined;

  return (
    <section
      aria-label={label}
      className={`min-w-0 rounded-lg border p-3.5 ${
        isUnknownHead
          ? "border-unverified-border bg-unverified-bg/40"
          : checkout.worktreeState === "dirty"
            ? "border-fresh-border bg-fresh-bg/35"
            : "border-border-subtle bg-surface-muted/60"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading className="text-xs font-semibold tracking-wider text-text-secondary uppercase">
          {label}
        </Heading>
        <span
          className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${worktree.className}`}
        >
          {worktree.label}
        </span>
      </div>

      {isUnknownHead ? (
        <div className="mt-2.5 space-y-1">
          <p className="text-sm font-semibold text-unverified-fg">
            Unknown receiving checkout
          </p>
          <p className="text-xs leading-relaxed text-text-secondary">
            The target HEAD commit could not be read during verification (`head: null`).
            Recapture or inspect the receiving repository before relying on commit-sensitive claims.
          </p>
        </div>
      ) : (
        <dl className="mt-2.5 space-y-1.5">
          <div className="min-w-0">
            <dt className="text-[11px] font-medium text-text-muted">Commit</dt>
            <dd className="mt-0.5 min-w-0">
              <span
                className="inline-block rounded bg-surface px-1.5 py-0.5 font-mono text-sm font-semibold text-ink border border-border-subtle"
                title={checkout.head}
              >
                {shortenCommit(checkout.head)}
              </span>
              <span className="mt-1 block font-mono text-[11px] leading-snug text-text-muted wrap-anywhere">
                {checkout.head}
              </span>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[11px] font-medium text-text-muted">Branch</dt>
            <dd className="mt-0.5 text-xs text-text-primary wrap-anywhere">
              {branch ? (
                <span className="font-mono font-medium">{branch}</span>
              ) : (
                <span className="italic text-text-muted">Branch not recorded</span>
              )}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
