import { lstat } from "node:fs/promises";
import type { Command } from "commander";
import { CLI_EXIT_CODES, MAX_MERGE_REHEARSAL_BYTES, isMergeRehearsalComplete } from "@agentmesh/contracts";
import type { GitRepository } from "./git.js";
import { mergeRehearsal, type MergeRehearsalOptions } from "./merge-rehearsal.js";
import { resolveReceiptOutput, writeReceiptFile } from "./receipt-output.js";
import { InputError, hasCode, type LocalStore } from "./store.js";

export function registerMergeRehearsal(
  program: Command, openWorkspace: () => Promise<{ repo: GitRepository; store: LocalStore }>,
): void {
  program.command("merge-rehearsal").description("Check two pinned commits and their disposable trial merge")
    .requiredOption("--left <full-sha>", "Full commit ID to check out as the base of the trial")
    .requiredOption("--right <full-sha>", "Full incoming commit ID")
    .requiredOption("--name <named-check>", "Explicitly run this configured local check")
    .option("--out <json-path>", "Write a new JSON file instead of stdout")
    .action(async (options: MergeRehearsalOptions & { out?: string }) => {
      const { repo, store } = await openWorkspace();
      const output = options.out === undefined ? undefined : await resolveReceiptOutput(repo, options.out);
      if (output !== undefined) {
        const exists = await lstat(output).catch((error: unknown) => {
          if (hasCode(error, "ENOENT")) return null;
          throw error;
        });
        if (exists) throw new InputError("RECEIPT_OUTPUT_EXISTS: choose a new output filename.");
      }
      const receipt = await mergeRehearsal(repo, store, options);
      const json = JSON.stringify(receipt, null, 2) + "\n";
      if (Buffer.byteLength(json) > MAX_MERGE_REHEARSAL_BYTES) throw new Error("RECEIPT_OVERSIZED: receipt exceeds 2 MiB.");
      if (output === undefined) process.stdout.write(json);
      else await writeReceiptFile(output, json).catch((error: unknown) => {
        if (hasCode(error, "EEXIST")) throw new InputError("RECEIPT_OUTPUT_EXISTS: choose a new output filename.");
        throw error;
      });
      if (!isMergeRehearsalComplete(receipt)) process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
    });
}
