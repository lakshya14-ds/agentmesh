# AM-29 Keep One, Undo One

`undo-preview` previews reversing one recorded single-parent commit at a pinned target commit inside a disposable local checkout. It leaves the receiving checkout, index, refs, files, and stored AgentMesh evidence unchanged. The operator inspects the preview and applies any accepted patch through normal Git workflow.

## Command

Build AgentMesh (`corepack pnpm build`) and run from the selected repository containing the AM-25 task session and implementation record:

```text
agentmesh undo-preview --task <id> --record <id> --commit <full-sha> --target <full-sha> [--out <json-path>] [--patch-out <patch-path>]
```

- `--task` and `--record` resolve the local AM-25 task session and `implement` record. The selected `--commit` must equal the record's explicit `head` SHA. Git author metadata cannot link a commit to a contributor.
- Before scratch work starts, AgentMesh checks that both full commit IDs exist, that `--commit` has exactly one parent (reading the raw commit header), that `--commit` equals or is an ancestor of `--target`, and that the selected commit's parent exists locally.
- Clean reversals run `git revert --no-commit <commit>` in a detached disposable checkout at `--target` (via `@agentmesh/cli/disposable-git`), export the binary-safe staged diff, and verify the patch in an **independent** disposable checkout at `--target` by asserting identical `git write-tree` output.
- Conflicts read actual unmerged index paths with NUL termination (`git ls-files -u -z`) and withhold `--patch-out`.
- Empty reversals, timeouts, interrupts, setup errors, and generic Git failures remain distinct from conflicts. Scratch cleanup is recorded separately for both checkouts.
- Output files (`--out` max `2 MiB`, `--patch-out` max `1 MiB`) use protected-path checks and exclusive creation (`wx`, `0o600`), refusing existing files, `.git/`, `.agentmesh/`, and untracked paths that would dirty the worktree. `--out` and `--patch-out` must be distinct. Portable JSON reports contain no raw diagnostics or temporary paths.

## Outcomes and exit codes

| Outcome | Reason codes | Exit | Patch exported |
|---|---|---|---|
| `clean` | `REVERSAL_CLEAN` | `0` (`3` if cleanup failed) | Yes (when `--patch-out` is supplied) |
| `conflict` | `REVERSAL_CONFLICT` | `0` (`3` if cleanup failed) | No |
| `empty-reversal` | `REVERSAL_EMPTY` | `0` (`3` if cleanup failed) | No |
| `refused` | `RECORD_COMMIT_MISMATCH`, `COMMIT_UNAVAILABLE`, `TARGET_UNAVAILABLE`, `ROOT_COMMIT`, `MERGE_COMMIT`, `TARGET_NOT_DESCENDANT` | `2` | No |
| `refused` | `HISTORY_INCOMPLETE` | `3` | No |
| `inspection-failed` | `SCRATCH_SETUP_FAILED`, `SCRATCH_TIMEOUT`, `SCRATCH_INTERRUPTED`, `REVERSAL_FAILED`, `PATCH_VALIDATION_FAILED`, `PATCH_OVERSIZED`, `INSPECTION_FAILED` | `3` | No |

Invalid CLI input, missing or malformed task/session/record files, non-`implement` record roles, protected or colliding outputs, and existing output files exit `2`.

## Apply an accepted patch manually

Review the JSON report and patch file first. From a clean checkout pinned to `--target`:

```powershell
git apply --check --index path\to\undo-preview.patch
git apply --index path\to\undo-preview.patch
git status
git diff --cached
```

Commit or discard the staged changes through your normal Git workflow. AgentMesh never applies the patch automatically.

## Reproduce the offline fixture

```powershell
corepack pnpm build
node scripts/replay-undo-preview.mjs
```

The replay creates a disposable Windows-safe repository with spaces in both the directory and a tracked filename, records two adjacent single-parent commits through the compiled AM-25 CLI, previews reversing the first at the second, applies the exported patch only in a separate validation checkout to prove the adjacent edit survives, and exercises conflict, merge, missing commit, unrelated target, mismatched record, shallow history, existing-output refusal, and source-state preservation.

See [undo-preview-report.valid.json](../fixtures/undo-preview-report.valid.json) for a representative validated JSON report.
