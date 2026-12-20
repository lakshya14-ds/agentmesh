import { CLAIM_STATUS_LABELS, type ClaimStatus } from "@agentmesh/contracts";
import { StatusIcon } from "./Icons";

export const STATUS_STYLES: Record<
  ClaimStatus,
  { badge: string; borderAccent: string; activeFilter: string; dot: string }
> = {
  applicable: {
    badge: "bg-applicable-bg text-applicable-fg border-applicable-border",
    borderAccent: "border-l-applicable-fg",
    activeFilter: "bg-applicable-bg text-applicable-fg border-applicable-fg",
    dot: "bg-applicable-fg",
  },
  "needs-fresh-check": {
    badge: "bg-fresh-bg text-fresh-fg border-fresh-border",
    borderAccent: "border-l-fresh-fg",
    activeFilter: "bg-fresh-bg text-fresh-fg border-fresh-fg",
    dot: "bg-fresh-fg",
  },
  "historical-pending": {
    badge: "bg-pending-bg text-pending-fg border-pending-border",
    borderAccent: "border-l-pending-fg",
    activeFilter: "bg-pending-bg text-pending-fg border-pending-fg",
    dot: "bg-pending-fg",
  },
  unverified: {
    badge: "bg-unverified-bg text-unverified-fg border-unverified-border",
    borderAccent: "border-l-unverified-fg",
    activeFilter: "bg-unverified-bg text-unverified-fg border-unverified-fg",
    dot: "bg-unverified-fg",
  },
};

interface StatusBadgeProps {
  status: ClaimStatus;
  compact?: boolean;
}

export function StatusBadge({ status, compact = false }: StatusBadgeProps) {
  const styles = STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border font-semibold whitespace-nowrap ${
        compact ? "px-2 py-0.5 text-[11px] leading-4" : "px-2.5 py-1 text-xs leading-4"
      } ${styles.badge}`}
    >
      <StatusIcon status={status} className={compact ? "h-3 w-3 shrink-0" : "h-3.5 w-3.5 shrink-0"} />
      <span>{CLAIM_STATUS_LABELS[status]}</span>
    </span>
  );
}
