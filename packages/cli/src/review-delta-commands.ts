import { writeFile } from "node:fs/promises";
import { stdout } from "node:process";
import type { Command } from "commander";
import {
  CLI_EXIT_CODES, MAX_REVIEW_DELTA_REPORT_BYTES, gitObjectIdSchema, recordIdSchema, reviewDeltaPathsSchema,
  reviewDeltaReportSchema, textSchema, type ReviewDeltaReport,
} from "@agentmesh/contracts";
import type { GitRepository } from "./git.js";
import { InputError, type LocalStore } from "./store.js";

export type ReviewDeltaWorkspace = { repo: GitRepository; store: LocalStore };
export type ReviewDeltaMarkOptions = { task: string; at: string; reviewer: string; paths: string[]; checkpoint?: string };

export interface ReviewDeltaHandlers {
  mark(workspace: ReviewDeltaWorkspace, options: ReviewDeltaMarkOptions): Promise<string>;
  compare(workspace: ReviewDeltaWorkspace, markerId: string): Promise<ReviewDeltaReport>;
}

/** Register once the feature handlers are available. */
export function registerReviewDeltaCommands(
  program: Command,
  openWorkspace: (forWrite?: boolean) => Promise<ReviewDeltaWorkspace>,
  handlers: ReviewDeltaHandlers,
): void {
  const review = program.command("review-delta").description("Record and compare a human review scope");

  review.command("mark")
    .requiredOption("--task <id>", "Existing local task ID")
    .requiredOption("--at <sha>", "Full reviewed checkout commit ID")
    .requiredOption("--reviewer <label>", "Operator-declared reviewer")
    .requiredOption("--paths <path...>", "Literal repository-relative reviewed paths")
    .option("--checkpoint <id>", "Local checkpoint captured at the reviewed commit")
    .action(async (options: ReviewDeltaMarkOptions) => {
      recordIdSchema.parse(options.task);
      gitObjectIdSchema.parse(options.at);
      textSchema.parse(options.reviewer);
      reviewDeltaPathsSchema.parse(options.paths);
      if (options.checkpoint !== undefined) recordIdSchema.parse(options.checkpoint);
      const id = await handlers.mark(await openWorkspace(true), options);
      stdout.write(`${id}\n`);
    });

  review.command("compare <marker-id>")
    .option("--out <json-path>", "Write JSON to a new file instead of stdout")
    .action(async (markerId: string, { out }: { out?: string }) => {
      recordIdSchema.parse(markerId);
      const report = reviewDeltaReportSchema.parse(await handlers.compare(await openWorkspace(), markerId));
      const json = JSON.stringify(report, null, 2) + "\n";
      if (Buffer.byteLength(json) > MAX_REVIEW_DELTA_REPORT_BYTES) throw new InputError("Report exceeds 2 MiB");
      if (out !== undefined) await writeFile(out, json, { flag: "wx", mode: 0o600 });
      else stdout.write(json);
      if (report.ancestry === "inspection-failed") process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
    });
}
