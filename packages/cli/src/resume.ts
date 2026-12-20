import { readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { stderr } from "node:process";
import { pathToFileURL } from "node:url";
import {
  buildRankingInput,
  buildResumePacket,
  createGeminiProvider,
  rankResume,
  renderResumeMarkdown,
  ResumeBudgetError,
  type ExtractionProvider,
  type RankingView,
} from "@agentmesh/ai";
import { verifyReportSchema, type ResumePacket, type VerifyReport } from "@agentmesh/contracts";
import type { GitRepository } from "./git.js";
import { InputError, type LocalStore } from "./store.js";
import { verifyCheckpoint } from "./verify.js";

export type ResumeMode = "none" | "gemini" | "fallback";

export type RunResumeOptions = {
  out?: string | undefined;
  reportOut?: string | undefined;
  ai?: boolean | undefined;
  provider?: ExtractionProvider | undefined;
};

export type RunResumeResult = {
  markdown: string;
  packet: ResumePacket;
  report: VerifyReport;
  mode: ResumeMode;
  /** Short machine-readable fallback category; never raw provider content. */
  fallbackReason?: string | undefined;
  omitted: Record<string, number>;
  spilled: boolean;
  inspectionFailed: boolean;
};

function fallbackReasonFor(error: unknown): string {
  if (error !== null && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return "provider-error";
}

async function writeExclusiveJson(path: string, report: VerifyReport): Promise<VerifyReport> {
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  // Validate what this run actually wrote before the packet may reference it.
  return verifyReportSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

function fullReportLink(reportPath: string, packetPath?: string): string {
  const absoluteReport = resolve(reportPath);
  if (packetPath === undefined) return pathToFileURL(absoluteReport).href;
  const fromPacket = relative(dirname(resolve(packetPath)), absoluteReport);
  return isAbsolute(fromPacket)
    ? pathToFileURL(absoluteReport).href
    : fromPacket.split(sep).map(encodeURIComponent).join("/");
}

/**
 * Compile the deterministic v1 resume packet for a checkpoint verified
 * against the current checkout. Optional AI ranking only reorders known
 * claims or selects among locally enumerated actions; every verdict, reason
 * and reference stays local. Any AI failure falls back to the deterministic
 * packet with a stderr disclosure.
 */
export async function runResume(
  repo: GitRepository,
  store: LocalStore,
  id: string,
  options: RunResumeOptions = {},
): Promise<RunResumeResult> {
  const { report, inspectionFailed } = await verifyCheckpoint(repo, store, id);
  const checkpoint = await store.readCheckpoint(id);
  const packet = buildResumePacket(report, checkpoint);

  let mode: ResumeMode = "none";
  let ranking: RankingView | undefined;
  let fallbackReason: string | undefined;
  if (options.ai === true) {
    try {
      const provider = options.provider ?? createGeminiProvider();
      const input = buildRankingInput(packet, checkpoint);
      const result = await rankResume(input, { provider });
      const recommended = result.recommendedActionId
        ? input.actions.find((action) => action.id === result.recommendedActionId)
        : undefined;
      if (result.focusOrder.length === 0 && recommended === undefined) {
        mode = "fallback";
        fallbackReason = "empty-ranking";
      } else {
        mode = "gemini";
        ranking = { focusOrder: result.focusOrder, recommendedActionText: recommended?.text };
      }
    } catch (error) {
      mode = "fallback";
      fallbackReason = fallbackReasonFor(error);
    }
  }
  if (mode === "fallback") {
    stderr.write(`AI ranking unavailable (${fallbackReason}); using the deterministic packet.\n`);
  }

  const reportRef = options.reportOut === undefined ? undefined : fullReportLink(options.reportOut, options.out);
  let rendered;
  try {
    rendered = renderResumeMarkdown(packet, checkpoint, { ranking, mode, fallbackReason, reportRef });
  } catch (error) {
    if (error instanceof ResumeBudgetError && reportRef !== undefined) {
      throw new InputError("The full-report link cannot fit the Markdown budget. Choose a shorter --report-out path.");
    }
    throw error;
  }
  const { markdown, spilled } = rendered;
  if (spilled && options.reportOut === undefined) {
    throw new InputError(
      "The packet exceeds its Markdown budget. Re-run with --report-out <path> so the omitted entries keep a real full-report reference.",
    );
  }

  if (options.reportOut !== undefined) {
    await writeExclusiveJson(options.reportOut, report);
  }
  if (options.out !== undefined) {
    await writeFile(options.out, markdown, { flag: "wx", mode: 0o600 });
  }

  const omitted: Record<string, number> = { ...rendered.omitted };
  if (spilled) {
    stderr.write("Packet budget spilled over; omission counts and the full-report reference are in the packet.\n");
  }
  return { markdown, packet, report, mode, fallbackReason, omitted, spilled, inspectionFailed };
}
