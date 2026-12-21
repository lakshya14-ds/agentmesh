
import type { Command } from "commander";
import {
  CLI_EXIT_CODES, MAX_DEPENDENCY_RECEIPT_BYTES, dependencyRationaleInputSchema,
  gitObjectIdSchema, recordIdSchema,
} from "@agentmesh/contracts";
import { createDependencyReceipt } from "./dependency-receipt.js";
import type { GitRepository } from "./git.js";
import { resolveReceiptOutput, writeReceiptFile } from "./receipt-output.js";
import { InputError, hasCode, readJson } from "./store.js";

type Options = { task: string; base: string; head: string; rationale?: string; out?: string };

export async function writeDependencyReceipt(repo: GitRepository, out: string, json: string): Promise<void> {
  await writeReceiptFile(await resolveReceiptOutput(repo, out), json);
}

async function readRationale(path: string) {
  try {
    return dependencyRationaleInputSchema.parse(await readJson(path));
  } catch (error) {
    if (hasCode(error, "ENOENT")) throw new InputError("RATIONALE_FILE_MISSING: provide an existing rationale JSON file.");
    throw error;
  }
}

export function registerDependencyReceiptCommand(
  program: Command, openWorkspace: () => Promise<{ repo: GitRepository }>,
): void {
  program.command("dependency-receipt").description("Compare direct dependency declarations between two commits")
    .requiredOption("--task <id>", "Existing local contribution task ID")
    .requiredOption("--base <sha>", "Full base commit ID")
    .requiredOption("--head <sha>", "Full receiving commit ID")
    .option("--rationale <json-path>", "Operator declarations linked to local contribution records")
    .option("--out <json-path>", "Write JSON to a new file instead of stdout")
    .action(async (options: Options) => {
      recordIdSchema.parse(options.task);
      gitObjectIdSchema.parse(options.base);
      gitObjectIdSchema.parse(options.head);
      const rationale = options.rationale === undefined ? undefined : await readRationale(options.rationale);
      const { repo } = await openWorkspace();
      const receipt = await createDependencyReceipt(repo, options.task, options.base, options.head, rationale);
      const json = JSON.stringify(receipt, null, 2) + "\n";
      if (Buffer.byteLength(json) > MAX_DEPENDENCY_RECEIPT_BYTES) throw new InputError("Receipt exceeds 2 MiB.");
      if (options.out === undefined) process.stdout.write(json);
      else await writeDependencyReceipt(repo, options.out, json);
      if (receipt.comparison.status !== "complete") process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
    });
}
