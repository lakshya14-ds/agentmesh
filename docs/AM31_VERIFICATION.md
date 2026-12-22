# AM-31 verification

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

## Linux and hosted CI for 2b2319c

The approved retry created `origin/codex/am31-integration-release` at `2b2319c76a5e9182d4cf527f2217714ed12fe8dc`. `git ls-remote --refs` confirmed the exact ref. The prior HTTPS push failures and local WSL blocker are recorded in `067f33304557dcaf1d42e2e19042e18b19e739e7`.

[Hosted CI run 51040798680](https://github.com/lakshya14-ds/agentmesh/actions/runs/51040798680) was triggered by that branch push. Attempt 1 completed successfully on the exact SHA. GitHub's job and step metadata confirmed clean checkout, pinned setup, frozen install, lint, typecheck, tests, build, smoke, regression and both core demos on both hosted platforms. The counts below came from the two job logs.

| Hosted job | Result | Vitest | Smoke | Regression | Reconciliation replay |
| --- | --- | --- | --- | --- | --- |
| [Ubuntu](https://github.com/lakshya14-ds/agentmesh/actions/runs/51040798680/job/157588163345) | Success | 219 passed, 0 failed, 0 skipped across 30 files in 20.86 s | 5 passed | 3 passed | 2 receiving invocations and 0 stale-guard invocations |
| [Windows](https://github.com/lakshya14-ds/agentmesh/actions/runs/51040798680/job/157588162490) | Success | 219 passed, 0 failed, 0 skipped across 30 files in 206.86 s | 5 passed | 3 passed | 2 receiving invocations and 0 stale-guard invocations |

The hosted Ubuntu checkout establishes the Linux core gate. The [workflow](../.github/workflows/ci.yml) covers the core demos. The separate AM-25 through AM-30 compiled CLI feature routes were observed in the earlier Windows local pass. The standalone Linux feature runs, including the AM-28 POSIX child-signal replay, remain unverified. WSL is unavailable on the Windows review host.

## Remaining release verification

1. Run all six compiled feature routes on an authorized Linux host at the same release SHA, including the four standalone scripts above, and record platform-specific counts and artifacts.
2. Antigravity runs the final Chrome viewer review for v1, reconciliation and contribution imports, keyboard navigation, offline operation and narrow layout. Record actual source and demo access in a signed-out Chrome context, and complete the Day 5 playback evidence.
3. Muse Code records actual benchmark data, fixture outputs and README examples. The maintainer completes AM-22 and AM-15, records signed-out evidence and submission details, and tags the scope actually exercised. See the [execution plan checklist](AGENTMESH_POST_AM14_EXECUTION_PLAN.md#completion-checklist).
