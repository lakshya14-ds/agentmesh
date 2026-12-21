# AgentMesh audit through AM-14

**Scope.** The 19-page ForgeHacks build plan, from the workspace baseline through the Day 5 demo gate. The attachment and repository copy have identical extracted text across all 19 pages. The acceptance tables are on pages 10–12. The detailed checks, benchmark and demo requirements are on pages 13–15. AM-15 submission and AM-16 stretch work are outside this audit.

**Revisions.** The current checkout is `am-06-gemini-extraction` at `055788871e016112a845afb579a5ea1e684bba65` with existing work in progress. The existing `v0.1.0-hackathon` tag points to `b43f1c686576e9dd1e551306023006812e658a72`. Testing used the workspace and a separate, clean Windows clone of the tag, each with pnpm 11.25.0 and Git 2.50.0.windows.1. The tag and branch were left in place. The audit fixes are uncommitted.

## Milestone verification

| AM | Result | Evidence |
|---|---|---|
| 01 · Workspace | Local pass | Frozen install resolves all six projects. Root lint, typecheck, tests, build and smoke are wired into the Windows and Ubuntu matrix. [Baseline and event disclosure](BUILD_LOG.md). |
| 02 · Contracts | Local pass | The CLI and browser use the same strict v1 schemas. Compiled smoke tests accept the valid and missing-evidence examples, reject malformed and unknown-version reports, and retain per-claim evidence and reasons. [Contract and fixtures](CONTRACTS_V1.md). |
| 03 · Git fixture | Local pass; provider evidence historical | Real tests build the same A/B commits in two folders and cover HEAD, ancestry, staged/unstaged edits and missing objects. Earlier live Gemini access is recorded in AM-06. Current key and quota were unavailable. |
| 04 · Persistence and checks | Local pass | Repeat and concurrent init preserve configuration and existing records. Capture saves an observed passing run. Failing, timed-out, interrupted and dirty runs cannot establish an eligible clean pass. Verification preserves recorded check history. |
| 05 · Verifier | Local pass | The fresh replay emits the four golden outcomes. A shallow clone without A gives `SOURCE_UNAVAILABLE`. Divergent and older revisions, check changes and unrelated or referenced changes exercise conservative verdicts. Verification and exports preserve Git status and index bytes. |
| 06 · Gemini extraction | Offline pass; previous live success recorded | Provider mocks check bad responses, invented references, retries and cancellation. A compiled-CLI run without a key exits 2, saves no checkpoint and now prints the structured recovery command. The build log records an earlier live `gemini-helium` extraction at A with accepted references and all four verdicts at B. |
| 07 · Resume | Local pass; previous live ranking recorded | The zero-key packet preserves commits, reasons, receipt IDs and the rerun action. Missing-key AI ranking exits 0 and discloses local fallback. The Unicode overflow smoke verifies the 8,192-byte limit and resolves the encoded link to a schema-valid full report. |
| 08 · Viewer | Chrome pass | Production build opened locally in Chrome 159.0.8154.59. Bundled sample, real JSON import, schema-version and missing-field reports, 2 MiB size limit, and recovery all worked. Checked 1280×900 and 375×812. The 375 px layout had zero horizontal overflow. |
| 09 · Receivers | File route rehearsed; three-host results historical | The fresh Markdown exposes the exact same stale test, receipt and action as the report. The prior recorded Codex, Antigravity and Muse Code runs passed with explicit file or CLI routes. Native skill auto-discovery and a new three-host run remain unverified. The prior rough video exists locally and is 1:44. |
| 10 · Regression and CI | Windows local pass after test fix; hosted evidence inaccessible | The compiled regression covers a shallow missing object, a spaced Windows path and check argument, changes to the check configuration, dirty paths, and read-only verification. Both jobs are defined in CI. GitHub returned 404 for the cited Actions run through anonymous and connector access. |
| 11 · Paired benchmark | Reproduced from saved observations | Regenerated the three gold scenarios and graded six saved responses offline. The published CSV, prompts, replies and reports regenerated without a tracked diff. Provider calls were not repeated. [Results and limits](../bench/AM11_RESULTS.md). |
| 12 · Usability | Chrome and spillover pass | Keyboard Enter opens the stale claim, focus lands on its details, and Escape returns it to the row. A fresh report displayed the original receipt and the verifier's exact action. Three local requests loaded the app, with zero external requests and zero new requests after going offline. The published viewer screenshots are present. |
| 13 · Release candidate | Clean-clone replay passes; Windows test fix pending in a new candidate | A clean Windows clone of the existing tag completed the zero-key replay and exported `report.json` and `RESUME.md`. The old tag uses a five-second Vitest deadline and timed out on pinned Node even when run alone. The tag annotation reports a passing hosted Windows/Ubuntu run, which could not be independently confirmed. The remote browser and release links returned 404 while signed out. |
| 14 · Demo | Local rehearsal complete; public acceptance open | Rehearsed a real A receipt, B verification, real browser import and file-based handoff. An approved unit rerun on B and a new checkpoint produced `TEST_PASS_MATCHED`; the original A checkpoint still produced `TEST_COMMIT_CHANGED`. Prepared the [pitch, architecture and voiceover](AM14_DEMO.md) and an offline walkthrough measured at 1:48.02. Chrome played the local MP4 and FFmpeg decoded its video and narration. A live AI clip and signed-out public playback remain open. |

## Reproduction commands

Run from the project root with Node 24.24.0 and pnpm 11.25.0. The smoke, regression and replay commands use the compiled CLI.

```powershell
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm smoke
pnpm test:regression
pnpm demo:replay
git diff --check
```

The focused capture, Git and resume suites passed 21/21 in the edited workspace. Its default test run passed 124/124 across 14 suites. The unchanged, pinned-Node tag clone passed the same 124 cases with `pnpm test --testTimeout=20000` after the default timeout failure.

Browser QA used `pnpm --filter viewer preview --port 4177 --strictPort` and Chrome in a fresh Playwright context. Benchmark grading used `node bench/grade.mjs <saved-run-directory>` in the disposable clone and `git diff --exit-code -- bench` to check the published output. `node bench/build-scenarios.mjs <new-directory>` rebuilt all three gold cases.

## Observed replay

Source `e431472c6ab99e462e913b201194c34d428ee395` → receiving `e3b585a3fc1096213d47f839a9576d5116b28d85`.

| Claim | Outcome | Reason |
|---|---|---|
| The decision file is unchanged | Applicable | `FILE_UNCHANGED` |
| Unit tests passed on the source checkout | Needs Fresh Check | `TEST_COMMIT_CHANGED` |
| The upper-limit regression test remains open | Historical / Pending | `DECLARED_PENDING` |
| The happy path was manually validated | Unverified | `EVIDENCE_MISSING` |

The browser run used checkpoint `96c02b61-1173-4dfa-b9f4-25b89d03b637` and receipt `601d60c3-00c9-4667-9486-c7248c1ad016` from a fresh local replay. The report and packet both displayed “Rerun the approved named check on the receiving checkout.” A subsequent B check recorded receipt `8965eee6-511f-47b6-b22f-edefdb29db54` under new checkpoint `789c8cf2-7e9d-479e-ab57-50c3a05f64d3`.

The AM-11 comparison is exploratory. Correct first recommendation was 3/3 for AgentMesh and 0/3 for plain Markdown, with 0/6 incorrect carry-forwards per arm. AgentMesh's median final reply with a correct first recommendation was 2,664 ms, while plain Markdown had zero replies eligible for that median. AgentMesh handoff text was 3.30–3.36× larger. The published local CLI median of 971 ms is historical and includes process startup.

## Fixes in the current checkout

- **AM-13 · Clean-clone type resolution.** A fresh clone of `4fa8ca8` failed `pnpm typecheck` before the workspace was built. Applied the existing tagged source alias in [apps/viewer/tsconfig.json](../apps/viewer/tsconfig.json) to resolve contracts before `dist` exists.
- **AM-13 · Complete replay exports.** The current checkout only wrote JSON. Restored the already-tagged changes in [scripts/replay-day2.mjs](../scripts/replay-day2.mjs) to export and validate both files, check the packet's receipt and action, and assert that export preserves the fixture checkout. Updated the [reviewer guide](../README.md).
- **AM-06 · No-key recovery.** The missing-key CLI path explained how to set a key while omitting the offline command. [The CLI](../packages/cli/src/index.ts) now explains offline recovery for AI capture errors while preserving their exit codes. [Compiled smoke coverage](../scripts/smoke.mjs) checks exit 2, empty stdout, recovery instructions and unchanged checkpoint count.
- **AM-10 · Windows test deadlines.** Simultaneous exact-Node runs exceeded the five-second case deadline in Git-heavy tests. Several cleanups then encountered locked files. A sequential retry of the unchanged tag on Node 24.24.0 still timed out in five cases (119/124). [Vitest config](../vitest.config.ts) gives Windows cases up to 20 seconds and keeps the five-second deadline on other platforms.
- **AM-14 · Demo preparation.** Added the rehearsal script, pitch, architecture and voiceover. The MP4 and browser captures are delivered locally outside the source tree.

## Open gates and contract discrepancy

- The verification specification says to display a matched test's named check and receipt. Strict v1 result rows export the receipt ID and next action but have no dedicated field for the check name. The receipt stores `namedCheck`. A standalone viewer cannot reliably recover the name from only the report. Resolve the discrepancy with a maintainer-approved contract decision so existing v1 consumers can keep reading exports.
- No new live Gemini extraction, ranking, or benchmark request ran. No Gemini or Google API key was present. The clip describes the earlier live run and labels the current path as zero-key.
- The signed-out repository and release returned 404. No public video URL was supplied or found in the release files. This prevents a signed-out AM-14 pass. The Actions link in the tag is historical evidence. No local Linux runner was available.
- Host support remains limited to the explicit paths recorded in the build log. Native skill discovery was not established on all hosts.

**Next action.** Review the workspace fixes before cutting the candidate intended for public judging.
