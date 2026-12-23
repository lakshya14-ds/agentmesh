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

1. Stock AM-28 POSIX interruption and the six-route Linux feature matrix passed on frozen candidate `6539210f0ffc43f86321f5338930586333124833` (see [AM-28 POSIX fixture fix and final gates](#am-28-posix-fixture-fix-and-final-gates-6539210) below). The earlier `78eb96a` stock failure remains preserved above under its own SHA.
2. Confirm the intended reviewers can access the private source through an approved route. Repository visibility remained `Private` (prior anonymous access returned HTTP 404). AM-31 demo verification is deferred by the maintainer.
3. Both hosted core CI jobs (`ubuntu-latest` and `windows-latest`) passed on `6539210f0ffc43f86321f5338930586333124833`.
4. Muse Code records actual benchmark data, fixture outputs and README examples. The maintainer completes AM-22 and AM-15, decides on PR/merge/visibility/release tag scope, and records the release checklist under the [execution plan checklist](AGENTMESH_POST_AM14_EXECUTION_PLAN.md#completion-checklist).

## Antigravity independent audit (Dec 22, 2026)

### Local and hosted state

- Reference worktree `agentmesh-am31` was at `39fb881a660cb931c95ece452a8f935a37fced7a` (`codex/am31-integration-release`), two docs commits ahead of `origin/codex/am31-integration-release` (`2b2319c76a5e9182d4cf527f2217714ed12fe8dc`): `067f33304557dcaf1d42e2e19042e18b19e739e7` and `39fb881a660cb931c95ece452a8f935a37fced7a`. Only `docs/AM31_VERIFICATION.md` changed in `2b2319c..39fb881` (+17/-4).
- `git ls-remote --symref origin HEAD refs/heads/codex/am31-integration-release` returned default branch `refs/heads/am-06-gemini-extraction` at `a0f3c093db6cb79d9e1129119f2422e5cc075dea` (PR #2 merge) and `refs/heads/codex/am31-integration-release` at `2b2319c76a5e9182d4cf527f2217714ed12fe8dc` (12 ahead, 0 behind default, no PR linked).
- Original dirty checkout `agentmesh` (`am-06-gemini-extraction` at `0557888`, 20 behind `origin/am-06-gemini-extraction`) and all other existing worktrees were left untouched.
- Annotated tag `v0.1.0-hackathon` (tag object `72e9fca56b97adb1c39376f0e7986c08d557ad5d`) peels to `b43f1c686576e9dd1e551306023006812e658a72` on `codex/am-13-rc` and is **not** an ancestor of `2b2319c` (merge base `055788871e016112a845afb579a5ea1e684bba65`). Zero GitHub Releases are published.
- All historical anchors from PR #1 (`3f14934`) through AM-30 (`97cb409`) are ancestors of `2b2319c`. Merge trees equal candidate trees for AM-25 (`2f294ff`/`cdd0141` -> `26cd434`), AM-26 (`b8d7aba`/`49ff21a` -> `fe9d7c6`), AM-27 (`b4e6ab8`/`9bba095` -> `8286477`), PR #2 (`a0f3c09`/`948883e` -> `df533bb`), AM-28 (`f53d10c`/`6b90fae` -> `e88fbec`), AM-29 (`319d697`/`55039bc` -> `63ca4b0`), and AM-30 (`319ff3b`/`fd0aa43` -> `9e01ae2`).
- `Downloads\AGENTMESH_POST_AM14_EXECUTION_PLAN.md` matches `docs/AGENTMESH_POST_AM14_EXECUTION_PLAN.md` with zero diff.
- GitHub HTTPS clone failed twice on port 443 (`Failed to connect to github.com port 443`, exit 128). Acceptance ran in an independent `--no-hardlinks` local clone `agentmesh am31 audit clone` from `agentmesh-am31`, detached at exact `2b2319c76a5e9182d4cf527f2217714ed12fe8dc`.

### Clean-clone Windows gates and compiled feature routes at 2b2319c

Runtime: pinned `v24.24.0` (system `PATH` had `v24.13.0`), `corepack pnpm` `11.25.0`. Without a user-writable `pnpm` shim on `PATH`, `corepack pnpm build` initially exited `1` because `package.json` invokes `pnpm -r run build`. With a scratch Corepack `pnpm` shim directory, all root gates passed serially with `GEMINI_API_KEY`/`GOOGLE_API_KEY` unset:

| Gate | Observed result |
| --- | --- |
| `corepack pnpm install --frozen-lockfile` | Exit 0 (264 reused from store) |
| `corepack pnpm exec node --version` | `v24.24.0` |
| `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm build` | Exit 0 |
| `corepack pnpm test` (default workers) | Exit 0 — 219 passed, 0 failed, 0 skipped across 30 files (72.85 s) |
| `corepack pnpm smoke` | Exit 0 — 5 passed (includes AM-06 no-key recovery & AM-07 Unicode spillover) |
| `corepack pnpm test:regression` | Exit 0 — 3 passed |
| `corepack pnpm demo:replay` | Exit 0 — 4 golden outcomes (`e431472c...` -> `e3b585a3...`, receipt `c3a475ff-9ad7-4fa0-acc5-251ae7e54ddf`) |
| `corepack pnpm demo:reconcile` | Exit 0 — `receivingInvocations: 2`, `staleGuardInvocations: 0` (C fail `e5427a90...`, D pass `8c5d03b2...`) |
| `node scripts/replay-dependency-receipt.mjs` (AM-27) | Exit 0 — 2 manifests, 4 changes, 1 rationale, 3 missing, lockfile-only & metadata-only true, partial exit 3 (3 rows preserved, 1 unverifiable rationale), dirty byte-identical, preserved state |
| `node scripts/replay-same-test.mjs` (AM-28) | Exit 0 — 16/16 Windows receipts passed; POSIX `interrupted child` skipped on `win32` |
| `node scripts/replay-undo-preview.mjs` (AM-29) | Exit 0 — clean/conflict/empty/refusals/shallow, Latin-1 commit msg and text patch `0xE9` preserved, digest matched, state intact |
| `node scripts/replay-merge-rehearsal.mjs` (AM-30) | Exit 0 — A+B synthetic `2c6dbf8b0bd08e19921d8b66d4829e2f2fa76aa9` (tree `989883e6e12d154653ea3676f771412543836181`) pass/pass/fail; conflict `src/max-seats.mjs` pass/pass (0 combined); compatible `3136ec5d4c82afe65c9b1022cacdc09618b9111c` (tree `e0fe877b40de099074ac043a1309d1e6f1b6e919`) pass/pass/pass; 5 output refusals; cleanup and preservation verified |
| `git diff --check` / `git status --short` | Exit 0 / clean |

Compiled CLI AM-25 and AM-26 routes ran in a disposable spaced repo (`am25 am26 fixture repo`):

- **AM-25**: session `a4f563c9-defc-4c52-9cea-f064a4536f71`, 4 records (`codex`/`implement` declared + Unknown, `antigravity`/`review` `inspected`, `muse`/`check-run` `unit`), repeat export refused overwrite (exit 3, `EEXIST`), second save appended record 5 without rewriting export 1, stale verify at C yielded `TEST_COMMIT_CHANGED`.
- **AM-26**: marker `1f8edc32-93dd-42c0-92f8-6ac4b2b79d13` at `5439156514e63d58110c516c53e1dfa83e76f8a8`: at mark `TEST_PASS_MATCHED`; at C (`20f77aece2dc12a011668b529812814a15c8cf6e`) `docs/limit notes.md` unchanged (`FILE_UNCHANGED`), `docs/old notes.md` removed (`PATH_REMOVED`), `src/limit.mjs` changed (`PATH_CHANGED`), `newPathsOutsideScope: ["docs/archived notes.md", "docs/extra.md"]`, linked check `TEST_COMMIT_CHANGED`; at diverged (`e862349e713fdba8cd6d0ee55192143ed001271e`) all paths `unverified` / `TARGET_NOT_DESCENDANT` and `newPathsOutsideScope: null`.
- **AM-11**: `bench/build-scenarios.mjs` reproduced all three scenarios (exit 0).
- **Linux local**: Blocked (`wsl.exe --list --verbose` reports WSL is not installed; no Docker/Podman host). Standalone Linux feature replays (including AM-28 POSIX `interrupted child`) remain unverified.

### Hosted GitHub Chrome corroboration (signed-in session)

Inspected in Google Chrome (signed in with owner access; no settings changed):

- [Actions run 51040798680](https://github.com/lakshya14-ds/agentmesh/actions/runs/51040798680) — `CI` (`ci.yml`), event `push`, branch `codex/am31-integration-release`, head SHA `2b2319c76a5e9182d4cf527f2217714ed12fe8dc`, attempt `1`, conclusion `Success` (`5m 54s`).
  - Ubuntu job `157588163345`: 16/16 steps passed, Node `v24.24.0`, pnpm `11.25.0`, Vitest `30/30` files / `219/219` tests (`20.86s`), 5 smoke, 3 regressions, `demo:reconcile` `receivingInvocations: 2, staleGuardInvocations: 0`.
  - Windows job `157588162490`: 16/16 steps passed, Node `v24.24.0`, pnpm `11.25.0`, Vitest `30/30` files / `219/219` tests (`206.86s`), 5 smoke, 3 regressions, `demo:reconcile` `receivingInvocations: 2, staleGuardInvocations: 0`.
- Repo visibility: **Private**. Default branch `am-06-gemini-extraction` (`a0f3c093db6cb79d9e1129119f2422e5cc075dea`, PR #2 merged). 5 branches total; PR #1 and PR #2 merged; 1 annotated tag (`v0.1.0-hackathon` -> `b43f1c686576e9dd1e551306023006812e658a72`); **0 published GitHub Releases**.
- Signed-out Incognito playback/access check: **Not re-verified in Incognito** (automated browser context was signed in; historical AM-14/AM-22/AM-25 signed-out probes returned HTTP 404). Demo video `agentmesh-am14-demo\video\agentmesh-am14-final.mp4` exists locally (`00:02:52`, 8,104,213 bytes), covers `v0.1.0-hackathon` (`b43f1c6`), and is not published publicly.

### Chrome viewer audit and fixes on `codex/am31-antigravity-audit`

Baseline `2b2319c` preview (`http://127.0.0.1:4173/`) passed bundled sample, `P1-report.json`, fresh Day 2 `report.json`, reconciliation (`beforeIntegration`, `integratedAfterCheck`, `correctedAfterCheck`, `independent-check`), `am25-contribution.json` (plus `am25-verify-a.json` `TEST_PASS_MATCHED`, `am25-verify-c-stale.json` `TEST_COMMIT_CHANGED`, and `Clear`), keyboard `Tab`/`Shift+Tab`/`Enter`/`Escape`, focus return, offline mode (3 local requests, 0 external, 0 new offline requests), empty/malformed/invalid-version/recovery, and `375×812` bundled/reconciliation layout (`1.0×` scale).

Fixed on branch `codex/am31-antigravity-audit` (worktree `agentmesh-am31-antigravity-audit`, branched from `39fb881a660cb931c95ece452a8f935a37fced7a`):

- `apps/viewer/src/App.tsx`: added imported filename banner for reconciliation reports; cleared stale URL `#claim-...` hash on report switch/error; updated zero-claim placeholder copy; prevented mid-flag wrap on `resume --report-out`.
- `apps/viewer/src/components/ReconciliationView.tsx`: added visible focus/`target` ring on `#claim-...` jumps; added ancestry labels, status dots (`Resolved`/`Open`), compact `StatusBadge` pills without duplicate status text, `headingLevel="h4"` on nested `CheckoutCard`, and padded `wrap-anywhere` fingerprint chips.
- `apps/viewer/src/components/ContributionReceiptView.tsx`: announced role filter counts via live region; passed `headingLevel="h5"` to nested `CheckoutCard`; padded fingerprint `<details>` spacing.
- `apps/viewer/src/components/CheckoutCard.tsx`: added optional `headingLevel` prop (default `"h3"`).
- `apps/viewer/src/report-loader.ts`: removed literal Markdown backticks from invalid-JSON guidance; added dedicated `"Unsupported report kind"` error for CLI-only report kinds (AM-26 through AM-30).
- `apps/viewer/test/report-loader.test.ts`, `apps/viewer/test/viewer.test.tsx`: added regression tests (36/36 viewer tests; 221/221 full Vitest across 30 files; lint/typecheck/build/smoke/`git diff --check` passed).

Follow-ups identified during the Antigravity audit:
- Zod v4 probes `Function("")` during schema construction and logs 1 DevTools CSP `kEvalViolation` issue under `script-src 'self'` even with `{ jitless: true }` passed to `safeParse` (Codex / `@agentmesh/contracts`).
- `AM25` narrow-viewport screenshot at `375×812` in the reused Chrome tab rendered at ~`1.25×` scale (`headerHeight` `288px` vs `229px` on `1.0×` bundled sample, `headerTextMinX` `26px` vs `21px`), clipping the right edge of header and cards identically on the idle screen; verify `am25-contribution.json` at `100%` zoom `375×812` manually before merging.
- `README.md` omits `CONTRIBUTION_RECEIPT_CONTRACT.md`, `REVIEW_DELTA.md`, `KEEP_ONE_UNDO_ONE.md`, `AM31_VERIFICATION.md`, and `AGENTMESH_POST_AM14_EXECUTION_PLAN.md`; `AM22_RESULTS.md` and `AM01_AM14_AUDIT.md` contain stale "uncommitted working tree" notes.
- Strict v1 `report.json` still lacks a dedicated `namedCheck` field on `test-passed` rows (existing contract discrepancy noted in `AM01_AM14_AUDIT.md`).
- System `PATH` Node on the Windows audit host was `v24.13.0`; pinned `v24.24.0` resided in the AM-13 temp directory.

### Codex candidate review

Codex reviewed the eight-file Antigravity diff at base `39fb881a660cb931c95ece452a8f935a37fced7a`. The recommended candidate includes the reviewed viewer and tests, a viewer-only Zod initializer with its pinned dependency declaration, the README reviewer-path corrections, and this verification record. It preserves the existing report contracts and production Content Security Policy. Claim fragment cleanup preserves unrelated fragments, the query string and history state. Reconciliation labels identify which commit is in receiving history.

- The Antigravity build reproduced one Chrome `kEvalViolation` and one `script-src` violation. The viewer now configures Zod before loading report schemas, so Chromium no longer observes the eval probe. The production CSP remains in force.
- Installed Google Chrome `159.0.8154.108` at `http://127.0.0.1:4187/` used a fresh Playwright context at 375 × 812 CSS pixels, 1× page scale and 1× device-pixel ratio, corresponding to 100% zoom. Idle, bundled v1, reconciliation jump, AM-25 import, contribution details and offline reimport each measured 375 px content width. The reconciliation jump focused and highlighted the target. The Review filter announced one of four records, Escape restored focus, and offline reimport made zero requests. The reviewed build reported zero console warnings/errors and zero CSP violations.
- Node `24.24.0` and pnpm `11.25.0` passed frozen install, lint, typecheck and build. The first `--offline` install lacked cached registry policy metadata. The standard frozen install then passed the supply-chain policy check.
- `corepack pnpm exec vitest run --maxWorkers=2 apps/viewer/test/report-loader.test.ts apps/viewer/test/viewer.test.tsx` passed 36/36. `corepack pnpm test --maxWorkers=2` passed 221/221 across 30 files. Smoke passed 5/5, regression passed 3/3, and `git diff --check` passed.
- The README's `corepack pnpm -r run build` command passed in a shell with no pnpm shim on `PATH`. The AM-01 through AM-14 and AM-22 notes remain historical evidence. The v1 `namedCheck` field discrepancy predates this candidate and is a contract follow-up.

The maintainer approved this reviewed diff. The integration and its hosted evidence are recorded below.

## Frozen AM-31 candidate and hosted verification

The approved 13-file audit was committed as `3cd357b7ebb1509f426982e297a4fd0e23b3955a` on `codex/am31-antigravity-audit`. It was integrated into `codex/am31-integration-release` as frozen candidate `78eb96a971ebffc84dd4ca57d42850f25fe807f0`, with first parent `39fb881a660cb931c95ece452a8f935a37fced7a` and the audit commit as its second parent. Git confirmed that merge tree `b3c631e5f2ff3da763e09592dcf46262935247c9` exactly matches the approved audit tree. `git diff --check` passed. The push fast-forwarded the CI branch from `2b2319c` and `git ls-remote --refs` confirmed the frozen SHA.

[GitHub Actions run 51092223461](https://github.com/lakshya14-ds/agentmesh/actions/runs/51092223461) completed successfully on workflow attempt 1, at the exact frozen SHA. Both jobs passed all 16 steps, including pinned setup, frozen install, lint, typecheck, tests, build, smoke, regression and the two core demos. Counts below came from the completed job logs.

| Hosted platform | Vitest | Smoke | Regression | Reconciliation |
| --- | --- | --- | --- | --- |
| [Ubuntu](https://github.com/lakshya14-ds/agentmesh/actions/runs/51092223461/job/157764973718) | 221 passed, 0 failed, 0 skipped across 30 files in 31.74 s | 5 passed | 3 passed | 2 receiving invocations, 0 stale-guard invocations |
| [Windows](https://github.com/lakshya14-ds/agentmesh/actions/runs/51092223461/job/157764974972) | 221 passed, 0 failed, 0 skipped across 30 files in 220.21 s | 5 passed | 3 passed | 2 receiving invocations, 0 stale-guard invocations |

The hosted Ubuntu job closes the Linux core gate. The separate feature matrix and reviewer-access check are recorded below. Default-branch promotion, the release tag and AM-15 submission remain maintainer release steps.

## Standalone Ubuntu feature matrix and reviewer access

The approved private verification branch `codex/am31-linux-replays` checked out the frozen candidate separately. The [stock replay job](https://github.com/lakshya14-ds/agentmesh/actions/runs/51104669991/job/157808753019) logged SHA `78eb96a971ebffc84dd4ca57d42850f25fe807f0` and tree `b3c631e5f2ff3da763e09592dcf46262935247c9` on Ubuntu x86_64, with Node `24.24.0` and pnpm `11.25.0`. Frozen install and build passed and the frozen checkout stayed clean. Git confirmed the remote release branch remained at the frozen SHA.

| Route | Exact candidate result |
| --- | --- |
| AM-25 Contribution Receipts | Passed. Four records, one bound check, declared and Unknown attribution, repeated export refused without overwrite, a fifth record on a fresh export, and a stale check at the receiving commit. |
| AM-26 Review Delta | Passed. Fresh-to-stale check, unchanged/changed/removed reviewed paths, one new path outside scope, and unrelated-history refusal. |
| AM-27 Dependency Receipts | Passed. Two manifests, four dependency changes and three preserved rows in the partial receipt. |
| AM-28 Same-Test Replay | **Failed.** Twelve cases passed before the stock POSIX fixture returned `TEST_SETUP_OR_EXECUTION_FAILED` with process exit 1 instead of `TEST_INTERRUPTED`. Four subsequent cases were not reached in the stock run. |
| AM-29 Keep One, Undo One | Passed. Reversal preview cases and both Latin-1 regressions passed. |
| AM-30 Merge Rehearsal | Passed. Clean pass/pass/fail, textual conflict, and clean pass/pass/pass. Source preservation, five output refusals, and cleanup passed. |

The stock POSIX fixture omits the named `limit` export required by the pinned test, so the signal code is never reached. A [fixture-only diagnostic retaining SIGTERM](https://github.com/lakshya14-ds/agentmesh/actions/runs/51105534643/job/157811821451) added the export in a temporary copy, but the CLI exited 0. The pinned Node test harness registers a SIGTERM handler, so SIGTERM alone does not reliably produce an OS-terminated child. An [isolated SIGKILL diagnostic](https://github.com/lakshya14-ds/agentmesh/actions/runs/51106161420/job/157814003118) against the same frozen CLI passed all 17 cases. Its log recorded `TEST_INTERRUPTED`, process `interrupted` with exit code `null`, an inconclusive comparison, and cleanup of both scratch checkouts. The stock step failed in that same job. The diagnostic changes live only on the approved verification branch.

An authenticated request returned the [exact source commit](https://github.com/lakshya14-ds/agentmesh/commit/78eb96a971ebffc84dd4ca57d42850f25fe807f0). Repository metadata confirmed private visibility. Anonymous HTTPS requests returned HTTP 404 for the repository, candidate commit and releases page. Intended reviewer access through an approved private route remains unverified. The maintainer deferred AM-31 demo verification.

**Remaining release blockers.** Correct the checked-in AM-28 POSIX fixture and rerun the stock Linux suite on the next approved candidate SHA. Establish and verify source access for intended reviewers. Record AM-31 demo evidence when the maintainer resumes that work.

## AM-28 POSIX fixture fix and final gates (`6539210`)

On prior candidate `78eb96a971ebffc84dd4ca57d42850f25fe807f0` (tree `b3c631e5f2ff3da763e09592dcf46262935247c9`), [stock Linux replay run 51104669991](https://github.com/lakshya14-ds/agentmesh/actions/runs/51104669991/job/157808753019) failed AM-28 because the `interrupted` variant in `fixtures/same-test-replay-demo.ts` called `process.kill(process.pid, "SIGTERM")` without exporting `limit`, causing ESM linking to fail before the signal ran (`TEST_SETUP_OR_EXECUTION_FAILED`, exit `1`). A [valid-export SIGTERM diagnostic](https://github.com/lakshya14-ds/agentmesh/actions/runs/51105534643/job/157811821451) still exited `0` because the pinned Node test runner handles `SIGTERM`, while an [isolated SIGKILL diagnostic](https://github.com/lakshya14-ds/agentmesh/actions/runs/51106161420/job/157814003118) passed all 17 cases.

### Candidate and harness refs

- **Candidate (`codex/am31-integration-release`):** `6539210f0ffc43f86321f5338930586333124833` (parent `7d5bc1c4575df5cc24ee1b2da4c1b821d5bd5952`, tree `d745b6eff6b28ace5e1f56ecdf3338fbfba00201`, subject `fix(am-28): exercise real POSIX interruption in replay fixture`).
- **Only changed file in candidate:** `fixtures/same-test-replay-demo.ts` (`+6/-1`), exporting `limit` and sending uncatchable `SIGKILL` to the synthetic child process while preserving the CRLF test artifact, `scripts/replay-same-test.mjs`, CLI, runner, receipt schema, and release CI workflow.
- **Linux harness (`codex/am31-linux-replays`):** `3817f31e6480451397a702b8a831a80736a197ed` (parent `e395d850ef436d6015799cc0edd5e10dc076186b`, tree `1881e398c399342a6607878185897b668f391d62`, subject `ci: run stock AM-28 POSIX replay on candidate 6539210`). Updated `.github/workflows/ci.yml` (`+5/-5`) to pin `EXPECTED_SHA`, `EXPECTED_TREE`, and the separate `candidate` checkout to `6539210`, assert `cleanup` equals `["removed", "removed"]` on AM-28, and remove the historical `AM-28 POSIX diagnostic with a valid fixture module` step.
- **Verified remote refs (at candidate freeze):** `git ls-remote --refs origin` confirmed `codex/am31-integration-release` at `6539210f0ffc43f86321f5338930586333124833` and `codex/am31-linux-replays` at `3817f31e6480451397a702b8a831a80736a197ed`. The verification-doc commit `37d107836f5405892e02c63a6efcd1b6b59ddbd5` stayed local while PR `#3` was reviewed, then landed on `am-06-gemini-extraction` after merge (see below).
- **Transient connectivity notes:** Git HTTPS calls on the Windows host hit intermittent port 443 TCP timeouts (~21 s) between pushes: post-push `ls-remote` after `6539210` timed out once, the initial harness `ls-remote` timed out once before succeeding, and the first harness push hung under global `http.lowspeedlimit=0` / `http.lowspeedtime=999999` (canceled after the push had already landed on GitHub, confirmed by `Everything up-to-date` on retry). A final `ls-remote` verified both refs cleanly on attempt 1.

### Local Windows validation (`6539210` pre-commit diff)

Runtime: Node `v24.24.0` (from the pinned AM-13 temp toolchain, since system `PATH` remained `v24.13.0`), `corepack pnpm` `11.25.0`, `GEMINI_API_KEY` and `GOOGLE_API_KEY` unset.

| Command | Observed Windows result |
| --- | --- |
| `node --version` / `corepack pnpm --version` / `corepack pnpm exec node --version` | `v24.24.0` / `11.25.0` / `v24.24.0` |
| `corepack pnpm install --frozen-lockfile` | Exit 0 (264 packages reused from local store, supply-chain policy check passed, 4 s) |
| `corepack pnpm exec vitest run --maxWorkers=2 packages/contracts/test/same-test-replay.test.ts packages/cli/test/disposable-git.test.ts packages/cli/test/capture.test.ts` | Exit 0 — 3/3 files, 13/13 tests passed (14.31 s) |
| `corepack pnpm lint` | Exit 0 (`eslint . --max-warnings 0`) |
| `corepack pnpm typecheck` | Exit 0 |
| `corepack pnpm test --maxWorkers=2` | Exit 0 — 30/30 files, 221/221 tests passed, 0 failed, 0 skipped (125.72 s) |
| `corepack pnpm -r run build` | Exit 0 (5 of 6 workspace projects built; viewer bundle built in 383 ms) |
| `corepack pnpm smoke` | Exit 0 — 5 passed |
| `corepack pnpm test:regression` | Exit 0 — 3 passed |
| `node scripts/replay-same-test.mjs` | Exit 0 — 16/16 Windows cases passed; POSIX `interrupted child` skipped on `win32` |
| `git diff --check` | Exit 0 |

### Hosted core CI (`6539210f0ffc43f86321f5338930586333124833`)

[GitHub Actions run 51111921677](https://github.com/lakshya14-ds/agentmesh/actions/runs/51111921677) (`CI`, run `#15`, event `push`, branch `codex/am31-integration-release`, attempt `1`) completed `Success` in `6m 46s`. Both matrix jobs passed all 16 steps on Node `v24.24.0` and pnpm `11.25.0` with zero failures or retries. Counts below came from the completed job logs inspected in the signed-in Chrome session.

| Hosted platform | Result & duration | Vitest | Smoke | Regression | `demo:replay` | `demo:reconcile` |
| --- | --- | --- | --- | --- | --- | --- |
| [Ubuntu (`checks (ubuntu-latest)`)](https://github.com/lakshya14-ds/agentmesh/actions/runs/51111921677/job/157834238365) | Success (`1m 26s`, 16/16 steps) | 30/30 files, 221 passed, 0 failed, 0 skipped (`28.46 s`) | 5 passed | 3 passed | 4 golden verdicts (`FILE_UNCHANGED`, `TEST_COMMIT_CHANGED`, `DECLARED_PENDING`, `EVIDENCE_MISSING`) | `receivingInvocations: 2`, `staleGuardInvocations: 0` |
| [Windows (`checks (windows-latest)`)](https://github.com/lakshya14-ds/agentmesh/actions/runs/51111921677/job/157834237510) | Success (`6m 41s`, 16/16 steps) | 30/30 files, 221 passed, 0 failed, 0 skipped (`243.87 s`) | 5 passed | 3 passed | 4 golden verdicts (`FILE_UNCHANGED`, `TEST_COMMIT_CHANGED`, `DECLARED_PENDING`, `EVIDENCE_MISSING`) | `receivingInvocations: 2`, `staleGuardInvocations: 0` |

### Standalone Ubuntu feature matrix (harness `3817f31` -> candidate `6539210`)

[GitHub Actions run 51112187797](https://github.com/lakshya14-ds/agentmesh/actions/runs/51112187797) (`AM-31 Linux feature replays`, run `#16`, event `push`, branch `codex/am31-linux-replays`, attempt `1`, job [`157835185749`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51112187797/job/157835185749)) completed `Success` in `1m 12s` (job `1m 5s`, 16/16 steps). The diagnostic overlay step was confirmed absent. The build log verified `Frozen checkout: 6539210f0ffc43f86321f5338930586333124833 d745b6eff6b28ace5e1f56ecdf3338fbfba00201`, `Linux 7.0.0-1024-azure x86_64`, Node `v24.24.0`, pnpm `11.25.0`, frozen install (`+263`), build, and clean post-run checkout.

| Feature | Command | Linux result |
| --- | --- | --- |
| AM-25 Contribution Receipts | `node ../harness/scripts/replay-am31-contribution-review.mjs . AM-25` | **Passed** (`4s`). 4 records (`check-run`, `implement`, `review`), 1 bound check, `declared` and `Unknown` attribution, repeated export refused without overwrite, 5 records on append-only second export, receiving check `TEST_COMMIT_CHANGED`. |
| AM-26 Review Delta | `node ../harness/scripts/replay-am31-contribution-review.mjs . AM-26` | **Passed** (`2s`). Fresh `TEST_PASS_MATCHED`, stale `TEST_COMMIT_CHANGED`, paths `FILE_UNCHANGED`/`PATH_CHANGED`/`PATH_REMOVED`, `newPathsOutsideScope: ["new notes.md"]`, unrelated `target-not-descendant`. |
| AM-27 Dependency Receipts | `node scripts/replay-dependency-receipt.mjs` | **Passed** (`4s`). 2 manifests, 4 dependency changes, 1 linked / 3 missing rationales, lockfile-only and metadata-only `true`, dirty comparison byte-identical, partial exit `3` (3 preserved rows, 1 unverifiable rationale), unavailable/overwrite exit `3`, preserved state. |
| AM-28 Same-Test Replay | `node scripts/replay-same-test.mjs` | **Passed** (`11s`). **17/17 actual Linux cases**, including `interrupted child` directly from the checked-in fixture. |
| AM-29 Keep One, Undo One | `node scripts/replay-undo-preview.mjs` | **Passed** (`6s`). Clean/conflict/empty/refusals/shallow, `maxSeatsRestoredTo10`, `retriesKeptAt5`, `adjacentModuleIntact`, `spacedNotesRestored`, `latin1MsgParentMatched`, `latin1PatchByte0xE9Preserved`, `latin1PatchOrdinaryTextDiff`, and `latin1PatchDigestMatched` all `true`. |
| AM-30 Merge Rehearsal | `node scripts/replay-merge-rehearsal.mjs` | **Passed** (`8s`). Combined failure merge `38152a9b1ecc3fefb46324a7f99a6a929716b31d` (tree `989883e6e12d154653ea3676f771412543836181`) `["passed","passed","failed"]`; conflict `src/max-seats.mjs` `["passed","passed"]` (0 combined); combined pass merge `401267292966dcf4036d2fb8319b25d4208a3087` (tree `e0fe877b40de099074ac043a1309d1e6f1b6e919`) `["passed","passed","passed"]`; refusals (`RIGHT_ALREADY_IN_LEFT`, `INPUT_UNAVAILABLE`, `HISTORY_UNRELATED`, `HISTORY_INCOMPLETE`, `CHECK_TIMEOUT`); 5 output refusals; state preserved and scratch cleaned. |

Sanitized AM-28 POSIX receipt summary logged by [job 157835185749](https://github.com/lakshya14-ds/agentmesh/actions/runs/51112187797/job/157835185749) ([raw private logs](https://github.com/lakshya14-ds/agentmesh/commit/3817f31e6480451397a702b8a831a80736a197ed/checks/157835185749/logs)):

```json
{"stage":"AM-28","cases":17,"posix":{"reasonCode":"TEST_INTERRUPTED","process":{"status":"interrupted","exitCode":null},"verdict":"inconclusive","baseCleanup":"removed","headCleanup":"removed"}}
```

### Technical gate status and remaining release blockers

All technical gates for candidate `6539210f0ffc43f86321f5338930586333124833` passed (local Windows gates, hosted Ubuntu and Windows core CI, and all 6/6 standalone Linux feature routes including 17/17 AM-28 POSIX cases).

**Remaining release blockers.**
1. **AM-31 demo:** Deferred by the maintainer.
2. **Maintainer release/submission tasks:** Release tag, Muse Code benchmark/README sync, AM-22/AM-15 completion, and Day 5 checklist sign-off remain with the maintainer.

## PR #3 merge and reviewer access (`f1c52ec`)

- **PR #3:** [AM-31: integrate replay features and verified release candidate](https://github.com/lakshya14-ds/agentmesh/pull/3) merged into `am-06-gemini-extraction` as merge commit `f1c52ece46fa73ede572dd732132991382a3c7ba` (parents `a0f3c093db6cb79d9e1129119f2422e5cc075dea` and `6539210f0ffc43f86321f5338930586333124833`, tree `d745b6eff6b28ace5e1f56ecdf3338fbfba00201`). Branch `codex/am31-integration-release` was kept intact.
- **Reviewer access:** Confirmed by the maintainer prior to opening PR `#3`. Repository visibility remained `Private` (no visibility or permission changes were made).
- **PR checks (5/5 green at merge):**
  - Push `CI` run [`51111921677`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51111921677): [Ubuntu](https://github.com/lakshya14-ds/agentmesh/actions/runs/51111921677/job/157834238365) and [Windows](https://github.com/lakshya14-ds/agentmesh/actions/runs/51111921677/job/157834237510) succeeded (`30/30` files, `221/221` tests).
  - Pull request `CI` run [`51157013728`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51157013728) on merge commit `8ad64532eb1df2712b591715e43bd344f5b0d658` (`6539210` into `a0f3c093`): [Ubuntu](https://github.com/lakshya14-ds/agentmesh/actions/runs/51157013728/job/157992094563) (`1m 37s`, `30/30` files, `221/221` tests, `5` smoke, `3` regressions, both demos `2/0`) and [Windows](https://github.com/lakshya14-ds/agentmesh/actions/runs/51157013728/job/157992095136) (`6m 34s`, `30/30` files, `221/221` tests, `5` smoke, `3` regressions, both demos `2/0`) succeeded.
  - [CodeRabbit check `158004706383`](https://github.com/lakshya14-ds/agentmesh/pull/3/checks?check_run_id=158004706383) succeeded (`1m 16s`) on the Free plan (walkthrough summary only; workspace preparation and analysis steps skipped).
- **Post-merge `CI`:** Push run [`51164640745`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51164640745) (`CI #18`) completed `Success` in `6m 32s` on `am-06-gemini-extraction` (`f1c52ec`): [Ubuntu](https://github.com/lakshya14-ds/agentmesh/actions/runs/51164640745/job/158018581668) and [Windows](https://github.com/lakshya14-ds/agentmesh/actions/runs/51164640745/job/158018580924) each passed `30/30` files / `221/221` tests.
- **Demo status:** AM-31 demo remains deferred.

## PR #4, default branch `main`, and final technical wrap-up (`dc92373`)

### Integration refs and hosted core CI

- **Docs landing (`am-06-gemini-extraction`):** `8221b3d5d738a4d0f26c0ca8b164f3ce0f61045f` (tree `da87ebddb401427237cee7b67eb8bcb1c6983ab6`, matching `37d1078`) and `87895cac521332ea2b825e9ac151610ad137d5b9` (`CI #19` [`51165116313`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51165116313): [Ubuntu](https://github.com/lakshya14-ds/agentmesh/actions/runs/51165116313/job/158020240831) and [Windows](https://github.com/lakshya14-ds/agentmesh/actions/runs/51165116313/job/158020240048) succeeded, `30/30` files / `221/221` tests).
- **PR #4:** [AM-31 follow-up: pin `LC_ALL=C` for Git and map diff `maxBuffer` to `PATCH_OVERSIZED`](https://github.com/lakshya14-ds/agentmesh/pull/4) (`codex/am31-review-followups` @ `53549a83065c5ee9bc27b234d443106941bae78c`, tree `c1cc7f1370e04a32fccfb4cec780d4eaa0bd6626`) passed push `CI #20` ([`51166163998`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51166163998)) and `pull_request` `CI #21` ([`51166478993`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51166478993)) (`30/30` / `221/221` on both OSes; CodeRabbit [`158025034998`](https://github.com/lakshya14-ds/agentmesh/pull/4/checks?check_run_id=158025034998) `Neutral`, rate limited). Merged as `dc92373cc74c8b886019032221703baf799bf989` (parents `87895cac521332ea2b825e9ac151610ad137d5b9` and `53549a83065c5ee9bc27b234d443106941bae78c`, tree `c1cc7f1370e04a32fccfb4cec780d4eaa0bd6626`).
- **Default branch switch:** Confirmed `0` classic branch protection rules and `0` rulesets; `.github/workflows/ci.yml` covers all `push`/`pull_request` branches. Created remote `main` at `dc92373cc74c8b886019032221703baf799bf989` and switched GitHub default branch to `main` (verified via GitHub UI and `git ls-remote --symref origin HEAD`). Repository remained **`Private`**. Preserved `am-06-gemini-extraction` (`dc92373`), `codex/am31-linux-replays` (`3817f31`, run [`51112187797`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51112187797)), all `8` branches, `4` merged PRs, annotated tag `v0.1.0-hackathon` (`72e9fca5` → `b43f1c6`), and old local `main` (`c7aafe2`).

| Hosted core CI (`dc92373`) | Branch | Overall | Ubuntu | Windows |
| --- | --- | --- | --- | --- |
| `CI #22` ([51251899286](https://github.com/lakshya14-ds/agentmesh/actions/runs/51251899286)) | `am-06-gemini-extraction` | **Success** (`4m 46s`) | [158313090345](https://github.com/lakshya14-ds/agentmesh/actions/runs/51251899286/job/158313090345) (`1m 15s`, `30/30` files, `221/221` tests, `5` smoke, `3` reg, demos `2/0`) | [158313089924](https://github.com/lakshya14-ds/agentmesh/actions/runs/51251899286/job/158313089924) (`4m 41s`, `30/30` files, `221/221` tests, `5` smoke, `3` reg, demos `2/0`) |
| `CI #23` ([51257183102](https://github.com/lakshya14-ds/agentmesh/actions/runs/51257183102)) | `main` | **Success** (`6m 2s`) | [158330340880](https://github.com/lakshya14-ds/agentmesh/actions/runs/51257183102/job/158330340880) (`1m 15s`, `30/30` files, `221/221` tests) | [158330341211](https://github.com/lakshya14-ds/agentmesh/actions/runs/51257183102/job/158330341211) (`5m 58s`, `30/30` files, `221/221` tests, `5` smoke verified) |

### Exact-SHA six-route matrix at `dc92373cc74c8b886019032221703baf799bf989`

- **Windows (`agentmesh-main`):** Clean clone of `origin/main` @ `dc92373`, durable user-scoped Node `v24.24.0` (`%LOCALAPPDATA%\Programs\agentmesh-toolchain\node-v24.24.0-win-x64\node.exe`, SHA-256 `48D1892809AC34D21AED7B21B3FBF6D6A4273B34A6637215E02F2D8FCEFCB38E`) and Corepack `pnpm v11.25.0` shims (no admin, no machine-wide `PATH` edit; system `PATH` remains `v24.13.0` unless activated), provider keys unset. Frozen install (`264` reused), `lint`, `typecheck`, `test --maxWorkers=2` (`30/30` files, `221/221` passed in `107.71s`), `build` (`5` of `6` projects), `smoke` (`5/5`), `test:regression` (`3/3`), `demo:replay`, `demo:reconcile` (`receivingInvocations: 2`, `staleGuardInvocations: 0`), and clean post-run `git status` all passed.
- **Linux (`codex/am31-linux-replays-dc92373` @ `c8e1b4c708a08068a006d34b0d59c4da382fefd7`):** Dedicated run **`#24` / [`51264301768`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51264301768)** (job [`158353560108`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51264301768/job/158353560108)) completed **`Success`** in `1m 8s` (`59s` job, `17/17` steps). Verified `Frozen checkout: dc92373cc74c8b886019032221703baf799bf989 c1cc7f1370e04a32fccfb4cec780d4eaa0bd6626`, `Linux 7.0.0-1024-azure x86_64`, Node `v24.24.0`, pnpm `11.25.0`, frozen install (`+263`), build, provider keys unset, and clean post-run checkout. Historical branch `codex/am31-linux-replays` (`3817f31`) and run [`51112187797`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51112187797) remain intact.

| Route | Command | Windows (`dc92373`, clean clone) | Linux (`dc92373`, run `51264301768`) | Validated sample |
| --- | --- | --- | --- | --- |
| AM-25 Contribution Receipts | Separate evidence harness `../harness/scripts/replay-am31-contribution-review.mjs . AM-25` (from `codex/am31-linux-replays-dc92373`); supported CLI commands: [Shared CLI surface](CONTRIBUTION_RECEIPT_CONTRACT.md#shared-cli-surface) | **Pass** (`4` records, `5` on 2nd export, `1` bound check, `declared`/`Unknown`, overwrite refused, `TEST_COMMIT_CHANGED`) | **Pass** (`3s`; identical contract assertions) | [receipt.valid.json](../packages/contracts/fixtures/contribution/v1/receipt.valid.json) |
| AM-26 Review Delta | Separate evidence harness `../harness/scripts/replay-am31-contribution-review.mjs . AM-26` (from `codex/am31-linux-replays-dc92373`); supported CLI commands: [Commands](REVIEW_DELTA.md#commands) | **Pass** (`TEST_PASS_MATCHED` → `TEST_COMMIT_CHANGED`, `FILE_UNCHANGED`/`PATH_CHANGED`/`PATH_REMOVED`, `["new notes.md"]`, `target-not-descendant`) | **Pass** (`2s`; identical contract assertions) | [report.valid.json](../packages/contracts/fixtures/review-delta/v1/report.valid.json) |
| AM-27 Dependency Receipts | `node scripts/replay-dependency-receipt.mjs` | **Pass** (`2` manifests, `4` changes, `1`/`3` rationales, lockfile/metadata-only `true`, partial exit `3` with `3` rows) | **Pass** (`3s`; identical assertions) | [receipt.valid.json](../packages/contracts/fixtures/dependency-receipt/v1/receipt.valid.json) |
| AM-28 Same-Test Replay | `node scripts/replay-same-test.mjs` | **16/16 pass, 0 fail, 1 skipped** (`interrupted child` skipped on `win32`) | **17/17 pass, 0 fail, 0 skipped** (`9s`; `TEST_INTERRUPTED`, `{"status":"interrupted","exitCode":null}`, `inconclusive`, `removed`/`removed`) | [receipt.valid.json](../packages/contracts/fixtures/same-test-replay/v1/receipt.valid.json) |
| AM-29 Keep One, Undo One | `node scripts/replay-undo-preview.mjs` | **Pass** (all `8` `validatedResult` flags `true`, incl. Latin-1 message & `0xE9` patch) | **Pass** (`5s`; all `8` `validatedResult` flags `true`) | [undo-preview-report.valid.json](../fixtures/undo-preview-report.valid.json) |
| AM-29 PR `#4` regressions | `pnpm exec vitest run packages/cli/test/git-environment.test.ts packages/cli/test/undo-preview.test.ts` | **9/9 pass** (covered inside `30/30` / `221/221` root suite) | **9/9 pass, 2/2 files** (`4s`; `undo-preview` `6/6`, `git-environment` `3/3`) | — |
| AM-30 Merge Rehearsal | `node scripts/replay-merge-rehearsal.mjs` | **Pass** (`914a96f4` fail, conflict `["passed","passed"]`, `ea821322` pass, `5` refusals, cleanup verified) | **Pass** (`6s`; `fc5c0dc8` tree `989883e6` fail, conflict `src/max-seats.mjs` `["passed","passed"]`, `2d934b7c` tree `e0fe877b` pass, `5` refusals, cleanup verified) | [receipt.valid.json](../packages/contracts/fixtures/merge-rehearsal/v1/receipt.valid.json) |

Sanitized AM-28 POSIX receipt summary at `dc92373` ([job 158353560108](https://github.com/lakshya14-ds/agentmesh/actions/runs/51264301768/job/158353560108)):

```json
{"stage":"AM-28","cases":17,"posix":{"reasonCode":"TEST_INTERRUPTED","process":{"status":"interrupted","exitCode":null},"verdict":"inconclusive","baseCleanup":"removed","headCleanup":"removed"}}
```

### Supported host routes and documented evaluation data

- **Host routes:** Explicit CLI and JSON/Markdown file routes are verified for Codex, Antigravity, and Muse Code. Native skill auto-discovery across all hosts remains unverified ([AM-01–AM-14 audit](AM01_AM14_AUDIT.md), [SKILL.md](../skills/agentmesh/SKILL.md)).
- **AM-11 paired benchmark ([results](../bench/AM11_RESULTS.md)):** Exploratory `n = 3` pairs (`gemini-helium`, `temperature=0`, `thinkingBudget=0`): `3/3` AgentMesh vs `0/3` baseline correct first recommendations (median final reply `2,664 ms`), `0/2` incorrect carry-forwards per pair in both arms; earlier 6-arm probe returned empty replies and is excluded. Windows `verify` wall time: median `971 ms`, `8/15` runs under `1 s` (range `846.1–2,756.4 ms`).
- **AM-22 reconciliation comparison ([results](AM22_RESULTS.md), [raw JSON](../bench/AM22-comparison.json)):** `1` generated seats fixture, `2` sources, `8` claims on clean commit C: `2 → 1` recommendations, `1` distinct check, `1/1` approved invocation, `6/8` open rows, `0/8` incorrectly resolved, `0` stale-guard invocations at D.

### Version decision & Day 5 technical exceptions

- **Version decision (Option A chosen; tag/release pending approval):** `v0.2.0` is selected as the GitHub milestone tag for verified source commit `dc92373cc74c8b886019032221703baf799bf989`. All six workspace `package.json` manifests (`package.json`, `apps/viewer`, `packages/{ai,cli,contracts,core}`) and emitted `verifierVersion` stay at `0.1.0`. Annotated tag `v0.1.0-hackathon` remains preserved at `b43f1c6`. No tag, version bump, or GitHub Release has been created yet.
- **Day 5 technical exceptions / non-AM-31 items:**
  - **AM-16 (optional MCP server):** Skipped (stretch task; `packages/mcp` absent).
  - **AM-31 demo:** Deferred by maintainer. (Local `agentmesh-am14-final.mp4`, `2:52`, covers `v0.1.0-hackathon` only.)
  - **AM-15 (Devpost submission), organizer access, team disclosures, video upload:** Tracked separately outside this technical wrap-up (`Private` repo currently has `0` collaborators and `0` pending invites in `/settings/access`).
  - **Pre-existing v1 contract follow-up:** Strict v1 `report.json` `test-passed` rows do not carry a dedicated `namedCheck` field.
