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

The requested CI revision was `2b2319c76a5e9182d4cf527f2217714ed12fe8dc` on `codex/am31-integration-release`. The [existing CI workflow](../.github/workflows/ci.yml) starts Ubuntu and Windows jobs on a push or pull request. Each job checks out the revision and runs the frozen install, lint, typecheck, tests, build, smoke, regression and both core demos.

| Gate | Observed status | Evidence |
| --- | --- | --- |
| Linux fresh-clone gates | Blocked, zero gates executed | `wsl.exe --list --quiet` exited 1 and reported WSL is not installed. No Docker, Podman or other local Linux VM runner was available. |
| GitHub Actions for this exact revision | Zero runs | The direct GitHub Actions API returned `total_count: 0` when filtered by the full commit SHA before and after the push attempts. |
| Approved CI branch push | Blocked | A read-only `git ls-remote` confirmed the branch was absent. Two HTTPS push attempts exited 128 because Git could not connect to `github.com:443`. The HTTP/1.1 retry failed on its remote read with the same connection error before issuing a push. |

The earlier fresh Windows clone remains the only executed platform gate for this release baseline. No hosted Ubuntu or Windows job supplied results for the requested revision. The current workflow runs the core gates. The standalone feature replays require separate Linux execution to complete the plan's full platform matrix.

## Remaining release verification

1. Restore authenticated GitHub push connectivity and publish the approved SHA to the dedicated CI branch. Record the exact run URL and per-job results. Run the standalone feature replays from the same SHA on an available Linux host and record the platform-specific results.
2. The Day 5 plan assigns Antigravity the viewer's offline import, keyboard navigation, narrow layout, video capture and signed-out playback checks. Muse Code records actual benchmark data, fixture outputs and README examples.
3. After the release gates, the maintainer completes AM-22 and AM-15, records signed-out source and demo access and submission evidence, and tags the scope actually exercised. See the [execution plan checklist](AGENTMESH_POST_AM14_EXECUTION_PLAN.md#completion-checklist).
