import { lstat, unlink, writeFile } from "node:fs/promises";
import type { Command } from "commander";
import { CLI_EXIT_CODES, gitObjectIdSchema, recordIdSchema } from "@agentmesh/contracts";
import type { GitRepository } from "./git.js";
import { resolveReceiptOutput, writeReceiptFile } from "./receipt-output.js";
import { InputError, hasCode } from "./store.js";
import { MAX_UNDO_PREVIEW_BYTES, createUndoPreview, type UndoPreviewReport } from "./undo-preview.js";

type Options = {
  task: string;
  record: string;
  commit: string;
  target: string;
  out?: string;
  patchOut?: string;
};

async function ensureAbsent(path: string, label: string): Promise<void> {
  const existing = await lstat(path).catch((error: unknown) => {
    if (hasCode(error, "ENOENT")) return null;
    throw error;
  });
  if (existing) throw new InputError(`${label}: choose a new output filename.`);
}

export function undoPreviewExitCode(report: UndoPreviewReport): number {
  if (report.cleanup.preview === "failed" || report.cleanup.validation === "failed") {
    return CLI_EXIT_CODES.inspectionOrIo;
  }
  if (report.outcome === "inspection-failed" || report.reasonCode === "HISTORY_INCOMPLETE") {
    return CLI_EXIT_CODES.inspectionOrIo;
  }
  if (report.outcome === "refused") return CLI_EXIT_CODES.invalidInput;
  return CLI_EXIT_CODES.success;
}

export function registerUndoPreviewCommand(
  program: Command,
  openWorkspace: () => Promise<{ repo: GitRepository }>,
): void {
  program.command("undo-preview")
    .description("Preview reversing one recorded single-parent commit in a disposable checkout")
    .requiredOption("--task <id>", "Existing local contribution task ID")
    .requiredOption("--record <id>", "Existing AM-25 implement record ID")
    .requiredOption("--commit <full-sha>", "Full selected commit ID matching the record head")
    .requiredOption("--target <full-sha>", "Full receiving target commit ID")
    .option("--out <json-path>", "Write JSON report to a new file instead of stdout")
    .option("--patch-out <patch-path>", "Write the validated patch to a new file when reversal is clean")
    .action(async (options: Options) => {
      recordIdSchema.parse(options.task);
      recordIdSchema.parse(options.record);
      gitObjectIdSchema.parse(options.commit);
      gitObjectIdSchema.parse(options.target);

      const { repo } = await openWorkspace();
      const reportPath = options.out === undefined ? undefined : await resolveReceiptOutput(repo, options.out);
      const patchPath = options.patchOut === undefined ? undefined : await resolveReceiptOutput(repo, options.patchOut);
      if (reportPath !== undefined) await ensureAbsent(reportPath, "RECEIPT_OUTPUT_EXISTS");
      if (patchPath !== undefined) await ensureAbsent(patchPath, "PATCH_OUTPUT_EXISTS");
      if (reportPath !== undefined && patchPath !== undefined && reportPath === patchPath) {
        throw new InputError("OUTPUT_PATHS_COLLIDE: --out and --patch-out must be distinct files.");
      }

      const { report, patchBytes } = await createUndoPreview(repo, {
        task: options.task,
        record: options.record,
        commit: options.commit,
        target: options.target,
        patchExported: patchPath !== undefined,
      });

      const json = JSON.stringify(report, null, 2) + "\n";
      if (Buffer.byteLength(json, "utf8") > MAX_UNDO_PREVIEW_BYTES) {
        throw new InputError("Report exceeds 2 MiB.");
      }
      const wrotePatch = patchPath !== undefined && patchBytes !== null && report.outcome === "clean";
      if (wrotePatch) {
        await writeFile(patchPath, patchBytes, { flag: "wx", mode: 0o600 });
      }
      try {
        if (reportPath === undefined) process.stdout.write(json);
        else await writeReceiptFile(reportPath, json);
      } catch (error) {
        if (wrotePatch && patchPath !== undefined) await unlink(patchPath).catch(() => undefined);
        throw error;
      }

      process.exitCode = undoPreviewExitCode(report);
    });
}
