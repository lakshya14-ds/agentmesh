#!/usr/bin/env node
import { Command, CommanderError } from "commander";
import { ZodError } from "zod";
import { writeFile } from "node:fs/promises";
import { stderr, stdout, cwd } from "node:process";
import { AiExtractionError } from "@agentmesh/ai";
import { MAX_RECONCILIATION_REPORT_BYTES, CLI_EXIT_CODES } from "@agentmesh/contracts";
import { resolveCheckpointRoute, runAiCheckpoint } from "./ai-checkpoint.js";
import { captureCheck, captureCheckpoint } from "./capture.js";
import { registerContributionCommands } from "./contribution-commands.js";
import { contributionHandlers } from "./contribution.js";
import { registerDependencyReceiptCommand } from "./dependency-receipt-commands.js";
import { registerReviewDeltaCommands } from "./review-delta-commands.js";
import { reviewDeltaHandlers } from "./review-delta.js";
import { reconcile, type ReconcileOptions } from "./reconcile.js";
import { runResume } from "./resume.js";
import { registerSameTestReplay } from "./same-test-replay-command.js";
import { registerUndoPreviewCommand } from "./undo-preview-command.js";
import { registerMergeRehearsal } from "./merge-rehearsal-command.js";
import { GitRepository } from "./git.js";
import { InputError, LocalStore, readJson } from "./store.js";
import { verifyCheckpoint } from "./verify.js";

async function openWorkspace(forWrite = false) {
  const repo = await GitRepository.open(cwd());
  if (forWrite && !await repo.permitsLocalState()) {
    throw new InputError("Add .agentmesh/ to Git ignore rules and keep it untracked before storing local state.");
  }
  return { repo, store: new LocalStore(repo.root) };
}

const program = new Command().name("agentmesh").description("Capture and verify local coding-agent handoffs");
program.exitOverride().showHelpAfterError().allowExcessArguments(false);

program.command("init").description("Initialize local state").action(async () => {
  const { store } = await openWorkspace(true);
  await store.init();
  stdout.write("AgentMesh state ready.\n");
});

program.command("checkpoint").description("Capture a structured handoff")
  .option("--input <path>", "Path to a v1 checkpoint draft (offline route)")
  .option("--notes <path>", "Path to operator-approved notes (AI route)")
  .option("--ai", "Submit the notes file to Gemini for draft extraction")
  .action(async (options: { input?: string; notes?: string; ai?: boolean }) => {
    const route = resolveCheckpointRoute(options);
    const { repo, store } = await openWorkspace(true);
    if (route.kind === "input") {
      const draft = await readJson(route.input);
      const checkpoint = await captureCheckpoint(repo, store, draft);
      stdout.write(`${checkpoint.id}\n`);
    } else {
      const checkpoint = await runAiCheckpoint(repo, store, route.notes);
      stdout.write(`${checkpoint.id}\n`);
    }
  });

program.command("check").description("Run an explicitly configured local check")
  .requiredOption("--name <name>", "Name in .agentmesh/checks.json")
  .option("--expect-head <commit>", "Require this clean receiving commit")
  .option("--expect-config <fingerprint>", "Require this check definition")
  .action(async ({ name, ...guard }: { name: string; expectHead?: string; expectConfig?: string }) => {
    const { repo, store } = await openWorkspace(true);
    const evidence = await captureCheck(repo, store, name, guard);
    stdout.write(JSON.stringify(evidence, null, 2) + "\n");
    process.exitCode = evidence.outcome.exitCode ?? CLI_EXIT_CODES.inspectionOrIo;
  });

program.command("reconcile <leftId> <rightId>").description("Verify two checkpoints on this receiving checkout")
  .option("--left-worktree <path>", "Linked worktree holding the left checkpoint")
  .option("--right-worktree <path>", "Linked worktree holding the right checkpoint")
  .option("--receipt <id>", "Link a local receiving check receipt")
  .option("--out <path>", "Write JSON to a new file instead of stdout")
  .action(async (leftId: string, rightId: string, options: ReconcileOptions) => {
    const { repo } = await openWorkspace();
    const report = await reconcile(repo, leftId, rightId, options);
    const json = JSON.stringify(report, null, 2) + "\n";
    if (Buffer.byteLength(json) > MAX_RECONCILIATION_REPORT_BYTES) throw new InputError("Report exceeds 2 MiB");
    if (options.out) await writeFile(options.out, json, { flag: "wx", mode: 0o600 });
    else stdout.write(json);
    if (report.inspection === "incomplete") process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
  });

program.command("resume <id>").description("Compile a Markdown resume packet for the receiving checkout")
  .option("--out <path>", "Write Markdown to a new file instead of stdout")
  .option("--report-out <path>", "Write the full JSON report to a new file (required when entries spill over budget)")
  .option("--ai", "Ask Gemini to suggest a focus order; falls back to the deterministic packet on failure")
  .action(async (id: string, { out, reportOut, ai }: { out?: string; reportOut?: string; ai?: boolean }) => {
    const { repo, store } = await openWorkspace();
    const result = await runResume(repo, store, id, { out, reportOut, ai });
    if (!out) stdout.write(result.markdown);
    if (result.inspectionFailed) {
      stderr.write("Git inspection was incomplete. The packet contains the available results.\n");
      process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
    }
  });

program.command("verify <id>").description("Verify a handoff against the receiving checkout")
  .option("--out <path>", "Write JSON to a new file instead of stdout")
  .action(async (id: string, { out }: { out?: string }) => {
    const { repo, store } = await openWorkspace();
    const { report, inspectionFailed } = await verifyCheckpoint(repo, store, id);
    const contents = JSON.stringify(report, null, 2) + "\n";
    if (out) await writeFile(out, contents, { flag: "wx", mode: 0o600 });
    else stdout.write(contents);
    if (inspectionFailed) {
      stderr.write("Git inspection was incomplete. The report contains the available results.\n");
      process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
    }
  });

registerContributionCommands(program, openWorkspace, contributionHandlers);
registerReviewDeltaCommands(program, openWorkspace, reviewDeltaHandlers);
registerDependencyReceiptCommand(program, openWorkspace);
registerSameTestReplay(program, openWorkspace);
registerUndoPreviewCommand(program, openWorkspace);
registerMergeRehearsal(program, openWorkspace);

try {
  await program.parseAsync();
} catch (error) {
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode === 0 ? 0 : CLI_EXIT_CODES.invalidInput;
  } else if (error instanceof AiExtractionError) {
    stderr.write(`${error.message}\n`);
    stderr.write("No checkpoint was created. Recover offline with `agentmesh checkpoint --input <file>` using a structured v1 draft.\n");
    process.exitCode = error.code === "missing-api-key" || error.code === "oversized-input"
      ? CLI_EXIT_CODES.invalidInput
      : CLI_EXIT_CODES.inspectionOrIo;
  } else if (error instanceof InputError || error instanceof ZodError) {
    const message = error instanceof ZodError
      ? error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("\n")
      : error.message;
    stderr.write(`${message}\n`);
    process.exitCode = CLI_EXIT_CODES.invalidInput;
  } else {
    stderr.write(`${error instanceof Error ? error.message : "AgentMesh could not complete the operation"}\n`);
    process.exitCode = CLI_EXIT_CODES.inspectionOrIo;
  }
}
