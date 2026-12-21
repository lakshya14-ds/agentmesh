import { lstat } from "node:fs/promises";
import type { Command } from "commander";
import { CLI_EXIT_CODES, MAX_SAME_TEST_REPLAY_BYTES } from "@agentmesh/contracts";
import type { GitRepository } from "./git.js";
import { resolveReceiptOutput, writeReceiptFile } from "./receipt-output.js";
import { sameTestReplay, type SameTestReplayOptions } from "./same-test-replay.js";
import { hasCode, InputError, type LocalStore } from "./store.js";

export function registerSameTestReplay(
  program: Command, openWorkspace: () => Promise<{ repo: GitRepository; store: LocalStore }>,
): void {
  program.command("same-test-replay").description("Run one pinned test artifact on two disposable checkouts")
    .requiredOption("--base <sha>", "Full base commit ID")
    .requiredOption("--head <sha>", "Full receiving commit ID")
    .requiredOption("--test-at <sha>", "Full commit containing the selected test artifact")
    .requiredOption("--test-path <path>", "Literal repo-relative test file")
    .requiredOption("--name <named-check>", "Trusted local Node test definition")
    .requiredOption("--expect-failure <test-id>", "Exact top-level test name expected to fail on base")
    .option("--out <json-path>", "Write the comparison to a new file instead of stdout")
    .action(async (options: SameTestReplayOptions & { out?: string }) => {
      const { repo, store } = await openWorkspace();
      const output = options.out === undefined ? undefined : await resolveReceiptOutput(repo, options.out);
      if (output !== undefined) {
        const exists = await lstat(output).catch((error: unknown) => {
          if (hasCode(error, "ENOENT")) return null;
          throw error;
        });
        if (exists) throw new InputError("RECEIPT_OUTPUT_EXISTS: choose a new output filename.");
      }
      const receipt = await sameTestReplay(repo, store, options);
      const json = JSON.stringify(receipt, null, 2) + "\n";
      if (Buffer.byteLength(json) > MAX_SAME_TEST_REPLAY_BYTES) throw new InputError("Receipt exceeds 2 MiB.");
      if (output === undefined) process.stdout.write(json);
      else await writeReceiptFile(output, json);
      if (receipt.comparison.verdict === "inconclusive" || receipt.base.cleanup === "failed" || receipt.head.cleanup === "failed") {
        process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
      }
    });
}
