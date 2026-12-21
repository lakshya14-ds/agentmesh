
import {
  DEPENDENCY_RECEIPT_VERSION, MAX_DEPENDENCY_MANIFEST_BYTES,
  dependencyReceiptSchema, dependencyRowKey, isDependencyLockfile,
  type ContributionSession, type DependencyChange, type DependencyManifestResult, type DependencyRationaleInput,
  type DependencyReceipt,
} from "@agentmesh/contracts";
import { classifyDependencyChanges, parseDependencyManifest } from "@agentmesh/core";
import { readContributionRecord, readContributionSession } from "./contribution.js";
import { GitInspectionError, GitTargetUnavailableError, type GitRepository } from "./git.js";
import { InputError } from "./store.js";
import { reportText } from "./verify.js";

type ManifestGap = Extract<DependencyManifestResult, { status: "unavailable" }>["gaps"][number];
type ParsedManifest = Extract<ReturnType<typeof parseDependencyManifest>, { kind: "manifest" }>["data"];
type ManifestRead = { data: ParsedManifest | null } | { reasonCode: ManifestGap["reasonCode"] };

async function readManifest(repo: GitRepository, commit: string, path: string): Promise<ManifestRead> {
  try {
    const file = await repo.inspectFileAt(commit, path);
    if (file.kind === "missing") return { data: null };
    if (file.kind === "unsupported") return { reasonCode: "MANIFEST_UNSUPPORTED" };
    const blob = await repo.readBlobText(file.blob, MAX_DEPENDENCY_MANIFEST_BYTES);
    if (blob.kind === "oversized") return { reasonCode: "MANIFEST_OVERSIZED" };
    const parsed = parseDependencyManifest(blob.text);
    if (parsed.kind === "manifest") return { data: parsed.data };
    return { reasonCode: parsed.kind === "malformed" ? "MANIFEST_MALFORMED" : "MANIFEST_UNSUPPORTED" };
  } catch (error) {
    if (!(error instanceof GitInspectionError)) throw error;
    return { reasonCode: "MANIFEST_UNREADABLE" };
  }
}

async function inspectManifest(repo: GitRepository, base: string, head: string, path: string): Promise<DependencyManifestResult> {
  const [before, after] = await Promise.all([readManifest(repo, base, path), readManifest(repo, head, path)]);
  if ("reasonCode" in before || "reasonCode" in after) {
    const gaps: ManifestGap[] = [];
    if ("reasonCode" in before) gaps.push({ endpoint: "base", reasonCode: before.reasonCode });
    if ("reasonCode" in after) gaps.push({ endpoint: "head", reasonCode: after.reasonCode });
    return { path, status: "unavailable", gaps };
  }
  const dependencies = classifyDependencyChanges(before.data, after.data).map((row): DependencyChange =>
    ({ ...row, rationale: { status: "missing" } }));
  return {
    path, status: "observed", change: before.data === null ? "added" : after.data === null ? "removed" : "modified", dependencies,
  };
}

function publicText(value: string): string {
  return reportText(value.replace(/\p{Cc}/gu, " ").replace(
    /\b(?:git\+file|file|link|portal):(?:[/\\]|[a-z]:)[^\s"'<>]*/giu, "[local path]",
  )).slice(0, 1000);
}

async function attachRationale(
  repo: GitRepository, receipt: DependencyReceipt, input: DependencyRationaleInput,
): Promise<void> {
  const rows = new Map<string, DependencyChange>();
  const unavailablePaths = new Set<string>();
  for (const manifest of receipt.manifests) {
    if (manifest.status === "unavailable") {
      unavailablePaths.add(manifest.path);
      continue;
    }
    for (const row of manifest.dependencies) {
      const { name, before, after } = row;
      const manifestPath = manifest.path;
      rows.set(dependencyRowKey({ manifestPath, name, fromSection: before?.section ?? null, toSection: after?.section ?? null }), row);
    }
  }

  const records = new Map<string, Awaited<ReturnType<typeof readContributionRecord>>>();
  const unverifiable: NonNullable<DependencyReceipt["unverifiableRationales"]> = [];
  for (const entry of input.entries) {
    const match = rows.get(dependencyRowKey(entry.row));
    const { manifestPath } = entry.row;
    if (!match && !unavailablePaths.has(manifestPath)) {
      throw new InputError("RATIONALE_ROW_MISMATCH: expected a dependency change with those endpoints.");
    }
    const id = entry.contributionRecordId;
    const record = records.get(id) ?? await readContributionRecord(repo, receipt.taskId, id);
    records.set(id, record);
    if (record.role !== "implement" || record.baseHead !== receipt.baseHead || record.head !== receipt.head ||
        !record.repoPaths.includes(manifestPath)) {
      throw new InputError("RATIONALE_RECORD_MISMATCH: expected an implementation record for the selected commits and manifest.");
    }
    const declaration = {
      declaredBy: "operator" as const,
      text: publicText(entry.text),
      contribution: { recordId: record.id, tool: publicText(record.tool) || "[redacted]", attribution: record.attribution },
    };
    if (match) match.rationale = { status: "declared", ...declaration };
    else unverifiable.push({ row: entry.row, status: "unverifiable", reasonCode: "MANIFEST_UNAVAILABLE", ...declaration });
  }
  if (unverifiable.length > 0) {
    receipt.unverifiableRationales = unverifiable.sort((left, right) => {
      const leftKey = dependencyRowKey(left.row);
      const rightKey = dependencyRowKey(right.row);
      return leftKey === rightKey ? 0 : leftKey < rightKey ? -1 : 1;
    });
  }
}

const unavailableByAncestry = {
  "source-unavailable": "SOURCE_UNAVAILABLE",
  "target-not-descendant": "TARGET_NOT_DESCENDANT",
  "history-incomplete": "HISTORY_INCOMPLETE",
} as const;

async function inspectComparison(
  repo: GitRepository, session: ContributionSession, baseHead: string, head: string,
): Promise<DependencyReceipt> {
  const envelope = { ...session, kind: "dependency-receipt", schemaVersion: DEPENDENCY_RECEIPT_VERSION, baseHead, head } as const;
  const unavailable = (reasonCode: Extract<DependencyReceipt["comparison"], { status: "unavailable" }>["reasonCode"]):
    DependencyReceipt => ({ ...envelope, comparison: { status: "unavailable", reasonCode }, manifests: [], lockfiles: [] });

  let paths: string[];
  try {
    const ancestry = await repo.compare(baseHead, head);
    if (ancestry !== "same" && ancestry !== "descendant") return unavailable(unavailableByAncestry[ancestry]);
    paths = ancestry === "same" ? [] : await repo.inspectChangedPaths(baseHead, head);
  } catch (error) {
    if (!(error instanceof GitInspectionError)) throw error;
    return unavailable(error instanceof GitTargetUnavailableError ? "TARGET_UNAVAILABLE" : "INSPECTION_FAILED");
  }

  const lockfiles = paths.filter(isDependencyLockfile);
  const manifests: DependencyManifestResult[] = [];
  for (const path of paths) {
    if (path.split("/").at(-1) === "package.json") {
      manifests.push(await inspectManifest(repo, baseHead, head, path));
    }
  }
  const hasChanges = manifests.some((manifest) => manifest.status === "observed" && manifest.dependencies.length > 0);
  const lockfileOnly = lockfiles.length > 0 && lockfiles.length === paths.length;
  const outcome = hasChanges ? "dependency-changes" : lockfileOnly ? "lockfile-only" : "no-supported-dependency-changes";
  const comparison: DependencyReceipt["comparison"] = manifests.some(({ status }) => status === "unavailable")
    ? { status: "partial", reasonCode: "MANIFEST_EVIDENCE_GAPS" }
    : { status: "complete", outcome };
  return { ...envelope, comparison, manifests, lockfiles };
}

export async function createDependencyReceipt(
  repo: GitRepository, taskId: string, base: string, head: string, rationale?: DependencyRationaleInput,
): Promise<DependencyReceipt> {
  const session = await readContributionSession(repo, taskId);
  const receipt = await inspectComparison(repo, session, base, head);
  if (rationale && receipt.comparison.status !== "unavailable") await attachRationale(repo, receipt, rationale);
  return dependencyReceiptSchema.parse(receipt);
}
