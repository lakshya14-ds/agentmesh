import {
  CLAIM_STATUS_LABELS,
  resumePacketSchema,
  type Checkpoint,
  type ClaimResult,
  type ClaimStatus,
  type ResumePacket,
  type VerifyReport,
} from "@agentmesh/contracts";

/** Maximum size of the finished Markdown packet, including its report link. */
export const RESUME_BUDGET_BYTES = 8192;

export class ResumeBudgetError extends Error {}

export type PacketSection = "carryForward" | "recheck" | "pendingOrHistorical" | "evidenceGaps";

const SECTION_ORDER: PacketSection[] = ["carryForward", "recheck", "pendingOrHistorical", "evidenceGaps"];

const SECTION_TITLES: Record<PacketSection, string> = {
  carryForward: "Carry forward",
  recheck: "Recheck",
  pendingOrHistorical: "Pending / historical",
  evidenceGaps: "Evidence gaps",
};

const STATUS_BY_SECTION: Record<PacketSection, ClaimStatus> = {
  carryForward: "applicable",
  recheck: "needs-fresh-check",
  pendingOrHistorical: "historical-pending",
  evidenceGaps: "unverified",
};

/** Entries are filled in this order when the budget spills over. */
const FILL_ORDER: PacketSection[] = ["recheck", "pendingOrHistorical", "evidenceGaps", "carryForward"];

/**
 * Render author, checkpoint and report text as inert Markdown. Headings, code
 * fences, links, images, HTML, tables and list markers from untrusted text
 * cannot escape the surrounding structure; backslash escapes render
 * invisibly in Markdown viewers, so claim text stays legible. Trusted tokens
 * (claim IDs, hex commits, enum codes) contain no Markdown metacharacters and
 * pass through untouched.
 */
export function escapeMarkdownText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/```/g, "\\```")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .split("\n")
    .map((line) => line.replace(/^([ \t]*)([#>|=+\-*`!]|(?:\d+[.)]))/, "$1\\$2"))
    .join("\n");
}

function quoteBlock(value: string): string {
  return escapeMarkdownText(value)
    .split("\n")
    .map((line) => `  > ${line}`)
    .join("\n");
}

/** Split a report into the four v1 packet groups, preserving report order. */
export function buildResumePacket(report: VerifyReport, checkpoint: Checkpoint): ResumePacket {
  const packet = resumePacketSchema.parse({
    schemaVersion: report.schemaVersion,
    checkpointId: report.checkpointId,
    generatedAt: report.generatedAt,
    task: report.task,
    sourceCheckout: report.sourceCheckout,
    targetCheckout: report.targetCheckout,
    carryForward: report.results.filter((result) => result.status === "applicable"),
    recheck: report.results.filter((result) => result.status === "needs-fresh-check"),
    pendingOrHistorical: report.results.filter((result) => result.status === "historical-pending"),
    evidenceGaps: report.results.filter((result) => result.status === "unverified"),
    constraints: checkpoint.constraints,
    failedAttempts: checkpoint.failedAttempts,
    nextActions: checkpoint.nextActions,
  });
  return packet;
}

export type TopAction = { text: string; source: "verifier" | "author" | "none" };

/**
 * Deterministic first recommendation. Stale or blocking verifier actions win
 * in report order, then author next actions; pending items stay pending and
 * never promote themselves here.
 */
export function selectTopAction(packet: ResumePacket, checkpoint: Checkpoint): TopAction {
  for (const section of ["recheck", "evidenceGaps"] as const) {
    for (const result of packet[section]) {
      if (result.nextAction) return { text: result.nextAction, source: "verifier" };
    }
  }
  const first = checkpoint.nextActions[0];
  if (first !== undefined) return { text: first, source: "author" };
  return { text: "No further action recorded.", source: "none" };
}

function renderEntry(result: ClaimResult): string {
  const lines = [
    `- **\`${result.claimId}\`** \`${result.kind}\` · ${CLAIM_STATUS_LABELS[result.status]} · \`${result.reasonCode}\``,
    quoteBlock(result.text),
  ];
  lines.push(
    result.supportingEvidenceIds.length > 0
      ? `  > Evidence: ${result.supportingEvidenceIds.map((id) => `\`${id}\``).join(", ")}`
      : "  > Evidence: none recorded",
  );
  for (const extra of result.additionalReasonCodes ?? []) {
    lines.push(`  > Also: \`${extra}\``);
  }
  if (result.nextAction) {
    lines.push(quoteBlock(`Next: ${result.nextAction}`));
  }
  return lines.join("\n");
}

function renderAuthorList(title: string, items: string[]): string {
  if (items.length === 0) return "";
  return [`**${title}:**`, ...items.map((item) => `- ${escapeMarkdownText(item)}`)].join("\n");
}

export type RankingView = {
  /** Claim IDs in suggested reading order; every ID is validated locally. */
  focusOrder: string[];
  /** Action text taken from locally enumerated actions, never model text. */
  recommendedActionText?: string | undefined;
};

export type RenderOptions = {
  budgetBytes?: number | undefined;
  /** URL or encoded relative link to the full report selected by the operator. */
  reportRef?: string | undefined;
  ranking?: RankingView | undefined;
  mode?: "none" | "gemini" | "fallback" | undefined;
  /** Short machine-readable fallback category, shown only for fallback mode. */
  fallbackReason?: string | undefined;
};

export type RenderedPacket = {
  markdown: string;
  omitted: OmissionCounts;
  bytes: number;
  spilled: boolean;
};

type EntryGroup = PacketSection | "author";
type OmissionCounts = Record<EntryGroup, number>;
type PacketEntries = Record<EntryGroup, string[]>;

function excerpt(value: string, limit: number | undefined): string {
  if (limit === undefined || value.length <= limit) return value;
  let prefix = "";
  let remaining = limit;
  for (const character of value) {
    if (remaining === 0) return `${prefix.trimEnd()}…`;
    prefix += character;
    remaining -= 1;
  }
  return value;
}

function headerBlock(packet: ResumePacket, top: TopAction, textLimit?: number): string {
  const counts = SECTION_ORDER.map(
    (section) => `${packet[section].length} ${CLAIM_STATUS_LABELS[STATUS_BY_SECTION[section]].toLowerCase()}`,
  ).join(" · ");
  const branch = (checkout: { branch?: string | undefined }, fallback: string) =>
    checkout.branch ? ` (${escapeMarkdownText(excerpt(checkout.branch, textLimit))}, ` : ` (${fallback}, `;
  return [
    `# Resume: ${escapeMarkdownText(excerpt(packet.task.title, textLimit))}`,
    "",
    `**Goal:** ${escapeMarkdownText(excerpt(packet.task.goal, textLimit))}`,
    `**Source:** \`${packet.sourceCheckout.head}\`${branch(packet.sourceCheckout, "no branch")}${packet.sourceCheckout.worktreeState})`,
    packet.targetCheckout.head === null
      ? "**Target:** unknown checkout (Git inspection was incomplete)"
      : `**Target:** \`${packet.targetCheckout.head}\`${branch(packet.targetCheckout, "no branch")}${packet.targetCheckout.worktreeState})`,
    `**Results:** ${counts}`,
    "",
    "## Recommended next action",
    "",
    quoteBlock(excerpt(top.text, textLimit)),
    top.source === "none" ? "" : `(${top.source === "verifier" ? "from the verifier" : "from the checkpoint author"})`,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function rankingBlock(ranking: RankingView, packet: ResumePacket): string {
  if (ranking.focusOrder.length === 0 && ranking.recommendedActionText === undefined) return "";
  const byId = new Map<string, ClaimResult>();
  for (const section of SECTION_ORDER) {
    for (const result of packet[section]) byId.set(result.claimId, result);
  }
  const lines = ["## Suggested focus order", "", "AI-suggested reading order; verdicts and evidence are unchanged above.", ""];
  ranking.focusOrder.forEach((id, index) => {
    const result = byId.get(id);
    if (result) lines.push(`${index + 1}. \`${id}\` — \`${result.reasonCode}\` (${CLAIM_STATUS_LABELS[result.status]})`);
  });
  if (ranking.recommendedActionText !== undefined) {
    lines.push("", quoteBlock(`AI suggestion: ${ranking.recommendedActionText}`));
  }
  return lines.join("\n");
}

export function renderResumeMarkdown(packet: ResumePacket, checkpoint: Checkpoint, options: RenderOptions = {}): RenderedPacket {
  const budgetBytes = options.budgetBytes ?? RESUME_BUDGET_BYTES;
  if (!Number.isSafeInteger(budgetBytes) || budgetBytes < 1) throw new ResumeBudgetError("Expected a positive byte budget.");
  const bytesOf = (value: string) => Buffer.byteLength(value, "utf8");
  const top = selectTopAction(packet, checkpoint);
  let header = headerBlock(packet, top);
  let ranking = options.ranking ? rankingBlock(options.ranking, packet) : "";
  let authoringAgent = escapeMarkdownText(checkpoint.authoringAgent);
  let shortened = false;
  const mode = options.mode ?? (options.ranking ? "gemini" : "none");
  const rankingNote = mode === "fallback" ? `fallback (${options.fallbackReason ?? "provider-error"})` : mode;
  const entries: PacketEntries = {
    carryForward: packet.carryForward.map(renderEntry),
    recheck: packet.recheck.map(renderEntry),
    pendingOrHistorical: packet.pendingOrHistorical.map(renderEntry),
    evidenceGaps: packet.evidenceGaps.map(renderEntry),
    author: [
      renderAuthorList("Constraints", checkpoint.constraints),
      renderAuthorList("Failed attempts", checkpoint.failedAttempts),
      renderAuthorList("Checkpoint next actions", checkpoint.nextActions),
    ].filter(Boolean),
  };
  const groups = [...FILL_ORDER, "author"] as const;
  const emptyMessage = (group: EntryGroup) => {
    if (entries[group].length > 0) return "_Withheld by budget._";
    return group === "author" ? "_None recorded._" : "_No claims._";
  };

  function assemble(included: PacketEntries, omitted?: OmissionCounts): string {
    const parts = [header];
    if (ranking) parts.push("", ranking);
    for (const section of SECTION_ORDER) {
      parts.push("", `## ${SECTION_TITLES[section]} (${entries[section].length})`, "");
      parts.push(included[section].join("\n") || emptyMessage(section));
    }
    parts.push("", "## Author context", "", included.author.join("\n\n") || emptyMessage("author"));
    parts.push("", `Checkpoint authoring agent: ${authoringAgent}`, "");

    if (omitted) {
      const count = groups.reduce((total, group) => total + omitted[group], 0);
      const breakdown = groups
        .filter((group) => omitted[group] > 0)
        .map((group) => `${omitted[group]} ${group === "author" ? "author" : SECTION_TITLES[group].toLowerCase()}`)
        .join(", ");
      parts.push("## Omitted entries", "");
      if (count > 0) {
        parts.push(`${count} ${count === 1 ? "entry" : "entries"} omitted under the ${budgetBytes}-byte budget (${breakdown}).`, "");
      }
      if (shortened) parts.push(`Header or ranking details shortened under the ${budgetBytes}-byte budget.`, "");
      if (options.reportRef) parts.push(`Full results: [Open the full JSON report](<${options.reportRef}>)`, "");
    }

    parts.push("---", `_Resume packet for checkpoint \`${packet.checkpointId}\` · ranking: \`${rankingNote}\`._`);
    return `${parts.join("\n")}\n`;
  }

  const complete = assemble(entries);
  const completeBytes = bytesOf(complete);
  if (completeBytes <= budgetBytes) {
    return {
      markdown: complete,
      omitted: { carryForward: 0, recheck: 0, pendingOrHistorical: 0, evidenceGaps: 0, author: 0 },
      bytes: completeBytes,
      spilled: false,
    };
  }

  const included: PacketEntries = { carryForward: [], recheck: [], pendingOrHistorical: [], evidenceGaps: [], author: [] };
  const omitted: OmissionCounts = {
    carryForward: entries.carryForward.length,
    recheck: entries.recheck.length,
    pendingOrHistorical: entries.pendingOrHistorical.length,
    evidenceGaps: entries.evidenceGaps.length,
    author: entries.author.length,
  };

  // Reserve the exact empty packet, including the longest omission summary
  // and report link. Filling sections can only shorten the summary.
  let used = bytesOf(assemble(included, omitted));
  if (used > budgetBytes && ranking) {
    ranking = "";
    shortened = true;
    used = bytesOf(assemble(included, omitted));
  }
  let textLimit = Math.floor(budgetBytes / 4);
  while (used > budgetBytes) {
    shortened = true;
    header = headerBlock(packet, top, textLimit);
    authoringAgent = escapeMarkdownText(excerpt(checkpoint.authoringAgent, textLimit));
    used = bytesOf(assemble(included, omitted));
    if (used > budgetBytes && textLimit === 0) throw new ResumeBudgetError("The resume packet cannot fit its byte budget.");
    textLimit = Math.floor(textLimit / 2);
  }

  for (const group of groups) {
    for (const entry of entries[group]) {
      const separator = group === "author" ? 2 : 1;
      const cost = bytesOf(entry) + (included[group].length === 0 ? -bytesOf(emptyMessage(group)) : separator);
      if (used + cost > budgetBytes) continue;
      included[group].push(entry);
      omitted[group] -= 1;
      used += cost;
    }
  }

  const markdown = assemble(included, omitted);
  const bytes = bytesOf(markdown);
  if (bytes > budgetBytes) throw new ResumeBudgetError("The resume packet cannot fit its byte budget.");
  return { markdown, omitted, bytes, spilled: true };
}
