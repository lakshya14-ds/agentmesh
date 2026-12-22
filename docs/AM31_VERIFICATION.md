# AM-31 Windows verification

The first AM-31 verification pass used a fresh Windows clone of the accepted AM-30 integration tip `97cb409ddec253403385282edc2cc7c3bfb1cfb3`. Its merge commit is `319ff3b009c1743378d14504301c688f7370fc33` and that merge tree matches candidate `fd0aa43b55996bfd081ea626b1d9d07be23072b3`. The clone and the fixtures used paths containing spaces.

## Root gates

Git 2.50.0.windows.1, Node 24.24.0, pnpm 11.25.0 through Corepack. The frozen install reused all 264 dependencies from the local store.

| Command | Windows result |
| --- | --- |
| `corepack pnpm install --frozen-lockfile` | Passed |
| `corepack pnpm exec node --version` | `v24.24.0` |
| `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm build` | Passed |
| `corepack pnpm test --maxWorkers=2` | 219 passed, 0 failed, 0 skipped across 30 test files |
| `corepack pnpm smoke` | 5 passed |
| `corepack pnpm test:regression` | 3 passed |
| `corepack pnpm demo:replay` | Four expected verifier outcomes |
| `corepack pnpm demo:reconcile` | Two receiving invocations, zero stale-guard invocations |
| `git diff --check` | Passed |

## Compiled CLI route results

| Feature | Documented route | Observed result |
| --- | --- | --- |
| AM-25 Contribution Receipts | [Session, edit, review, check and export](CONTRIBUTION_RECEIPT_CONTRACT.md#shared-cli-surface) | Four records, including a Git-confirmed edit, an edit with Unknown attribution, a pinned review and a passing named check. JSON and Markdown exported with one bound check. |
| AM-26 Review Delta | [Mark and compare](REVIEW_DELTA.md#commands) | The linked check matched at A and became stale at C. The report retained one unchanged, one changed and one removed reviewed path, plus one new path outside scope. |
| AM-27 Dependency Receipts | [Compiled replay](DEPENDENCY_RECEIPTS.md) | Four dependency changes in two manifests. Lockfile-only and manifest-metadata-only comparisons passed. The partial result preserved three rows and reported one unverified rationale. |
| AM-28 Same-Test Replay | [Compiled replay](SAME_TEST_REPLAY.md#reproduce-the-offline-fixture) | 16 Windows comparison receipts passed. The POSIX child-signal fixture is platform-specific and was skipped on Windows. |
| AM-29 Keep One, Undo One | [Compiled replay](KEEP_ONE_UNDO_ONE.md#reproduce-the-offline-fixture) | Clean, conflicting and empty reversal cases, explicit refusals, preservation and both Latin-1 regressions passed. |
| AM-30 Merge Rehearsal | [Compiled replay](MERGE_REHEARSAL.md#replay-the-seats-fixture-offline) | The actual synthetic commit `6a17c666cb299ff16460e9006b8ee05861178d4b` failed the seats check after both sides passed. A conflict attempted zero combined checks. Compatible tips passed on synthetic commit `0276308d9a73272f130166ccdd504879782eb700`. Source preservation, protected outputs and scratch cleanup passed. |

From the repository root after the pinned build, rerun the four existing feature replays.

```powershell
node scripts/replay-dependency-receipt.mjs
node scripts/replay-same-test.mjs
node scripts/replay-undo-preview.mjs
node scripts/replay-merge-rehearsal.mjs
```

The generated fixture receipts and replay summaries stayed local. The feature guides link the already committed examples.

## Remaining release verification

- Run the fresh-clone gates on Linux and record hosted CI status. WSL was unavailable on the Windows review machine.
- Verify the viewer's offline import, keyboard navigation and narrow layout on the release revision.
- Verify signed-out source and demo access and record release and submission evidence under the [execution plan checklist](AGENTMESH_POST_AM14_EXECUTION_PLAN.md#completion-checklist). Live provider calls were outside this offline pass.
