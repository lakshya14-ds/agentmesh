#!/usr/bin/env node
import { Command, CommanderError } from "commander";
import { ZodError } from "zod";
import { writeFile } from "node:fs/promises";
import { stderr, stdout, cwd } from "node:process";
import { CLI_EXIT_CODES } from "@agentmesh/contracts";
import { captureCheck, captureCheckpoint } from "./capture.js";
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
  .requiredOption("--input <path>", "Path to a v1 checkpoint draft")
  .action(async ({ input }: { input: string }) => {
    const draft = await readJson(input);
    const { repo, store } = await openWorkspace(true);
    const checkpoint = await captureCheckpoint(repo, store, draft);
    stdout.write(`${checkpoint.id}\n`);
  });

program.command("check").description("Run an explicitly configured local check")
  .requiredOption("--name <name>", "Name in .agentmesh/checks.json")
  .action(async ({ name }: { name: string }) => {
    const { repo, store } = await openWorkspace(true);
    const evidence = await captureCheck(repo, store, name);
    stdout.write(JSON.stringify(evidence, null, 2) + "\n");
    process.exitCode = evidence.outcome.exitCode ?? CLI_EXIT_CODES.inspectionOrIo;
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

try {
  await program.parseAsync();
} catch (error) {
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode === 0 ? 0 : CLI_EXIT_CODES.invalidInput;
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
