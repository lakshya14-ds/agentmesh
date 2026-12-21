import type { TestEvidence } from "@agentmesh/contracts";

export function runIssue(item: TestEvidence): "NO_VALID_PASS" | "SNAPSHOT_CHANGED" | undefined {
  if (item.outcome.status !== "passed") return "NO_VALID_PASS";
  if (item.endCheckout.head !== item.startCheckout.head || item.endCheckout.branch !== item.startCheckout.branch ||
      item.startCheckout.worktreeState !== item.endCheckout.worktreeState) return "SNAPSHOT_CHANGED";
  if (item.startCheckout.worktreeState !== "clean") return "NO_VALID_PASS";
}
