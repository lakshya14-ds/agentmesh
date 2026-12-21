import { stdout } from "node:process";
import { Option, type Command } from "commander";
import {
  CLI_EXIT_CODES, contributionReviewActionSchema, recordIdSchema,
  type ContributionCheckReceipt, type ContributionReviewAction,
} from "@agentmesh/contracts";
import type { CheckGuard } from "./capture.js";
import type { GitRepository } from "./git.js";
import type { LocalStore } from "./store.js";

type Workspace = { repo: GitRepository; store: LocalStore };
type Begin = { task: string; title: string; goal: string };
type Declaration<Role> = { task: string; tool: string; role: Role };
type RecordEdit = Declaration<"implement"> & { base: string; head: string; paths?: string[]; singleWriter?: boolean };
type RecordReview = Declaration<"review"> & { at: string; action: ContributionReviewAction };
type RunCheck = Declaration<"check-run"> & CheckGuard & { name: string };
type ExportReceipt = { task: string; out: string; mdOut: string; checkpoint?: string[] };

export interface ContributionHandlers {
  begin(workspace: Workspace, options: Begin): Promise<string>;
  recordEdit(workspace: Workspace, options: RecordEdit): Promise<string>;
  recordReview(workspace: Workspace, options: RecordReview): Promise<string>;
  runCheck(workspace: Workspace, options: RunCheck): Promise<ContributionCheckReceipt>;
  exportReceipt(workspace: Workspace, options: ExportReceipt): Promise<void>;
}

function roleOption(role: "implement" | "review" | "check-run") {
  return new Option("--role <role>", "Operator-declared role").choices([role]).makeOptionMandatory();
}

/** Install the command group only when the feature's handlers are available. */
export function registerContributionCommands(
  program: Command,
  openWorkspace: (forWrite?: boolean) => Promise<Workspace>,
  handlers: ContributionHandlers,
): void {
  const contribution = program.command("contribution").description("Record and export task contributions");

  contribution.command("begin")
    .requiredOption("--task <id>", "Task ID")
    .requiredOption("--title <title>", "Task title")
    .requiredOption("--goal <goal>", "Task goal")
    .action(async (options: Begin) => {
      recordIdSchema.parse(options.task);
      stdout.write(`${await handlers.begin(await openWorkspace(true), options)}\n`);
    });

  contribution.command("record-edit")
    .requiredOption("--task <id>", "Task ID")
    .requiredOption("--tool <label>", "Operator-declared tool")
    .addOption(roleOption("implement"))
    .requiredOption("--base <commit>", "Full base commit ID")
    .requiredOption("--head <commit>", "Full edited checkout commit ID")
    .option("--paths <path...>", "Literal repository-relative paths in task scope")
    .option("--single-writer", "Declare that the named tool produced the edits in this range")
    .action(async (options: RecordEdit) => {
      recordIdSchema.parse(options.task);
      stdout.write(`${await handlers.recordEdit(await openWorkspace(true), options)}\n`);
    });

  contribution.command("record-review")
    .requiredOption("--task <id>", "Task ID")
    .requiredOption("--tool <label>", "Operator-declared tool")
    .addOption(roleOption("review"))
    .requiredOption("--at <commit>", "Full reviewed checkout commit ID")
    .addOption(new Option("--action <action>", "Declared review action")
      .choices(contributionReviewActionSchema.options).makeOptionMandatory())
    .action(async (options: RecordReview) => {
      recordIdSchema.parse(options.task);
      stdout.write(`${await handlers.recordReview(await openWorkspace(true), options)}\n`);
    });

  contribution.command("run-check")
    .requiredOption("--task <id>", "Task ID")
    .requiredOption("--tool <label>", "Operator-declared tool")
    .addOption(roleOption("check-run"))
    .requiredOption("--name <name>", "Name in .agentmesh/checks.json")
    .option("--expect-head <commit>", "Require this clean receiving commit")
    .option("--expect-config <fingerprint>", "Require this check definition")
    .action(async (options: RunCheck) => {
      recordIdSchema.parse(options.task);
      const receipt = await handlers.runCheck(await openWorkspace(true), options);
      stdout.write(JSON.stringify(receipt, null, 2) + "\n");
      process.exitCode = receipt.outcome.exitCode ?? CLI_EXIT_CODES.inspectionOrIo;
    });

  contribution.command("export")
    .requiredOption("--task <id>", "Task ID")
    .requiredOption("--out <path>", "New JSON output file")
    .requiredOption("--md-out <path>", "New Markdown output file")
    .option("--checkpoint <id...>", "Optional IDs of local checkpoints for this session")
    .action(async (options: ExportReceipt) => {
      recordIdSchema.parse(options.task);
      for (const id of options.checkpoint ?? []) recordIdSchema.parse(id);
      await handlers.exportReceipt(await openWorkspace(), options);
    });
}
