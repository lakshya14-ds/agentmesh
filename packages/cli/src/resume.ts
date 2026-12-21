import { open, readFile, unlink } from "node:fs/promises";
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

async function writeResumeOutputs(options: RunResumeOptions, report: VerifyReport, markdown: string) {
  const created: string[] = [];
  async function writeNew(path: string, contents: string) {
    const file = await open(path, "wx", 0o600);
    created.push(path);
    try {
      await file.writeFile(contents, "utf8");
    } finally {
      await file.close();
    }
  }

  try {
    if (options.reportOut !== undefined) {
      await writeNew(options.reportOut, JSON.stringify(report, null, 2) + "\n");
      verifyReportSchema.parse(JSON.parse(await readFile(options.reportOut, "utf8")));
    }
    if (options.out !== undefined) await writeNew(options.out, markdown);
  } catch (error) {
    // Only paths exclusively created by this invocation belong to its rollback.
    const cleanup = await Promise.allSettled(created.map(path => unlink(path)));
    const failures = cleanup.filter(result => result.status === "rejected");
    if (failures.length) {
      throw new AggregateError([error, ...failures.map(result => result.reason)], "Resume export failed and rollback was incomplete.", { cause: error });
    }
    throw error;
  }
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

  await writeResumeOutputs(options, report, markdown);

  const omitted: Record<string, number> = { ...rendered.omitted };
  if (spilled) {
    stderr.write("Packet budget spilled over; omission counts and the full-report reference are in the packet.\n");
  }
  return { markdown, packet, report, mode, fallbackReason, omitted, spilled, inspectionFailed };
}
