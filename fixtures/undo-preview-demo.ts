import { execFile } from "node:child_process";
import { appendFile, mkdir, mkdtemp, unlink, writeFile } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const runFile = promisify(execFile);
export const UNDO_PREVIEW_SPACED_PATH = "docs/feature notes.md";
export const UNDO_PREVIEW_CONFIG_PATH = "src/config.mjs";
export const UNDO_PREVIEW_LATIN1_PATH = "docs/cafe notes.md";
export const UNDO_PREVIEW_LATIN1_BASE_BYTES = Buffer.from("Baseline caf\xe9 note.\n", "latin1");
export const UNDO_PREVIEW_LATIN1_EDIT_BYTES = Buffer.from("Baseline caf\xe9 note.\nAdded r\xe9sum\xe9 entry.\n", "latin1");

export type UndoPreviewFixture = {
  root: string;
  base: string;
  commitA: string;
  commitB: string;
  commitConflict: string;
  commitMerge: string;
  commitDiverged: string;
  commitAlreadyReverted: string;
  commitLatin1Message: string;
  commitLatin1MessageTarget: string;
  commitLatin1PatchBase: string;
  commitLatin1Patch: string;
  commitLatin1PatchTarget: string;
  git: (args: string[], timestamp?: string) => Promise<string>;
};

export async function createUndoPreviewFixture(destination?: string): Promise<UndoPreviewFixture> {
  const root = destination ? resolve(destination) : await mkdtemp(join(tmpdir(), "agentmesh undo preview "));
  if (destination) await mkdir(root);
  const noGlobalConfig = process.platform === "win32" ? join(root, ".git", "no-global-config") : devNull;
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));

  async function git(args: string[], timestamp?: string): Promise<string> {
    const { stdout } = await runFile(
      "git",
      [
        "-c", "core.autocrlf=false",
        "-c", "core.filemode=false",
        "-c", "user.name=AgentMesh Fixture",
        "-c", "user.email=fixture@agentmesh.invalid",
        ...args,
      ],
      {
        cwd: root,
        env: {
          ...cleanEnv,
          GIT_CONFIG_GLOBAL: noGlobalConfig,
          GIT_CONFIG_NOSYSTEM: "1",
          ...(timestamp ? { GIT_AUTHOR_DATE: timestamp, GIT_COMMITTER_DATE: timestamp } : {}),
        },
        windowsHide: true,
        timeout: 15_000,
      },
    );
    return stdout.trim();
  }

  await git(["init", "--template=", "--object-format=sha1", "--initial-branch=main"]);
  await mkdir(join(root, ".git", "info"), { recursive: true });
  await appendFile(join(root, ".git", "info", "exclude"), "\n.agentmesh/\n");
  await mkdir(join(root, "docs"), { recursive: true });
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, ".gitattributes"), "* text eol=lf\n");
  await writeFile(join(root, UNDO_PREVIEW_SPACED_PATH), "# Feature notes\n\nBaseline summary.\n");
  await writeFile(
    join(root, UNDO_PREVIEW_CONFIG_PATH),
    [
      "export const settings = {",
      "  maxSeats: 10,",
      "  region: \"local\",",
      "  timeoutMs: 30000,",
      "  mode: \"strict\",",
      "  label: \"fixture\",",
      "  retries: 2,",
      "};",
      "",
    ].join("\n"),
  );
  await git(["add", "--", ".gitattributes", UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Base: establish config and spaced notes"], "2026-12-22T03:00:00Z");
  const base = await git(["rev-parse", "HEAD"]);

  // Adjacent commit A (selected for undo): changes maxSeats and updates the spaced notes file.
  await writeFile(join(root, UNDO_PREVIEW_SPACED_PATH), "# Feature notes\n\nBaseline summary.\nNote from fixture-agent-a.\n");
  await writeFile(
    join(root, UNDO_PREVIEW_CONFIG_PATH),
    [
      "export const settings = {",
      "  maxSeats: 6,",
      "  region: \"local\",",
      "  timeoutMs: 30000,",
      "  mode: \"strict\",",
      "  label: \"fixture\",",
      "  retries: 2,",
      "};",
      "",
    ].join("\n"),
  );
  await git(["add", "--", UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "A: lower maxSeats and append agent-a note"], "2026-12-22T03:01:00Z");
  const commitA = await git(["rev-parse", "HEAD"]);

  // Adjacent commit B (kept): changes a separate hunk (retries) and adds an unrelated file.
  await writeFile(
    join(root, UNDO_PREVIEW_CONFIG_PATH),
    [
      "export const settings = {",
      "  maxSeats: 6,",
      "  region: \"local\",",
      "  timeoutMs: 30000,",
      "  mode: \"strict\",",
      "  label: \"fixture\",",
      "  retries: 5,",
      "};",
      "",
    ].join("\n"),
  );
  await writeFile(join(root, "src/adjacent.mjs"), "export const adjacentFeature = true;\n");
  await git(["add", "--", UNDO_PREVIEW_CONFIG_PATH, "src/adjacent.mjs"]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "B: raise retries and add adjacent module"], "2026-12-22T03:02:00Z");
  const commitB = await git(["rev-parse", "HEAD"]);
  await git(["branch", "fixture-b", commitB]);

  // Conflict commit C: overwrites the exact lines modified by commit A on both files.
  await git(["switch", "--create", "conflict-branch", commitA]);
  await writeFile(join(root, UNDO_PREVIEW_SPACED_PATH), "# Feature notes\n\nBaseline summary.\nNote from fixture-agent-a revised by conflict.\n");
  await writeFile(
    join(root, UNDO_PREVIEW_CONFIG_PATH),
    [
      "export const settings = {",
      "  maxSeats: 8,",
      "  region: \"local\",",
      "  timeoutMs: 30000,",
      "  mode: \"strict\",",
      "  label: \"fixture\",",
      "  retries: 2,",
      "};",
      "",
    ].join("\n"),
  );
  await git(["add", "--", UNDO_PREVIEW_SPACED_PATH, UNDO_PREVIEW_CONFIG_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "C: overlapping edit on commit A lines"], "2026-12-22T03:03:00Z");
  const commitConflict = await git(["rev-parse", "HEAD"]);

  // Already-reverted commit: restores commit A's lines back to base so reversing A again is empty.
  await git(["switch", "--create", "already-reverted", commitA]);
  await git(["revert", "--no-commit", commitA]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Revert A explicitly"], "2026-12-22T03:04:00Z");
  const commitAlreadyReverted = await git(["rev-parse", "HEAD"]);

  // Diverged branch D from base (unrelated to commit A).
  await git(["switch", "--create", "diverged", base]);
  await writeFile(join(root, "diverged.txt"), "unrelated line of work\n");
  await git(["add", "--", "diverged.txt"]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "D: unrelated change from base"], "2026-12-22T03:05:00Z");
  const commitDiverged = await git(["rev-parse", "HEAD"]);

  // Merge commit M joining main (commitB) and diverged (commitDiverged).
  await git(["switch", "--create", "merge-branch", commitB]);
  await git(["merge", "--no-ff", "--no-verify", "--no-gpg-sign", "-m", "M: merge diverged into main", "diverged"], "2026-12-22T03:06:00Z");
  const commitMerge = await git(["rev-parse", "HEAD"]);

  // Regression 1: single-parent commit with ISO-8859-1 commitEncoding and raw 0xE9 byte in message.
  await git(["switch", "--create", "latin1-msg", base]);
  await writeFile(join(root, "src/latin1-msg.mjs"), "export const cafe = true;\n");
  await git(["add", "--", "src/latin1-msg.mjs"]);
  const latin1MsgFile = join(root, ".git", "latin1-msg.txt");
  await writeFile(latin1MsgFile, Buffer.from("Add caf\xe9 helper\n", "latin1"));
  await git(["-c", "i18n.commitEncoding=ISO-8859-1", "commit", "--no-verify", "--no-gpg-sign", "-F", latin1MsgFile], "2026-12-22T03:07:00Z");
  await unlink(latin1MsgFile);
  const commitLatin1Message = await git(["rev-parse", "HEAD"]);
  await writeFile(join(root, "src/latin1-msg-keep.mjs"), "export const keepAdjacent = true;\n");
  await git(["add", "--", "src/latin1-msg-keep.mjs"]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Keep adjacent after latin1 commit message"], "2026-12-22T03:08:00Z");
  const commitLatin1MessageTarget = await git(["rev-parse", "HEAD"]);

  // Regression 2: ordinary text edit containing Latin-1 byte 0xE9 emitted in unified text diff.
  await git(["switch", "--create", "latin1-patch", base]);
  await writeFile(join(root, UNDO_PREVIEW_LATIN1_PATH), UNDO_PREVIEW_LATIN1_BASE_BYTES);
  await git(["add", "--", UNDO_PREVIEW_LATIN1_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Seed Latin-1 notes baseline"], "2026-12-22T03:09:00Z");
  const commitLatin1PatchBase = await git(["rev-parse", "HEAD"]);
  await writeFile(join(root, UNDO_PREVIEW_LATIN1_PATH), UNDO_PREVIEW_LATIN1_EDIT_BYTES);
  await git(["add", "--", UNDO_PREVIEW_LATIN1_PATH]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Add Latin-1 notes line"], "2026-12-22T03:10:00Z");
  const commitLatin1Patch = await git(["rev-parse", "HEAD"]);
  await writeFile(join(root, "src/latin1-patch-keep.mjs"), "export const keepLatin1Adjacent = true;\n");
  await git(["add", "--", "src/latin1-patch-keep.mjs"]);
  await git(["commit", "--no-verify", "--no-gpg-sign", "-m", "Keep adjacent after Latin-1 text edit"], "2026-12-22T03:11:00Z");
  const commitLatin1PatchTarget = await git(["rev-parse", "HEAD"]);

  await git(["switch", "main"]);
  return {
    root, base, commitA, commitB, commitConflict, commitMerge, commitDiverged, commitAlreadyReverted,
    commitLatin1Message, commitLatin1MessageTarget, commitLatin1PatchBase, commitLatin1Patch, commitLatin1PatchTarget,
    git,
  };
}

const invoked = process.argv[1];
if (invoked && import.meta.url === pathToFileURL(resolve(invoked)).href) {
  const { argv, stdout } = process;
  if (argv.length > 3) throw new Error("Usage: node fixtures/undo-preview-demo.ts [new-directory]");
  const fixture = await createUndoPreviewFixture(argv[2]);
  const { git: _git, ...summary } = fixture;
  void _git;
  stdout.write(JSON.stringify(summary, null, 2) + "\n");
}
