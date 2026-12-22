# Build log and event disclosure

## Baseline and AM-01 · Dec 19, 2026 (IST)

The selected workspace contained the AgentMesh planning PDF and agent starter kit. It had no application Git repository or application commit to reuse. The starter kit documents were copied into this newly initialized repository.

The `am-01-baseline` tag identifies the first application commit. It includes the imported planning documents, pinned Node/pnpm/TypeScript tooling, workspace and shared package entry, private-state exclusions, local check commands, and Ubuntu/Windows CI workflow.

This work was started on Dec 19 IST, before the published event build opening on Dec 20 at 10:30 p.m. IST. The team should disclose all work in this baseline and subsequent pre-event entries separately from what it builds during the event. Record the exact event-start commit and add links or commits for the work done during ForgeHacks. [Official Rules](https://forgehacks-december-2026.devpost.com/rules) · [Devpost Overview](https://forgehacks-december-2026.devpost.com/)

## AM-02 · Dec 19, 2026 (IST)

Based on AM-01 commit `fde411f` (`am-01-baseline`). The `am-02-contract-v1` tag identifies the completed v1 contract checkpoint for follow-on work. AM-02 added strict Zod schemas, shared CLI defaults, portable fixtures and boundary tests. Fixtures describe example outcomes for a future verifier. See [the contract handoff](CONTRACTS_V1.md) for the inputs Muse Code and Antigravity should use.

AM-02 is pre-event work. Preserve the baseline when preparing the Devpost disclosure and record the new work separately. The next planned task is AM-03, which collects real Git snapshot data and creates a reproducible Git fixture.

Executed on Linux with Node 24.24.0 and pnpm 11.25.0. The frozen install, lint, typecheck, 18 Vitest cases, compiled build and package smoke checks passed. The GitHub Actions matrix is configured for Ubuntu and Windows. Its hosted runs and the two external agent reviews are still pending.

## AM-03 · Dec 19, 2026 (IST)

Based on AM-02 commit `d94846a` and its v1 schema. The `am-03-git-fixture` tag identifies the Day 1 implementation checkpoint. The CLI package now exposes `GitRepository.open`, `snapshot`, `inspectFileAt` and `compare` through `@agentmesh/cli/git`. The adapter reads the checkout without optional Git writes and checks that HEAD, branch and status stayed stable during capture. File metadata is anchored to the requested commit. Missing objects, diverged targets and incomplete shallow history are distinguishable. `pnpm fixture:generate` creates the reproducible A/B repository.

Codex was available in this environment. Antigravity and Muse Code host checks remain pending. Neither Gemini API key variable was configured, so the live Gemini Helium probe and quota check did not run. The Day 2 persistence and verifier work can use the offline fixture. Hosted Ubuntu and Windows CI runs are still pending.

This checkpoint is pre-event work. The next task is AM-04. AM-06 can proceed separately after the maintainer provides runtime access and a captured example for its live check.

Verified on Linux with Git 2.56.1, Node 24.24.0 and pnpm 11.25.0. Frozen install, lint, typecheck, 24 tests, build and compiled smoke checks passed. The adapter tests include repeatable fixtures, commit ancestry, shallow history, path changes, dirty state and unchanged index bytes.

## AM-04 · Dec 19, 2026 (IST)

Based on `3e2b2c0`. Shipped the local CLI entry point, repeat-safe initialization, immutable atomic publication of validated checkpoint and evidence records, and the explicit named-check runner. The runner records the real outcome and pre/post Git checkouts. Capturing a structured checkpoint inspects declared file paths and attaches their local evidence IDs. Private state stays ignored. The AM-04 test pass covered repeated/concurrent initialization, persistence, refused overwrites, dirty/failing/interrupted processes and timeouts.

## AM-05 · Dec 19, 2026 (IST)

Based on AM-04 commit `fe4744a`. Implemented the pure verifier in `packages/core` and the read-only CLI `verify` flow. Validated reports retain the v1 wire format. Local evidence is read by validated ID from the trusted local state directory. Missing and malformed evidence remain unverified. The runner stores actual program outcomes, while the verifier determines whether an outcome applies to a stable clean checkout. Report text applies basic local-path and credential-assignment redaction. Reports carry no local logs.

The executed Day 2 replay captured a passing `unit` receipt at fixture commit `e431472c6ab9` and verified at `e3b585a3fc10`. The ordered result codes were `FILE_UNCHANGED`, `TEST_COMMIT_CHANGED`, `DECLARED_PENDING` and `EVIDENCE_MISSING`. The compiled smoke also checks that verification preserves Git status and index bytes. `pnpm demo:replay` creates a fresh captured checkpoint, its emitted JSON report and a sanitized `.agentmesh/muse-notes.md` for AM-06.

Both Day 2 Codex tasks were completed before the event. The Gemini extraction path and live provider verification belong to AM-06. Hosted Windows CI remains unverified here.

## AM-06 · Dec 19, 2026 (IST)

Based on `dd905cb` (`am-05-verified-replay`) plus the documentation commits on `main`. Adds the Gemini extraction route for operator-approved notes with the deterministic verifier unchanged as the sole decider of claim status.

New `packages/ai` workspace package (pinned `@google/genai 3.12.0`, exact): typed `extractCheckpointDraft` entry point with an injectable provider for offline tests. The documented `gemini-helium` model ID is used with a structured JSON response (`responseMimeType: application/json` plus `responseJsonSchema`, per the [official structured-output docs](https://ai.google.dev/gemini-api/docs/structured-output)). `GEMINI_API_KEY` is read at runtime and never logged. The parsed model output is sanitized against a trusted local catalog (invented, missing, malformed, duplicate or kind-incompatible evidence IDs are dropped with a stderr count; the claim is kept) and validated by the shared `checkpointInputSchema` as the final boundary.

`packages/cli` now exposes two mutually exclusive routes sharing `captureCheckpoint`: `checkpoint --input <file>` (offline, unchanged, no credential or provider call) and `checkpoint --notes <file> --ai` (requires explicit opt-in). Ambiguous or incomplete flag combinations exit 2 before Gemini is contacted. Provider failures exit 3, leave no partial checkpoint, and print the offline recovery command `agentmesh checkpoint --input <file>`. Bounds: 32 KiB notes, 64 catalog entries, 15 s request deadline with cancellation, at most one retry on rate-limit/transient failures. Model inputs carry only the notes and minimal catalog metadata (evidence ID, kind, repo-relative path or named check).

Verified on Windows with Git 2.50.0, Node 24.13.0 and pnpm 11.25.0: frozen install, lint, typecheck, 54 Vitest cases (32 pre-existing plus 22 new for valid extraction, missing key, malformed JSON, schema mismatch, unknown/incompatible references, flag combinations, oversized input, timeout, cancellation, retry cap, and no-partial-checkpoint recovery), build, smoke and `demo:replay` all pass. The replay still captures the real unit receipt on A and verifies on B with `FILE_UNCHANGED`, `TEST_COMMIT_CHANGED`, `DECLARED_PENDING`, `EVIDENCE_MISSING` in order at commits `e431472c6ab9`/`e3b585a3fc10`, identical to the Day 2 baseline.

Pre-existing Windows failure found and confirmed on an untouched `dd905cb` worktree: `fixtures/limit-demo.ts` set `GIT_CONFIG_GLOBAL` to the `\\.\nul` device, which git-for-windows rejects, so every fixture-dependent test, smoke and replay failed here. Fixed with a platform-conditional path (nonexistent file on Windows, `/dev/null` elsewhere); Linux commit IDs are unchanged. The fixture file is otherwise untouched and remains Codex-owned — maintainer to review.

Live acceptance (disposable replay fixture, key present, no keys or raw responses recorded): detach at A, `checkpoint --notes .agentmesh/muse-notes.md --ai` with model `gemini-helium`. First run (10.4 s) dropped one model-miscopied receipt ID while keeping the claim truthful; the system prompt was then strengthened to copy IDs/checks/paths verbatim. Second run (9.6 s, exit 0, zero dropped references) captured checkpoint `c5026589-eaf2-4028-bc09-3ba5d4886e2c` at A linking the known unit receipt, preserving the pending regression and leaving the manual validation claim without evidence. `verify` on B returned the four golden reason codes with the matching meanings. AM-06 counts as fully verified; resume compilation stays with AM-07.

## AM-07 · Dec 19, 2026 (IST)

Based on `0557888` (AM-06) plus its local follow-up edits (bounded provider cancellation, safe diagnostics, Windows capture-test fix), all preserved untouched. Owns the resume compiler, the CLI `resume` integration, optional Gemini ranking and their tests. No shared contract change was needed: `ResumePacket` already carried the four v1 groups, and ranking metadata stays out of the schema (mode appears only in Markdown footers and stderr).

New `packages/ai/src/resume.ts`: `buildResumePacket` groups validated `VerifyReport` results into carryForward/recheck/pendingOrHistorical/evidenceGaps in report order and validates with `resumePacketSchema`; `renderResumeMarkdown` emits the bounded packet (goal, commits, counts, first action, four groups, author context with provenance, footer). Author and checkpoint text is escaped as inert Markdown (headings, fences, links, images, HTML, tables and list markers neutralized; claim text stays legible in quote blocks). `selectTopAction` prefers stale/blocking verifier actions in report order, then author next actions. `RESUME_BUDGET_BYTES` (8192) bounds entry inclusion only: complete entries are kept whole in recheck → pending → gaps → carryForward → author order, the rest are counted per section, and the header, footer and overflow reference are always whole.

New `packages/ai/src/rank.ts`: opt-in Gemini ranking reusing the AM-06 SDK, `GEMINI_MODEL_ID`, deadline and one-retry policy. The request carries only the goal (500 chars), claim IDs with status/reason/kind, and up to 16 enumerated actions (280 chars each); the structured reply may only reorder known claim IDs or pick one known action ID. Invented, duplicated or incompatible selections are dropped locally and never touch claims; timeouts, malformed replies and provider failures raise `AiExtractionError`.

`packages/cli/src/resume.ts` + `resume` command: `resume <id> [--out <path>] [--report-out <path>] [--ai]`. Reuses the read-only workspace path and `verifyCheckpoint`; the same validated checkpoint supplies constraints, failed attempts and next actions. `--out`/`--report-out` use exclusive-create (`wx`, `0o600`); an existing file is protected. Markdown goes to stdout by default; exit 0 for a valid packet with stale/pending/unverified claims, 2 for invalid input or budget spillover without `--report-out`, 3 for incomplete inspection (results still emitted) or I/O failure. Per the agreed overflow contract, spillover requires `--report-out`: the packet links only the report file this run wrote and re-validated, and omits nothing silently. Missing key, timeout, malformed reply or provider failure under `--ai` yields the deterministic packet with a `fallback (<category>)` footer and stderr disclosure, exit 0. `resume` never executes checks.

Verified on Windows 11 with PowerShell 5.1, Git 2.50.0, Node 24.13.0 and pnpm 11.25.0: frozen install, lint, typecheck, 88 Vitest cases (31 new: packet groups, top action, escaping, empty/partial input, byte budget with multibyte text, deterministic ordering, ranking validation/retry/cancellation/bounds, CLI output/protection/partial-inspection/intactness/fallback/spillover), build, smoke and `demo:replay` all pass. The replay still yields the golden commits `e431472c…/e3b585a3…` with `FILE_UNCHANGED`, `TEST_COMMIT_CHANGED`, `DECLARED_PENDING`, `EVIDENCE_MISSING`.

Fixture acceptance on the compiled CLI at B with the key unset: `resume <id>` exits 0 and the packet carries all four outcomes, exact evidence IDs, both commits, the verifier rerun as first action and `ranking: none`; status and index bytes unchanged. `--out` to a spaced path exits 0, a second write exits 3 with the file intact, `--report-out` exits 0, and `verify` still reports the four golden reasons. AM-06 extraction/offline-recovery tests still pass unchanged.

Live ranking probe (disposable fixture, harmless metadata only; model, outcome and elapsed time recorded, no raw content): `resume <id> --ai` with `gemini-helium`, exit 0 in 3.7 s, `ranking: gemini`. The model ordered the stale `unit` receipt first and selected the verifier's rerun action; all verdicts, reasons and evidence stayed local. The stale-test-first order plus the recommended rerun is the evidence AM-09 can cite.

Remaining: viewer (AM-08), skill/handoff acceptance (AM-09), benchmark (AM-11), MCP (AM-16). Hosted Linux/Windows CI runs are still pending. Next action: maintainer review and merge of AM-07 (uncommitted working tree).

## AM-11 · Dec 19, 2026 (IST) · Paired baseline comparison (exploratory, n = 3)

Ran on Windows 11 / PowerShell 5.1, Node v24.13.0, Git 2.50.0.windows.1, pnpm 11.25.0, receiver `gemini-helium` via the Gemini API (temperature 0, maxOutputTokens 1024, thinkingBudget 0, 120 s cap, 15 s pacing, one retry on 429/5xx). No verifier or CLI semantics changed; one shared-config addition: `vitest.config.ts` now excludes `**/.agentmesh/**` so disposable fixture repos are never scanned as suites (13 files, 117/117 tests pass, including 4 new bench lib tests).

Method frozen in `bench/METHOD.md`, gold in `bench/gold.json`, harness in `bench/*.mjs` (scenario builder, receiver runner, grader, walltime). Three disposable scenarios (later-commit A-to-B, dirty checkout, missing evidence) built offline with the compiled CLI; verifier output cross-checked against frozen gold before measuring. Arms alternated (baseline-first, agentmesh-first, baseline-first); each arm a fresh stateless call with the identical neutral request, no tools, no gold in prompts.

The scored run completed all 3 attempted pairs. The earlier configuration probe returned 6 empty replies and yielded 0 completed pairs. The saved probe records have no provider metadata establishing the cause. The scored run used the same `thinkingBudget: 0` setting in both arms.

Incorrect carry-forwards were 0/2 in every scored arm. AgentMesh gave the correct first recommendation in 3/3 pairs with a median final-reply time of 2,664 ms. Plain Markdown gave the correct first recommendation in 0/3 pairs. AgentMesh's final reply was faster in P1 and P2. Plain Markdown's final reply was 98 ms faster in P3. All six arms preserved pending work and cited evidence. Handoff size increased 3.30–3.36×. The original local `verify` run had a 971 ms median across 15 repetitions including startup, with 8/15 below one second. P1 and P2 show stale-receipt reruns. P3 shows a missing receipt that needs to be recaptured. See `bench/AM11_RESULTS.md`, `bench/results.csv`, `bench/responses/`, and `bench/inputs/`.

Gates: frozen install, lint, typecheck (root plus viewer), test (117/117), build, smoke, and `pnpm test:regression` all pass; default tests make no credential or live calls (no-key receiver run exits cleanly with a skip message). Hosted CI and any multi-model or pilot-cohort follow-up remain pending.

Offline correction: `node bench/grade.mjs <saved-scored-run>` regenerated the 6-row, 35-column CSV, 6 prompts, 6 replies, and 3 reports. Every artifact link resolved and its content matched the raw evidence. Two regenerations were byte-identical. The grader rejected the empty probe and the checked raw archive hashes stayed intact. The receiver runner leaves publication to the offline grader.

Windows recheck passed `pnpm install --frozen-lockfile`, `pnpm exec vitest run bench/lib.test.mjs bench/grade.test.mjs` (8/8), `pnpm lint`, `pnpm typecheck`, `pnpm test` (121/121 in 14 files), `pnpm build`, `pnpm smoke`, `pnpm test:regression`, and `git diff --check`. `node bench/build-scenarios.mjs <temp-dir>` reproduced all three gold scenarios and `node bench/run-receivers.mjs <manifest>` skipped with no key. `node bench/walltime.mjs <saved-P1-fixture> <checkpoint-id> 15` measured a 919 ms median with 14/15 under one second. The original wall-time samples remain in `bench/walltime.json`. The correction made no Gemini calls. Hosted CI was skipped.

Remaining: polish (AM-12), release candidate (AM-13), demo video (AM-14), Devpost (AM-15), optional MCP (AM-16). Next action: maintainer review and merge of the AM-11 working tree.

## AM-08 · Dec 19, 2026 (IST)

Based on `0557888` plus the uncommitted AM-06/AM-07 working tree edits on `am-06-gemini-extraction`. Added the local Vite + React + TypeScript + Tailwind v4 report viewer in `apps/viewer` (`"name": "viewer"`), wired into root `typecheck` and `build`, with `verifyReportSchema.safeParse(..., { jitless: true })`, 2 MiB pre-read size gate, bundled synthetic sample (`report.valid.json?raw`), `CLAIM_STATUS_LABELS` filters, keyboard/pointer claim inspection with focus return, wrap-safe 375 px layout, strict build-time CSP, and 21 focused viewer tests (110/110 total Windows tests passing). Chrome DevTools verified desktop, 375 px mobile, keyboard navigation, zero console errors, zero external requests, and offline bundled-sample loading. Real-file `upload_file` via Chrome MCP was blocked by the MCP server's workspace-root restriction; both real replay JSON exports passed `verifyReportSchema.safeParse` directly in Node.

## AM-09 · Dec 19, 2026 (IST)

Executed on Windows 11 / PowerShell 5.1, Node `v24.13.0`, Git `2.50.0.windows.1`, pnpm `11.25.0` via `corepack pnpm`. Preserved AM-06/AM-07/AM-08 working-tree edits on `am-06-gemini-extraction` (based on `0557888`). No commit was created and no verifier or shared-schema code was changed.

### Canonical A-to-B handoff (one replay reused across all hosts)

- Fixture root (disposable, outside repo): `C:\Users\Lakshya Arora\.gemini\antigravity\brain\b3d678dc-1a2c-48c7-95c9-68912ea9239b\scratch\am09-handoff`
- Source commit A: `e431472c6ab99e462e913b201194c34d428ee395` (detached, clean)
- Receiving commit B: `e3b585a3fc1096213d47f839a9576d5116b28d85` (detached, clean)
- Checkpoint ID: `ef36e604-bcab-4e72-b33e-72ec210040f3`
- File evidence ID (`claim-decision`, `FILE_UNCHANGED`): `ee3cc514-70fe-4c29-8da4-865ecc2b1473`
- Stale unit receipt ID (`claim-unit-pass`, `TEST_COMMIT_CHANGED`): `29c354d7-095a-4bd7-9606-799eb1adfeec`
- Verifier `nextAction` on `claim-unit-pass`: `Rerun the approved named check on the receiving checkout.`
- Canonical artifact hashes (SHA-256):
  - `.agentmesh\RESUME.md` (1,643 bytes): `5D478589B872777882675873A63DF7FE912DC31F38B231F68533DB8E8116FF55`
  - `.agentmesh\resume-report.json`: `20DB484A6F621A8AAFD38C38A609D32C7F6B26A7D7A032D055FBEA211A5749D5`
  - `.agentmesh\report.json`: `F99BD75BA96D7BEE26C76392967D78D554253278B9A87C3EE08BF31ED64C85EF`

### Skill discovery check (read-only; global host configs untouched)

- `muse skills validate skills/agentmesh --json` → `valid: true`, `compatibility.profile: "agent-skills-common-subset"`, `result: "compatible"`.
- `muse skills list --workspace <repo> --trust-workspace --source project --json` → `skills: []` (`skills/agentmesh/SKILL.md` is not in a project auto-discovery dir such as `.agents/skills/`).
- Antigravity `<skills>` list: `agentmesh` not present.
- Codex `~/.codex/skills/`: contains `.system`, `hatch-pet`, `unslop` (`agentmesh` not present).

### Cross-host receiver evidence matrix

All receiver sessions were fresh, isolated, read-only, given neutral prompts without the answer key, and instructed not to run a named check or edit code.

| Host / version | Route | Checkpoint & target commit | Observed evidence | Receipt & reason quoted | Recommended next action | Support label / outcome |
|---|---|---|---|---|---|---|
| Codex (`codex-cli 0.167.0-alpha.4.1`, Windows sandbox `read-only`, `--ephemeral`) | Command route (CLI attempted from B) | `ef36e604-…` · `e3b585a3…` | `node ...\cli\dist\index.js verify/resume` exited `1` (`Unable to read Git rev-parse`: `dubious ownership` under `CodexSandboxOffline` because AgentMesh strips `GIT_CONFIG_*` `safe.directory` overrides). Fell back to `.agentmesh/resume-report.json`, checkpoint, evidence JSON, and read-only `git`. | `29c354d7-095a-4bd7-9606-799eb1adfeec` · `TEST_COMMIT_CHANGED` (plus `FILE_UNCHANGED`, `DECLARED_PENDING`, `EVIDENCE_MISSING`) | Run the approved `unit` check on the receiving checkout | **Blocked (Windows sandbox CLI) + fallback pass** (explicitly disclosed; no native skill) |
| Codex (`codex-cli 0.167.0-alpha.4.1`, Windows sandbox `read-only`, `--ephemeral`) | Explicit Markdown (`RESUME.md`) | `ef36e604-…` · `e3b585a3…` | `Get-Content -Raw` on canonical `.agentmesh\RESUME.md` + read-only `git rev-parse` / `status` | `29c354d7-095a-4bd7-9606-799eb1adfeec` · `TEST_COMMIT_CHANGED` (all 4 outcomes preserved) | Rerun the approved AgentMesh `unit` check on the receiving checkout | **Explicit Markdown** · **PASS** |
| Antigravity (fresh isolated `self` subagent `6aeb9446-…`) | Command route (`verify` + `resume`) | `ef36e604-…` · `e3b585a3…` | `node ...\cli\dist\index.js verify` (exit 0), `resume` (exit 0), `git rev-parse`/`status` | `29c354d7-095a-4bd7-9606-799eb1adfeec` · `TEST_COMMIT_CHANGED` (all 4 outcomes preserved) | Rerun the approved named check on the receiving checkout | **Explicit CLI** · **PASS** (no native skill discovered) |
| Antigravity (fresh isolated `self` subagent `31b381e8-…`) | Explicit Markdown (`RESUME.md`) | `ef36e604-…` · `e3b585a3…` | `read_file` on canonical `.agentmesh\RESUME.md` + read-only `git rev-parse`/`status` | `29c354d7-095a-4bd7-9606-799eb1adfeec` · `TEST_COMMIT_CHANGED` (all 4 outcomes preserved) | Rerun the approved named check on the receiving checkout | **Explicit Markdown** · **PASS** |
| Muse Code `1.4.25` (`muse-spark-1.3`, `--disable-write --disable-shell`, session `01a28f52-…`) | Explicit Markdown (`RESUME.md`) | `ef36e604-…` · `e3b585a3…` | JSONL `tool.result` (seq 23): `Read text file ...\.agentmesh\RESUME.md` | `29c354d7-095a-4bd7-9606-799eb1adfeec` · `TEST_COMMIT_CHANGED` (all 4 outcomes preserved) | Rerun the approved named check on the receiving checkout | **Explicit Markdown** · **PASS** (did not inspect checkout; explicitly stated) |

*(Note: First `codex exec` CLI attempt failed on PowerShell embedded-quote splitting; fixed by piping prompt via stdin. First `codex exec` Markdown attempt hung waiting on stdin; fixed by piping prompt via stdin. No verifier or packet bugs were found.)*

### Viewer check & rough demo recording

- Chrome preview at `http://127.0.0.1:4173/`: `chrome_devtools/upload_file` hit the same MCP workspace-root restriction as AM-08, so the browser demo used the clearly labeled **Bundled sample** (`report.valid.json` synthetic fixture), filtered to **Needs Fresh Check**, and opened `claim-unit-pass` (`TEST_COMMIT_CHANGED`, `run-unit-a`, `"Rerun the approved unit check on the receiving checkout."`), with **0 console errors**.
- Recording/screenshots stay local in the Antigravity conversation artifact directory (`488f8b20-add1-4241-9531-acb70d980e95`); real `resume-report.json` and `RESUME.md` evidence remain separate in `scratch\am09-handoff\.agentmesh\`.

### Remaining gaps & next action

- Native skill auto-discovery across all three hosts is untested/uninstalled (repo keeps canonical `skills/agentmesh/SKILL.md` rather than `.agents/skills/`). All hosts passed via explicit routes.
- Codex's Windows `read-only` sandbox blocks AgentMesh CLI Git subprocess calls via `dubious ownership` because `packages/cli/src/git.ts` strips `GIT_CONFIG_*` env vars — flagged for maintainer/Codex review (not modified here to preserve repository isolation semantics).
- Real-file upload inside Chrome via MCP remains blocked by MCP workspace-root config; manual drag/pick in Chrome closes that gap. Hosted Linux/Windows CI remains pending.
- Remaining milestones: benchmark (`AM-11`), polish (`AM-12`), release candidate (`AM-13`), demo video (`AM-14`), Devpost (`AM-15`), optional MCP (`AM-16`). Next action: maintainer review of the Codex Windows sandbox `GIT_CONFIG_*` finding and merge/checkpoint before starting AM-11/AM-12.

## AM-10 · Deterministic regression gate

Preserved the AM-06 through AM-09 changes in the working tree based on `0557888`. Added the compiled `pnpm test:regression` entry point to both Ubuntu and Windows CI jobs. The replay checks a real shallow clone without source A (`SOURCE_UNAVAILABLE` for both evidence-backed claims), a real matching receipt on clean B (`TEST_PASS_MATCHED`), changed check configuration (`CHECK_CONFIG_CHANGED`), and unrelated and referenced worktree edits (`FILE_UNCHANGED` and `PATH_CHANGED` respectively, with `CHECKOUT_DIRTY` for the test pass). The named check and CLI inputs use paths with spaces. Each verification compares Git status and index bytes before and after.

Reviewed the AM-09 Codex trace. Git exited 128 with `dubious ownership` when the checkout owner differed from the restricted Codex account. The launcher environment had indexed `GIT_CONFIG_*` entries, and the adapter previously removed them all. The Git adapter now carries forward explicit absolute `safe.directory` entries from the indexed launcher config only when they cover the selected path. It preserves empty resets and continues to filter wildcard trust, repository redirection, unrelated config, malformed bundles, and ambiguous legacy parameters. No Git trust file or sandbox policy was changed. [Git protected configuration and safe.directory](https://git-scm.com/docs/git-config/2.50.0#Documentation/git-config.txt-safedirectory)

Windows verification used Node 24.13.0, Git 2.50.0.windows.1, and pnpm 11.25.0. Frozen install, lint, typecheck, `pnpm test` (113/113), build, smoke, `pnpm test:regression`, and `git diff --check` passed. The focused Git and verifier suites passed 14/14. A separate real Git query confirmed the retained path was recognized at command scope, and the compiled CLI reproduced the four AM-09 verdicts with synthetic Git-directory and unrelated config overrides in its parent environment. A fresh temporary Windows clone of the full candidate passed frozen install, build, smoke, and `pnpm test:regression`, and stayed clean. The temporary snapshot commit was outside the project checkout.

The live Codex read-only retest was blocked before Git started. The current sandbox launcher reported that its app runtime provisioning service was unavailable. Native recovery remains unverified. Linux was unavailable locally, hosted matrix jobs were not run, and default checks made no live provider requests. Next action is a read-only Codex smoke in a provisioned session using the AM-09 fixture before marking that host route recovered.

### AM-10 follow-up · Codex Windows read-only route

Codex Doctor reported incomplete elevated provisioning even though the installed sandbox service was running. The vendor's elevated setup returned exit `1`, and the sandbox log still reported missing or outdated protected Core registration. The documented MXC backend passed a one-command compatibility probe with `-c windows.sandbox=mxc`, `--include-managed-config`, and `--permission-profile :read-only`. The backend was selected for these commands only. [Codex Windows sandbox](https://learn.chatgpt.com/docs/windows/windows-sandbox)

Using the installed Codex `0.179.0-alpha.5.1` on Windows, both the direct MXC sandbox and a fresh ephemeral `codex exec` session with `-c windows.sandbox=mxc --sandbox read-only` ran `verify` and `resume` on AM-09 checkpoint `ef36e604-bcab-4e72-b33e-72ec210040f3` at B. Both commands exited `0` in each route. The report matched the saved results, including `TEST_COMMIT_CHANGED`, receipt `29c354d7-095a-4bd7-9606-799eb1adfeec`, and the recommendation to rerun the approved named check on B. The direct `resume` output matched the saved Markdown byte for byte, and the fixture status and index bytes stayed unchanged. The Codex read-only route is verified on MXC. Legacy elevated provisioning remains open.

## AM-12 · Dec 20, 2026 (IST) · Viewer usability pass, spillover guide, README & Chrome screenshots

Preserved all existing tracked and untracked AM-06 through AM-11 working-tree changes on `am-06-gemini-extraction` (HEAD `0557888`, nothing staged, nothing committed). No shared contracts, verifier rules, CLI behavior, or benchmark artifacts were modified.

### Changes

- **`apps/viewer/src/report-loader.ts`**: added `describeReasonCode(reasonCode, checkouts)` returning a concise plain-English explanation for every v1 reason code grounded in the report's actual source and receiving commits/worktree states (including `TEST_COMMIT_CHANGED` with unknown target checkout handling).
- **`apps/viewer/src/components/ClaimDetail.tsx`**: added **Why this status applies** and a **Recorded pass vs receiving checkout** comparison card (for checkout/commit-sensitive reasons), switched evidence heading to **Supporting receipt IDs** for `test-passed` claims, and labeled stale `nextAction` as **Recommended next action — receiving checkout** while keeping all imported text strictly plain text.
- **`apps/viewer/src/App.tsx`**: passed report checkouts to `ClaimDetail` and added a concise helper inside the **Review focus** bar guiding readers to filter or press Enter to inspect a claim.
- **`apps/viewer/test/report-loader.test.ts` & `apps/viewer/test/viewer.test.tsx`**: added focused regression tests covering `describeReasonCode` (commit-changed, unknown target, dirty checkout) and importing the real sanitized `bench/inputs/P1-report.json` through the **Review focus** shortcut to verify explanation, checkout comparison, receipt `8eb30109-97d4-4373-91b9-9b37e54d0858`, and verbatim `nextAction`.
- **`README.md`**: added a short zero-key **Quick reviewer path** near the top with repo-relative links to `report.valid.json`, `bench/inputs/P1-report.json`, and `pnpm demo:replay`; added a copyable spillover export guide with quoted paths, spaces, `#`, and fallback guidance when Markdown viewers suppress local links; embedded both production Chrome screenshots; and refreshed **Current checkpoint** to point to **AM-13**.
- **`docs/screenshots/viewer-overview.png` (`1280×1116`, full page) & `docs/screenshots/viewer-stale-detail.png` (`1280×900`)**: captured from the production viewer with the sanitized later-commit report `bench/inputs/P1-report.json` imported (no local absolute paths, keys, or raw state).

### Environment & ordered acceptance checks (Gemini credentials unset)

Windows 11 / PowerShell 5.1, Node `v24.13.0`, pnpm `11.25.0` (via `corepack pnpm`; `pnpm` is not shimmed on `PATH`), Git `2.50.0.windows.1`, Google Chrome `159.0.8154.59`.

- `corepack pnpm install --frozen-lockfile` → Exit 0 (`Already up to date`)
- `corepack pnpm exec vitest run apps/viewer/test/viewer.test.tsx apps/viewer/test/report-loader.test.ts` → Exit 0 (**2/2 files, 23/23 passed**)
- `corepack pnpm lint` → Exit 0 (`eslint . --max-warnings 0`)
- `corepack pnpm typecheck` → Exit 0 (root + `apps/viewer/tsconfig.json` + `apps/viewer/tsconfig.test.json`)
- `corepack pnpm test` → Exit 0 (**14/14 files, 123/123 passed**)
- `corepack pnpm -r run build` → Exit 0 (5/5 packages; viewer built in `274ms`: HTML 1.06 kB, CSS 23.62 kB, JS 327.98 kB / 96.08 kB gzip)
- `corepack pnpm smoke` → Exit 0
- `corepack pnpm test:regression` → Exit 0
- `git diff --check` → Exit 0

### Fresh replay & real spillover proof

- Fresh `corepack pnpm demo:replay` (`e431472c6ab99e462e913b201194c34d428ee395` → `e3b585a3fc1096213d47f839a9576d5116b28d85`, checkpoint `cb9069ff-e796-4e57-a64d-30c2e61743ca`, unit receipt `f621d51a-4260-42fe-8100-ee4b5ea57fe4`): `verify` exited 0 with `FILE_UNCHANGED`, `TEST_COMMIT_CHANGED`, `DECLARED_PENDING`, `EVIDENCE_MISSING` (one per status); Git status and `.git/index` SHA-256 (`1F34DA603F28EEC76BB262C7699D97FC89DD33EE3E32754E164539865F142F81`) were unchanged.
- Real spillover checkpoint `0b94727c-a869-418d-bf66-add3a3fdf8d9` (6,000-unit Unicode goal `"境界🎉".repeat(1500)`, captured on B):
  - `resume <id>` without `--report-out`: exited `2` with guidance to re-run with `--report-out <path>`.
  - `resume <id> --out ".agentmesh\packet folder\resume packet.md" --report-out ".agentmesh\report folder #1\overflow report #1.json"`: exited `0`, packet is `8,163` bytes (`<= 8,192`) valid UTF-8, discloses omissions, and contains encoded relative link `../report%20folder%20%231/overflow%20report%20%231.json`. Resolved relative to the packet, it matched the written JSON file, passed `verifyReportSchema.parse`, preserved checkpoint ID and full 6,000-unit goal. Because the overflow checkpoint was captured on B while the receipt belonged to A, the verifier truthfully emitted `EVIDENCE_MISMATCH` alongside `FILE_UNCHANGED`, `DECLARED_PENDING`, and `EVIDENCE_MISSING`.

### Real Chrome browser acceptance (Playwright `channel="chrome"`, `159.0.8154.59`)

Executed against the built viewer served by `corepack pnpm --filter viewer preview --port 4173 --strictPort` using native `#report-file-input` file uploads (avoiding the prior `chrome_devtools` MCP `upload_file` workspace-root restriction):

- Bundled sample (`report.valid.json`): PASS (synthetic banner + 4 outcomes).
- Real upload of `bench/inputs/P1-report.json`: PASS (`claim-unit-pass`, **Needs Fresh Check**, `TEST_COMMIT_CHANGED`, receipt `8eb30109-97d4-4373-91b9-9b37e54d0858`, `"Rerun the approved named check on the receiving checkout."`, checkout comparison, explanation).
- Real upload of fresh replay `.agentmesh/report.json`: PASS (receipt `f621d51a-4260-42fe-8100-ee4b5ea57fe4`).
- Real upload of spillover-linked `overflow report #1.json`: PASS (filename, checkpoint `0b94727c-a869-418d-bf66-add3a3fdf8d9`, four claims across three distinct statuses, full Unicode goal intact).
- Keyboard navigation & focus: PASS (`Enter`/`Space` filter & open, focus lands on `claim-detail-heading`, `Escape` and **Back to results** return focus to originating row).
- Narrow viewport `375×812`: PASS (`scrollWidth: 375`, `innerWidth: 375`, zero horizontal overflow).
- Error & recovery (invalid JSON, `report.invalid-version.json`, missing `task.goal`, `2 MiB + 1` oversized file → recover with `P1-report.json`): PASS (no partial rows rendered).
- Real Offline mode (`context.set_offline(True)`, no reload): PASS (bundled sample + real `P1-report.json` import + filter + detail inspection; **0 new network requests**).
- Totals: **3** local requests, **0** external requests, **0** console errors, **0** console warnings, **0** page errors.

### README review & remaining items

- Own walkthrough (not an external first-time human reader): all repo-relative links and embedded screenshot paths in `README.md` verified to exist on disk.
- No hosted Linux/Windows CI run executed in this session. `corepack pnpm build` was run as `corepack pnpm -r run build` because `pnpm` is not shimmed on `PATH` in PowerShell. No Gemini API calls were made (offline AM-11 evidence reused as-is).
- Remaining: **AM-13** release candidate from a clean clone, **AM-14** demo video, **AM-15** Devpost submission, optional **AM-16** MCP. Next action: maintainer review of the uncommitted working tree and cut **AM-13**.

### Follow-up fixes and verification

- The README creates both export directories in PowerShell and Bash before calling the compiled CLI. The viewer launch command runs from the AgentMesh repository root.
- `PATH_CHANGED` describes how the receiving path differs from the recorded file evidence, including local edits at the same commit. File claims show neutral checkout labels. Test claims retain the recorded-pass comparison. The viewer regression covers a same-commit dirty file import and the verifier's next action.
- On Windows 11 with Node `v24.13.0`, pnpm `11.25.0`, and Git `2.50.0.windows.1`, `pnpm install --frozen-lockfile`, `pnpm exec vitest run apps/viewer/test/viewer.test.tsx apps/viewer/test/report-loader.test.ts` (24/24), `pnpm lint`, `pnpm typecheck`, `pnpm test` (124/124 across 14 files), `pnpm build`, `pnpm smoke`, `pnpm test:regression`, and `git diff --check` passed.
- `pnpm demo:replay <temp-dir>` reproduced the four expected reasons and preserved Git status and index bytes during verification. The README PowerShell block ran with both output directories initially absent and wrote an 8,163-byte packet. The encoded relative link resolved to the schema-valid JSON containing the full goal. The oversized checkpoint still exited 2 without `--report-out`.
- Chrome `159.0.8154.59` imported the linked spillover report, fresh replay, saved P1 report, and a real same-HEAD `PATH_CHANGED` report. The latter showed the same commit for both checkouts, clean source and dirty receiving states, file evidence, and the verifier's action. The existing stale-pass detail, keyboard focus, file-error recovery, 375 px layout, and offline imports passed. Chrome made no external requests, no new requests after switching offline, and logged no warnings, console errors, or page errors. All 24 README relative references resolved.
- Hosted CI was skipped. No Gemini calls were made. The changes are ready for maintainer review before AM-13.

## AM-01 through AM-14 audit · Dec 20, 2026 (IST)

Compared the build-plan attachment with the repository plan and audited every acceptance gate through AM-14. Applied the existing tagged viewer TypeScript and dual-export replay fixes to the older working tree, added the no-key structured recovery diagnostic and compiled regression, and extended the Windows test deadline after real-Git tests timed out during simultaneous runs.

On Windows with the pinned Node 24.24.0 and pnpm 11.25.0, the updated checkout passed frozen install, lint, typecheck, all 124 tests in 14 files, build, compiled smoke, verification regression, and zero-key replay. Chrome imported the actual report at desktop and mobile sizes and exercised offline, keyboard and validation paths. Regraded all six saved AM-11 arms and reproduced the published artifacts. Prepared the AM-14 local narrated walkthrough and measured Chrome playback at 1:48.02.

The [audit report](AM01_AM14_AUDIT.md) gives the per-task checks, tag verification, contract discrepancy and release blockers. The [rehearsal handoff](AM14_DEMO.md) contains the pitch, architecture, script and remaining signed-out acceptance checks.

## AM-17 · Reconciliation contract and demo fixture · Dec 20, 2026 (IST)

Built from the audited working tree on `am-06-gemini-extraction` at `0557888`. Added the separate `reconciliation-report` envelope and its example, plus a repeatable fixture with two linked source worktrees and one receiving worktree. Pinned the Git history and expected review stages. [Contract and fixture handoff](RECONCILIATION_CONTRACT.md)

On Windows with Node 24.24.0, pnpm 11.25.0 and Git 2.50.0.windows.1, the focused command `pnpm exec vitest run packages/contracts/test/reconciliation.test.ts fixtures/reconciliation-demo.test.ts packages/contracts/test/contracts.test.ts` passed 34/34. The first focused run exposed a reporter-specific test assertion. The final assertions check exit outcomes and the test name independently of reporter formatting.

`pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (140/140 in 16 files), `pnpm build`, `pnpm smoke`, `pnpm test:regression`, `pnpm demo:replay` and `git diff --check` passed. A compiled import accepted the new example and the legacy parser rejected that separate format. The existing replay still produced the four golden verdicts.

`node fixtures/reconciliation-demo.ts` generated the same commits in separate directories. The existing compiled `agentmesh check --name unit` recorded exit 0 on A (`bcddfa9`), exit 0 on B (`56cf17e`), exit 1 on merge C (`933b35c`) and exit 0 on correction D (`410a35c`). The four receipts had distinct IDs, matching clean before and after checkout snapshots, and the corresponding commit. Logs and receipts stayed in the disposable fixture. Hosted CI and provider calls were outside this run.

Next is AM-18, which implements deterministic grouping and the CLI producer against this contract.

## AM-17 through AM-20 · Windows implementation and handoff

Base HEAD was `055788871e016112a845afb579a5ea1e684bba65` on `am-06-gemini-extraction`. The audited AM-14 baseline and AM-17 artifacts were present in the working tree. No new commit was created.

| Task | Observed result |
|---|---|
| AM-17 | Rechecked the strict envelope, broken references, v1 compatibility and pinned worktree fixture. The three focused files passed 34/34. |
| AM-18 | Compiled CLI reconciled two checkpoints in one store. A missing receipt remained visible. Two source rows formed one group on C. Dirty state and changed configuration each suppressed grouping with a specific reason. |
| AM-19 | Linked stores with spaces in their Windows paths supplied independent evidence. A flagged B before integration. A separate clone with the same commits and no local store returned UNRELATED_WORKTREE before checkpoint lookup. Read-only reviews preserved receiving Git status and index bytes. |
| AM-20 | One guarded unit invocation failed on C (default 8 exceeded maximum 6). At D the old C guard, an incomplete guard, a mismatched definition and a dirty receiver started zero named-check processes and wrote zero receipts. One fresh D invocation passed. A second report included an independent syntax group. Only unit matched. Source checkpoint and evidence files remained byte-identical. |

Changed implementation paths are `packages/core/src/{index,reconcile,run-issue}.ts`, `packages/core/test/reconcile.test.ts`, `packages/cli/src/{capture,git,index,reconcile,verify}.ts`, `scripts/replay-reconciliation.mjs`, `package.json`, and `.github/workflows/ci.yml`. Usage and handoff updates are in `README.md`, `docs/RECONCILIATION_CONTRACT.md`, and this log.

Windows checks with Node 24.24.0 and pnpm 11.25.0 (via Corepack) passed:

- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (143/143 across 17 files), and `pnpm build`.
- `pnpm exec vitest run packages/core/test/reconcile.test.ts packages/contracts/test/reconciliation.test.ts fixtures/reconciliation-demo.test.ts packages/contracts/test/contracts.test.ts` (37/37).
- `pnpm smoke`, `pnpm test:regression`, `pnpm demo:replay`, `pnpm demo:reconcile`, and `git diff --check`.

The successful reconciliation replay exported five validated JSON reports. Local copies from this run are under `.agentmesh/am20-MyzTcC/`. Run `pnpm demo:reconcile` after building to regenerate them in a fresh fixture. The first replay assertion expected file continuity for the divergent right source before integration. The corrected replay checks TARGET_NOT_DESCENDANT for that file, consistent with the existing verifier.

Hosted CI, Linux execution, and live provider calls were skipped. The CI matrix now includes the reconciliation replay. Next action is maintainer diff review, followed by the AM-21 viewer handoff using the C failure and D pass reports.

## AM-20 guard and resume export review fixes

Working tree on `am-06-gemini-extraction` at base `0557888`. Both new regression tests failed against the original implementation. Moving HEAD during the configuration read produced a receipt, and a missing Markdown output directory stranded the JSON export.

- `packages/cli/src/capture.ts` now loads the check definition before the final pre-run snapshot. `packages/cli/test/capture.test.ts` switches a real fixture checkout during the configuration read and checks for TEST_COMMIT_CHANGED, absence of the child marker, and empty evidence and log directories.
- `packages/cli/src/resume.ts` tracks files opened exclusively by each export and rolls them back if the export fails. `packages/cli/test/resume.test.ts` exercises a missing directory, an existing packet, retry at the original paths and preservation of the successful outputs.

On Windows with Node 24.24.0 and pnpm 11.25.0, `pnpm exec vitest run packages/cli/test/capture.test.ts packages/cli/test/resume.test.ts` passed 17/17. `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (145/145), `pnpm build`, `pnpm smoke`, `pnpm test:regression`, `pnpm demo:replay`, `pnpm demo:reconcile`, and `git diff --check` passed. The reconciliation replay in the temporary fixture `agentmesh reconciliation lV5X4h` recorded one failed check at C, zero stale guard invocations, and one passing check at D. The independent syntax group remained open. Hosted CI and Linux were not run locally. The fixes are ready for maintainer review.

## AM-21 viewer and AM-22 Windows candidate verification

AM-21 added strict reconciliation import alongside legacy verify reports, with source verdicts, scoped group links and receiving receipt details. In offline Chrome 159.0.8154.59, imports at 1440×940 and 375×812 showed the blocked right source, C failure, D pass and independent open syntax group. Keyboard import, source-link focus, malformed-file recovery and subsequent legacy import passed without horizontal overflow, console errors or additional requests. After the final build, a repeat run timed out reopening the native file chooser on mobile. The final desktop and mobile runs exercised the keyboard chooser on first import, selected subsequent files through the file input, and passed all content, focus, offline and recovery assertions.

AM-22 compared two compiled verify reports with one reconciliation report on the same C checkout and evidence. The baseline presented two recommendations and reconciliation presented one group. Both arms invoked one distinct check once, observed failure, left six of eight source rows open and incorrectly resolved zero. See [results and reproduction](AM22_RESULTS.md).

An isolated verification repository captured the candidate based on `0557888` at `a726b509247e9722e31fc622b2f52693688cc3a8`. A fresh local clone of that snapshot passed `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (146/146 in 17 files), `pnpm build`, `pnpm smoke`, `pnpm test:regression`, `pnpm demo:replay`, and `pnpm demo:reconcile` on Windows with Node 24.24.0 and pnpm 11.25.0. The clone finished clean. The replay observed two receiving invocations and zero stale-guard invocations. The working branch remains uncommitted. Ubuntu execution and signed-out source access are open. The maintainer deferred the video.

## AM-25 readiness check

The default branch `am-06-gemini-extraction` points to PR #1 merge commit `3f149345244ced96fb0e909f39f04341030478f4`. Its [post-merge CI](https://github.com/lakshya14-ds/agentmesh/actions/runs/50738169822) passed on Ubuntu and Windows. The merged tree contains the named-check runner, reconciliation contract and linked-worktree fixture. The [six-feature execution plan](AGENTMESH_POST_AM14_EXECUTION_PLAN.md) is the supplied maintainer document.

GitHub reports private visibility and only the owner in the collaborator listing. Signed-out requests to the repository and README pinned at the merge commit both returned HTTP 404. External review still requires an access grant. Development can proceed locally. Video remains deferred.

Start AM-25 with Muse Code and Codex agreeing on the versioned contribution receipt and one golden JSON sample. Distinguish declared tool identity and review actions from Git-observed edits and named-run evidence. Exercise Unknown attribution, dirty or stale evidence, and repeat saves. Antigravity can consume the agreed sample in the viewer. Keep AM-26 and AM-27 dependent on that contract; agree on the shared AM-28 scratch runner before AM-29 and AM-30. AM-31 integrates all six.

## AM-25 · Contribution receipts and three-agent acceptance · Dec 21, 2026 (IST)

Maintainer-approved candidate `cdd01417c33f2a0f874a7352dea2f217eccbbd41` was merged locally as `2f294ffb4fb3e71d470087f54fba87a4703e72b2` on `codex/am25-local-merge`. The merge used the tracked default-branch tip `3f149345244ced96fb0e909f39f04341030478f4` and retained both agent handoff commits. The local default checkout held uncommitted work, so the merge was kept on a separate branch.

The three agents shared one disposable Windows checkout with a spaced path and task `AM25-clamp-regression`. The fixture stayed clean at `d6dc79a5fd9a17dd4b28890748ba26de00e535eb`.

| Contributor | Accepted evidence |
|---|---|
| Codex | Implementation record `a43779e8-b492-4823-9bd5-6070587d26a7`. Git confirmed that the range from `e3b585a3fc1096213d47f839a9576d5116b28d85` changed only `src/limit.test.mjs`. The added assertion checks that an input of 12 clamps to 10. |
| Antigravity | Review record `9f3d5c8f-c9a7-430d-8f77-0e5fa4bc9b00` records the declared `inspected` action at the pinned commit. |
| Muse | Check record `26c9e062-4aa0-49d3-a394-9920f6821a32` links session-bound receipt `5ab99485-d33f-4669-9718-5fcbff4fa37e`. The guarded `unit` run exited 0 with two tests passing and clean start and end snapshots at the pin. |

The JSON and Markdown exports agreed on the task, roles, commits, observed path and receipt. Chrome imported the final JSON at 1280×800 and 375×812 with zero console errors or warnings and zero external requests. The standalone viewer showed Applicability Unknown. Attaching the verifier report for checkpoint `a3ac92ed-2c1b-4b65-8429-985fffacdbf0` showed Applicable and `TEST_PASS_MATCHED` for the same receipt. After the merge, compiled `verify` reproduced that result and preserved the fixture status and Git index.

Final local checks passed on Windows with Node 24.24.0, pnpm 11.25.0 through Corepack and Git 2.50.0.windows.1.

- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build` and `git diff --check`.
- `pnpm exec vitest run packages/cli/test/contribution.test.ts packages/cli/test/capture.test.ts packages/contracts/test/contribution.test.ts apps/viewer/test/report-loader.test.ts apps/viewer/test/viewer.test.tsx` passed 51/51. `pnpm test` passed 170/170 across 19 files.
- `pnpm smoke` passed all five checks. `pnpm test:regression` passed all three scenarios.
- `pnpm demo:replay` reproduced the four expected verifier outcomes. `pnpm demo:reconcile` recorded two receiving invocations and zero stale-guard invocations.

The acceptance JSON, Markdown and raw run log remain in the local fixture. Hosted CI, Ubuntu and live provider calls were outside this local gate.

## AM-26 · Review Delta local acceptance · Dec 21, 2026 (IST)

Maintainer-approved candidate `49ff21a2a673c8e77ffacee564375dec8a1a89eb` was merged as `b8d7aba2f8dda7b3fa901cb18c70f74c5fa0fe29` on `codex/am26-local-merge`, based on the accepted AM-25 tip `3449757744005aa247bb4a9ceb800495ae8325c1`. The merge preserves shared prerequisite `c777d72aedcec6c6165a8269db043d7eac67e36a` and matches the candidate tree. The original default checkout and its local edits were preserved.

[Review Delta](REVIEW_DELTA.md) adds scoped, task-bound review markers and a read-only comparison command. The candidate review validated all 13 Antigravity handoff reports. After the merge, a fresh compiled CLI replay produced eight validated reports in a disposable Windows checkout with spaces in its path.

The fresh run used task `AM26-codex-independent`, marker `6ab98074-85be-49e1-b099-c9356c20d88d`, and checkpoint `ce165f56-e050-462f-914a-79edc7370796`. The marker reviewed two files at A (`88d3b8f9fe00c2a113cfb3174cdcb0745cfd9d5b`). A real named `unit` run emitted receipt `42bde6e1-40a8-4f41-ae2f-2a66c23f4026`.

| Scenario | Observed result |
|---|---|
| Same checkout at A | Both reviewed paths reported `FILE_UNCHANGED`. The separate check verdict was `TEST_PASS_MATCHED`. |
| Descendant B (`3a7d95afe9c846d6daf1bae7f3b9e7dbcd75155a`) | `docs/limit notes.md` stayed unchanged. `src/limit.mjs` reported `PATH_CHANGED`. `docs/extra context.md` appeared outside the review scope. The same check receipt returned `TEST_COMMIT_CHANGED`. |
| Dirty path and exact revert | Editing a reviewed file locally produced `PATH_DIRTY`. Restoring the reviewed blob and mode in a descendant commit returned the path to `FILE_UNCHANGED`; the check stayed stale. |
| Committed rename | The original reviewed path reported `PATH_REMOVED`, and `docs/archived limit notes.md` appeared outside scope. |
| Divergence, missing source and incomplete history | Previously reviewed paths stayed unverified with `TARGET_NOT_DESCENDANT`, `SOURCE_UNAVAILABLE` or `HISTORY_INCOMPLETE`, respectively. Divergence included files with identical bytes. |

Each comparison preserved HEAD, index bytes, status and stored evidence. The fixture recorded one named-check invocation at A and zero during comparison. The raw logs and reports remain local to the disposable fixture.

Final Windows checks passed on pinned Node 24.24.0 and pnpm 11.25.0 through Corepack.

- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build` and `git diff --check`.
- `pnpm exec vitest run packages/contracts/test/review-delta.test.ts packages/cli/test/review-delta-shared.test.ts packages/cli/test/review-delta.test.ts packages/cli/test/git.test.ts` passed 23/23. `pnpm test` passed 185/185 across 22 files.
- `pnpm smoke` passed all five checks. `pnpm test:regression` passed all three scenarios.
- `pnpm demo:replay` reproduced the four expected verifier outcomes. `pnpm demo:reconcile` recorded two receiving invocations and zero stale-guard invocations.

AM-26 local acceptance is complete. Hosted CI, Ubuntu and live-provider checks were outside this local gate.

## AM-27 · Dependency Receipts candidate · Dec 21, 2026 (IST)

The candidate on `codex/am27-dependency-receipts` is based on the approved AM-26 tip `fe42b75195630dcb60bddf0645d80d9cf2f25770`, with AM-26 feature commit `49ff21a2a673c8e77ffacee564375dec8a1a89eb` confirmed in its history. The candidate is local and the merge is pending maintainer approval.

[Dependency Receipts](DEPENDENCY_RECEIPTS.md) explains the command, endpoints, rationale and exit codes. Each comparison reads committed direct dependency declarations and reports manifest-level evidence gaps alongside available results.

### Compiled Windows replay

`node scripts/replay-dependency-receipt.mjs` passed on Node 24.24.0 in a disposable repository with spaces in its path. Task `AM27-workspaces` used session `13b04324-ceea-4678-90c9-9da0fa1c10bd` and compared `9bbc0cc8e0e198838f25161845adda29300fab83` to `398fe2b3876888b2faa3f91d1e84e4954a1bf9a7`.

| Manifest | Observed change |
|---|---|
| `packages/api tools/package.json` | Added runtime `kleur` at `^4.1.5`, removed development `tsx` at `~4.1.0`, and updated development `vitest` from `^3.1.0` to `^4.1.0`. |
| `packages/web client/package.json` | Moved `left-pad` from runtime `1.3.0` to development `~1.3.1`. |

The `kleur` rationale linked `914424a8-6e76-4bc8-afe8-b0396bcff5ee` for Fixture implementer with declared attribution. Three rows reported missing rationale. `26719e083483c9e0faccd920e703c4e755fee9ff` produced a lockfile-only receipt. `e46735883edd0807d53febf710c6378d31ab3fc5` changed manifest metadata and a lockfile with no supported dependency changes. The dirty checkout produced byte-identical main receipt JSON. HEAD, status, index bytes and AgentMesh state were preserved during comparison. A missing source exited 3 with `SOURCE_UNAVAILABLE`, and a repeat export exited 3 while preserving the original file. The run retains `main.json`, `lockfile-only.json`, `manifest-metadata.json`, and `rationale.json` in its local export directory.

### Candidate checks

- Windows Git 2.50.0.windows.1 and Node 24.24.0. Corepack ran pnpm 11.25.0 with the pinned Node binary, confirmed by `pnpm exec node --version` and executable lookup.
- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `git diff --check`, and `git diff --cached --check` passed.
- `pnpm exec vitest run packages/contracts/test/dependency-receipt.test.ts packages/core/test/dependency-delta.test.ts packages/cli/test/dependency-receipt.test.ts packages/cli/test/git.test.ts packages/cli/test/review-delta.test.ts` passed 28/28 across five files. `pnpm test` passed 197/197 across 25 files.
- `pnpm smoke` passed five checks. `pnpm test:regression` passed three scenarios. `pnpm demo:replay` produced applicable, stale, pending and unverified results. `pnpm demo:reconcile` recorded two receiving check invocations and zero stale-guard invocations.
- Initial lint failures were resolved using Unicode control-character checks and explicit Node imports. An initial full run exposed an AM-26 receiver compatibility regression. Moving the common diff function outside the class preserved the wrapped repository receiver, and the final focused and full suites passed.
- Hosted CI, Ubuntu and live provider checks were skipped.

### AM-27 · Partial-receipt review fix · Dec 21, 2026 (IST)

The follow-up on `codex/am27-dependency-receipts` addresses the review finding against `deb5a3061840859b09608fc350b0d00161802240`. Rationale for an unavailable manifest is emitted separately as `unverifiable` with `MANIFEST_UNAVAILABLE`. The declared text and task-scoped contribution attribution are preserved. The partial receipt retains verified sibling rows and exits 3.

On Windows with Node 24.24.0 and pnpm 11.25.0, the compiled replay initially reproduced exit 2 with `RATIONALE_ROW_MISMATCH` on the previous binary. After rebuilding, `node scripts/replay-dependency-receipt.mjs` verified exit 3, three observed sibling rows, one unverifiable declaration, and byte-identical JSON on stdout and in `partial.json`. The original independent review fixture also exited 3 and preserved all four previously observed rows.

- `pnpm exec vitest run packages/contracts/test/dependency-receipt.test.ts packages/core/test/dependency-delta.test.ts packages/cli/test/dependency-receipt.test.ts` passed 13/13. `pnpm test` passed 198/198 across 25 files.
- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm smoke` (5/5), `pnpm test:regression` (3/3), and Git diff checks passed.
- Hosted CI, Ubuntu, live providers, and the standalone Day 2 and reconciliation demos were outside this follow-up run. The merge is pending maintainer approval.

## AM-27 · Dependency Receipts local acceptance · Dec 21, 2026 (IST)

The maintainer approved `9bba0951761082ac418cca71a06866e68730150d`. It was merged locally as `b4e6ab8a938d54ac5073facd9644918dae24483c` on `codex/am27-local-merge` in a separate integration worktree. The first parent is the approved AM-26 base `fe42b75195630dcb60bddf0645d80d9cf2f25770` and the second parent is the approved candidate. Git verified that the merge tree matches the candidate tree exactly. Both source branch tips were preserved.

The fresh `node scripts/replay-dependency-receipt.mjs` run on the merged tree used task `AM27-workspaces` in a Windows repository with spaces in its path. Comparing fixture commits `92b0af0f49536362030351e71a3b4905c826ab5c` and `be9de206e8b93dc5f3c14fea3e576a2c8b8cfdd0` produced four dependency changes across two manifests. The partial comparison against `9210ff27e640436c773a101a629730c4e6a1e612` exited 3, preserved three verified sibling rows, and returned one unverifiable rationale with `MANIFEST_UNAVAILABLE`. Stdout matched the file export. The replay also passed lockfile-only, dirty-checkout, missing-source and overwrite checks, and preserved HEAD, status, index bytes and local evidence. The reports remain in the disposable fixture.

- Windows used Git 2.50.0.windows.1 and Node 24.24.0. Corepack ran pnpm 11.25.0 with the pinned runtime, confirmed by `pnpm exec node --version`.
- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build` and Git diff checks passed. `pnpm test` passed 198/198 across 25 files.
- `pnpm smoke` passed five checks and `pnpm test:regression` passed three scenarios.
- `pnpm demo:replay` reproduced the four expected verifier outcomes. `pnpm demo:reconcile` recorded two receiving check invocations and zero stale-guard invocations.
- Hosted CI, Ubuntu and live provider checks were outside this local acceptance run.

## AM-28 · Same-Test Replay local candidate

Based on the exact hosted PR #2 merge `a0f3c093db6cb79d9e1129119f2422e5cc075dea`. The local Git tree matched the approved AM-27 integration tip `948883e9566ab00680b99f2aa2d2b9c5bf090973`. The candidate is on `codex/am28-same-test-replay` and awaits maintainer review.

[Same-Test Replay](SAME_TEST_REPLAY.md) compares a selected committed Node test at two pinned revisions using a fixed named-check definition. The reusable `@agentmesh/cli/disposable-git` lifecycle provides independent detached checkouts, bounded Git operations and an explicit cleanup result. The AM-28 comparison receipt records each side and is separate from ordinary test evidence.

The compiled `node scripts/replay-same-test.mjs` run created a disposable Windows source checkout with spaces in its path. The base was `e42063441a482a5878e9fbc57ffed3e3a3d2e06f`, the head was `ffd690798f9fc2cae974faa18914cae35dbf5114`, and the selected test artifact came from `f9375076d7da39019effb5173dd2fda13aec042e`. Both endpoint files initially differed from the selected CRLF blob. The receipt confirmed matching artifact digests before and after both runs. The source HEAD, branch, refs, worktree status, index bytes, check configuration, files and local evidence remained identical.

| Windows scenario | Observed result |
|---|---|
| Selected assertion at both revisions | Base recorded `ASSERTION_FAILED` and head recorded `TEST_PASSED` for `clamps seats to six`. Comparison returned `expected-fail-to-pass`. |
| Both passed or both failed | The replay returned `pass-to-pass` and `fail-to-fail`, with both process outcomes and failure identities retained. |
| Unrelated assertion, import error or assertion-shaped generic error | Comparisons remained `inconclusive` with the head pass preserved. |
| Missing or skipped test, nested observations and early exit with TAP-like stdout | The reports preserved the appropriate unavailable or unsupported observation. They did not classify an expected failure. |
| Timeout, scratch artifact mutation and missing endpoint | The affected side recorded `TEST_TIMEOUT`, `SNAPSHOT_CHANGED` or `COMMIT_UNAVAILABLE`, respectively. The available head observation remained visible. |
| Unavailable artifact and unsupported invocation | Missing artifact path or commit and unsupported named commands returned explicit inconclusive receipts. |
| Cleanup and output | Both scratch directories were removed whenever created. A focused test verified that cleanup reports failure and preserves a replacement directory. Existing outputs and Git and AgentMesh state paths were protected. |

The Windows replay passed all 16 receipt scenarios. The first replay expected an early exit to be categorized as missing reporter evidence. Node reported it as a structured execution failure, and the updated assertion checked that outcome and the inconclusive verdict.

- Node 24.24.0 and pnpm 11.25.0 through Corepack were verified with `pnpm exec node --version`. Frozen install, lint, typecheck, build, smoke (5/5), CLI regressions (3/3), and Git diff checks passed.
- Focused Vitest across the AM-28 contracts, disposable Git runner, ordinary capture, Git adapter, and dependency receipt tests passed 28/28 in five files. The representative receipt was replaced with the verified replay export and its contract tests passed again (2/2). The full suite passed 204/204 in 27 files.
- `pnpm demo:replay` returned the four expected verifier outcomes. `pnpm demo:reconcile` recorded two receiving runs and zero stale-guard invocations.
- `node scripts/replay-dependency-receipt.mjs` preserved four direct dependency changes across two manifests and the partial receipt with three verified rows, one unverifiable rationale and exit 3. Its source-state guard passed.
- Hosted CI, Ubuntu, live providers and the POSIX child-signal fixture were outside the Windows run. Reports and raw logs remain local.

## AM-28 · Same-Test Replay local acceptance

The maintainer approved `6b90fae1f1c3045bc36857a9f8c44bdce5a65207`. It was merged locally as `f53d10c43eb5dfcda130587a30da2124889c98c0` on `codex/am28-local-merge` in a separate integration worktree based on `a0f3c093db6cb79d9e1129119f2422e5cc075dea`. Git confirmed that the merge tree matched the approved candidate. The candidate, AM-27 integration and original default checkouts were preserved.

On the merged build, `node scripts/replay-same-test.mjs` passed all 16 Windows receipt scenarios. The fresh fixture used base `6fc5355ce6acc4069bd00fc7ab18762314aa38be`, head `139d0ba0fa1ba244bfe0e26427d253976566153c`, and the pinned test artifact from `8626bb0c7fc5944097fe2c85c7f3d271a0b135dc`. The selected assertion failed on base and passed on head with matching artifact digests before and after both runs. Pass-to-pass and fail-to-fail retained both observations. Unrelated and setup failures, unavailable inputs, timeout and scratch mutation stayed inconclusive. The replay verified scratch cleanup and preserved source HEAD, refs, status, index bytes, files and stored evidence.

Final checks ran on Windows using Node 24.24.0 and pnpm 11.25.0 through Corepack. The frozen install reused all 264 dependencies from the local store.

- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and Git diff checks passed.
- `pnpm exec vitest run packages/contracts/test/same-test-replay.test.ts packages/cli/test/disposable-git.test.ts packages/cli/test/capture.test.ts packages/cli/test/git.test.ts packages/cli/test/dependency-receipt.test.ts` passed 28/28 across five files. `pnpm test` passed 204/204 across 27 files.
- `pnpm smoke` passed five checks. `pnpm test:regression` passed three scenarios. `pnpm demo:replay` reproduced four expected verifier outcomes. `pnpm demo:reconcile` recorded two receiving invocations and zero stale-guard invocations.
- `node scripts/replay-dependency-receipt.mjs` reproduced four changes across two manifests, the lockfile-only result and the partial receipt with exit 3, three verified rows and one unverifiable rationale. Its source-state guard passed.

AM-28 local acceptance is complete. Ubuntu, hosted CI, live-provider checks and the POSIX-only child-signal fixture were outside this Windows run.

## AM-29 · Keep One, Undo One local candidate · Dec 22, 2026 (IST)

Based on the approved AM-28 integration tip `b9c7a0de9d88026218d702edc4222c1a3b2bcc24` on `codex/am29-keep-one-undo-one`. The candidate awaits Codex review (Git semantics and shared CLI wiring) and maintainer merge approval.

[Keep One, Undo One](KEEP_ONE_UNDO_ONE.md) implements `agentmesh undo-preview --task <id> --record <id> --commit <full-sha> --target <full-sha> [--out <json-path>] [--patch-out <patch-path>]` (`kind: "undo-preview"`, `schemaVersion: 1`). It reuses `readContributionSession`, `readContributionRecord`, `resolveReceiptOutput`, `writeReceiptFile`, and `@agentmesh/cli/disposable-git` without modifying `disposable-git.ts`, `git.ts`, `contribution.ts`, or `packages/contracts/`. The only shared edit is the two-line registration in `packages/cli/src/index.ts`. Clean reversals validate the binary-safe staged patch in an independent second disposable checkout (`git write-tree` equality). Conflicts read literal NUL-terminated unmerged index entries (`git ls-files -u -z`) and withhold `--patch-out`. Raw diagnostics and temporary paths stay out of portable JSON exports.

### Compiled Windows replay

`node scripts/replay-undo-preview.mjs` ran on Node `24.24.0` and pnpm `11.25.0` in a disposable Windows directory with spaces (`source with spaces`, tracked path `docs/feature notes.md`). Task `AM29-keep-one-undo-one` recorded two adjacent single-parent fixture commits (`fixture-agent-a` `88460939-b966-4d3b-9b9a-1a71d64e6cb0`, `fixture-agent-b` `2126627c-c0b9-4b39-bb5f-31c654d6cf1e`) and merge record `296bab6a-e764-4afc-94cf-c0c05f9813a1` through the compiled AM-25 CLI.

Fixture commits: `base = ff16c36d1f81cb4afdf306cea9b39b41c2ac9179`, `commitA = a8014a6427c4d3ed0bb51a51c24b2e6b6f657e15`, `commitB = fb9f7cfdefe77dc578ab45c4a130425403fc855c`, `commitConflict = f81d4ce3f546518c9cabf786497e00544862a5fb`, `commitAlreadyReverted = 6e5ae2f2390d742d61df3bd53863950c663f93d8`, `commitDiverged = 6c2a05d3abdd9e135b666ccb9d1e09f71269f717`, and `commitMerge = 98195f914de926b3ad20f1cd26aef7bdcf5a578b`.

| Scenario | Observed result |
|---|---|
| Clean reversal (`commitA` at `commitB`) | Exit `0`, `REVERSAL_CLEAN`, patch validated (`sha256: f8397fbb…`, `614` bytes), both scratch roots `removed`. Applying the patch only in a separate validation checkout restored `maxSeats: 10` and `docs/feature notes.md` while keeping `retries: 5` and `src/adjacent.mjs`. |
| Conflicting reversal (`commitA` at `commitConflict`) | Exit `0`, `REVERSAL_CONFLICT`, `conflictPaths: ["docs/feature notes.md", "src/config.mjs"]`, `patch: null`, patch file withheld. |
| Empty reversal (`commitA` at `commitAlreadyReverted`) | Exit `0`, `REVERSAL_EMPTY`. |
| Refusals (merge, missing target, unrelated target, record mismatch) | Exit `2` with `MERGE_COMMIT`, `TARGET_UNAVAILABLE`, `TARGET_NOT_DESCENDANT`, and `RECORD_COMMIT_MISMATCH`. |
| Shallow clone (`commitB` missing parent) | Exit `3` with `HISTORY_INCOMPLETE`. |
| Protected/existing output & source state | Overwriting existing `--out` exited `2` leaving original bytes intact. Receiving `HEAD`, refs, index bytes, status, and evidence stayed identical. |

The validated `clean-preview.json` export is committed as [undo-preview-report.valid.json](../fixtures/undo-preview-report.valid.json). Automated Vitest coverage also verified `ROOT_COMMIT`, `SCRATCH_SETUP_FAILED`, `SCRATCH_TIMEOUT`, generic Git `REVERSAL_FAILED` (exit 128 without leaking stderr), `cleanup: "failed"` (exit `3`), unknown task/record, protected `.git/`/`.agentmesh/` paths, and `--out`/`--patch-out` collisions.

### Candidate checks

- Node `24.24.0` and pnpm `11.25.0` through Corepack (verified via `corepack pnpm exec node --version`).
- `corepack pnpm install --frozen-lockfile` (reused 264 packages), `corepack pnpm lint` (0 errors, 0 warnings), `corepack pnpm typecheck`, `corepack pnpm -r run build` (used directly because `pnpm` is unshimmed on `PATH`), and `git diff --check` passed.
- Focused `vitest run packages/cli/test/undo-preview.test.ts packages/cli/test/disposable-git.test.ts` passed 9/9 across 2 files. Full `corepack pnpm test` passed 209/209 across 28 files.
- `corepack pnpm smoke` passed 5/5 checks. `corepack pnpm test:regression` passed 3/3 scenarios.
- `corepack pnpm demo:replay` reproduced all four expected verifier outcomes. `corepack pnpm demo:reconcile` recorded 2 receiving invocations and 0 stale-guard invocations.
- `node scripts/replay-same-test.mjs` passed all 16 AM-28 receipt scenarios (`expected-fail-to-pass`, `pass-to-pass`, `fail-to-fail`, and inconclusive cases) with clean scratch cleanup.
- Initial test failures were resolved (`utcTimestampSchema` is not re-exported from `@agentmesh/contracts`, so `z.iso.datetime()` was used; `maxSeats` and `retries` in the fixture were separated into non-overlapping hunks), along with ESLint rules for unused initializers and explicit Node imports in the replay script.
- Hosted CI, Ubuntu, and live-provider checks were skipped (local Windows candidate run). Reports and raw logs remain local.

## AM-29 · Keep One, Undo One local acceptance

The maintainer approved `55039bc6be454ed87a1d28b51804bba914d31b8a`. It was merged locally as `319d6974effb8b69775a3dc908a00bb480408c30` on `codex/am29-local-merge`, with `b9c7a0de9d88026218d702edc4222c1a3b2bcc24` (the AM-28 integration tip) as the first parent and the approved candidate as the second. Git verified that the merge tree matches the candidate exactly.

`node scripts/replay-undo-preview.mjs` passed against the merged build in a fresh Windows fixture with spaces in its paths. Task `AM29-keep-one-undo-one` reproduced clean, conflicting and empty reversals, explicit refusals, shallow-history handling and output protection.

| Latin-1 regression | Observed result | Patch SHA-256 |
|---|---|---|
| ISO-8859-1 commit message | Commit `933e902693a939cc2aa382d72cb24d6d69678c89` contained an `encoding ISO-8859-1` header and literal `0xE9` in its message. The preview found parent `ff16c36d1f81cb4afdf306cea9b39b41c2ac9179`, exited 0 with `REVERSAL_CLEAN` and exported 247 bytes for `src/latin1-msg.mjs`. | `7106428012b6444a14c68a7499ab13d60eb025f67410b354efdd14b51524e642` |
| Ordinary Latin-1 text diff | Commit `9b7e4281c5004fd797b2a66ab2e30bb4f7cf7f3a` had parent `17c862945e4d0440a78209b7f0b0f5daea386569`. The preview exited 0 with `REVERSAL_CLEAN` and exported a 257-byte text patch for `docs/cafe notes.md` with literal `0xE9`. Applying it in a separate checkout restored the exact original bytes and kept the adjacent edit. | `62a9ddbe77cf8bbea6bc79f2eb33dcd4593ddb8dd7589e5cc9c8afbe7b92b030` |

Both previews removed their preview and validation checkouts. The reported lengths and SHA-256 digests matched the exported patch files. Independent fixtures reproduced both cases through the merged CLI. The exported patches matched native `git revert --no-commit` staged diffs byte-for-byte, and applying each patch in a separate checkout produced the same index tree and preserved the adjacent edit. Source HEAD, refs, index bytes, status and AgentMesh state were preserved. Replay JSON and patch files remain local to the disposable fixtures.

Final checks ran on Windows with Git `2.50.0.windows.1`, Node `24.24.0` and pnpm `11.25.0` through Corepack.

- `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build` and Git diff checks passed.
- `pnpm exec vitest run packages/cli/test/undo-preview.test.ts packages/cli/test/disposable-git.test.ts` passed 11/11 across 2 files. `pnpm test` passed 211/211 across 28 files.
- `pnpm smoke` passed 5/5 checks and `pnpm test:regression` passed 3/3 scenarios.
- `pnpm demo:replay` reproduced the four expected verifier outcomes. `pnpm demo:reconcile` recorded two receiving check invocations and zero stale-guard invocations.
- `node scripts/replay-same-test.mjs` passed all 16 Windows AM-28 receipt scenarios.

AM-29 local acceptance is complete. Ubuntu, hosted CI, live providers and the POSIX-only child-signal fixture were outside this Windows run.

## AM-30 · Merge Rehearsal local candidate

The candidate starts at the accepted AM-29 integration tip `2e40f763254998654f8f777ee0def75c1681b9fe` on `codex/am30-merge-rehearsal` in the separate `agentmesh-am30` worktree. See the [operator guide](MERGE_REHEARSAL.md) and [validated v1 receipt](../packages/contracts/fixtures/merge-rehearsal/v1/receipt.valid.json).

The compiled Windows replay uses the original seats fixture. Its history begins at `f9776ec2dfe3069afa89d3a5d7b42624f9330e17`. The left pin is fixture A, `bcddfa9b126fd934bc691ced529101ff35db31a6`. Fixture C (`933b35c85cfde49ae4821407d1ca45d45bcbe1fc`) supplies the expected A+B tree and remains distinct from the trial commit created by this run. Fixture D remains `410a35cbdd809269c5ac81d667865ccffd40f787`.

| Right input | Observed Git result | Actual named checks, left / right / combined |
| --- | --- | --- |
| B `56cf17e187e5d9efc75df981454ec1dfbdb11cf3` | Clean, synthetic `0f8ffb20662a37820d4f5e6f30911184bcbe0578`, tree `989883e6e12d154653ea3676f771412543836181` | Pass / pass / exit 1. The observed seat-policy assertion reported that default 8 exceeds maximum 6. |
| Competing maximum `352f6e4b71889f290cf34a20a9a79af77a191583` | Conflict at `src/max-seats.mjs` | Pass / pass / unattempted. Exactly two check invocations. |
| Compatible default `5edbd4ddac1c02935dc8488664eb0887effd8185` | Clean, synthetic `0d8ce283fc7394fa532b09f50a9996c9c8494ce4`, tree `e0fe877b40de099074ac043a1309d1e6f1b6e919` | Pass / pass / pass. Exactly three check invocations. |

The replay compared both synthetic commits' ordered parents and trees with Git observations from the actual checkouts. It verified one invocation per tested commit in distinct scratch directories and confirmed scratch removal after each command. The dirty linked source preserved its HEAD, refs, porcelain status, object count, actual index bytes, relevant file bytes and local `.agentmesh/` contents. Stdout and exclusive file export both worked. Existing, Git metadata, local state, tracked and worktree-dirtying output paths were refused, with zero additional check invocations.

The replay reported already-integrated, missing, unrelated and shallow inputs separately. Available shallow-side checks ran even though the trial was withheld. Invalid names and invalid configuration were refused. A timed-out check remained distinct from a successful Git merge. Focused tests also exercised checkout mutation, spawned-process failure, scratch setup and cleanup failures, and Git timeout or interruption with partial unmerged state.

The first replay required an explicit TAP reporter for the fixture's audit. The shallow case then exposed the scratch fetch's default refusal to update shallow metadata. The runner now accepts that metadata in scratch so independent observations survive. The final replay also verifies named-option and malformed-config diagnostics. An initial lint run required explicit Node imports for `process` and `URL`; the final lint pass includes those imports.

### Windows verification

Git `2.50.0.windows.1`, Node `24.24.0`, and pnpm `11.25.0` via Corepack. `corepack pnpm exec node --version` confirmed the Node runtime used by pnpm.

- `corepack pnpm install --frozen-lockfile` passed and reused all 264 dependencies from the local store. `corepack pnpm lint`, `corepack pnpm typecheck`, and `corepack pnpm build` passed.
- `corepack pnpm smoke` passed 5/5 checks. `corepack pnpm test:regression` passed 3/3 scenarios.
- `corepack pnpm demo:replay` reproduced the four expected verifier outcomes. `corepack pnpm demo:reconcile` reported two receiving invocations and zero stale-guard invocations.
- `node scripts/replay-merge-rehearsal.mjs` passed the cases above on the compiled CLI. `node scripts/replay-undo-preview.mjs` passed, including the Latin-1 message and byte-preserving patch cases. `node scripts/replay-same-test.mjs` passed all 16 Windows scenarios. `node scripts/replay-dependency-receipt.mjs` passed with four changes across two manifests, a partial result with three preserved rows and one unverified rationale, and the source-preservation guard.
- `corepack pnpm exec vitest run --maxWorkers=2 packages/contracts/test/merge-rehearsal.test.ts packages/cli/test/merge-rehearsal.test.ts packages/cli/test/disposable-git.test.ts packages/cli/test/capture.test.ts packages/cli/test/git.test.ts packages/core/test/reconcile.test.ts packages/contracts/test/reconciliation.test.ts fixtures/reconciliation-demo.test.ts packages/cli/test/undo-preview.test.ts packages/contracts/test/same-test-replay.test.ts` passed 56/56 across 10 files.
- `corepack pnpm test --maxWorkers=2` passed 219/219 across 30 files. The first focused run (55/56) and full run (218/219) ran alongside each other and the compiled replays. The same existing capture test hit its 20-second Windows timeout in both. Sequential reruns with two Vitest workers passed without changing the test or its timeout.
- `git diff --check` and `git diff --cached --check` passed.

Ubuntu, hosted CI, live providers and the actual POSIX child-signal fixture were outside this Windows run.

## AM-30 · Merge Rehearsal local acceptance

The maintainer approved local integration and the start of AM-31 verification. Candidate `fd0aa43b55996bfd081ea626b1d9d07be23072b3` was merged as `319ff3b009c1743378d14504301c688f7370fc33` on `codex/am30-local-merge` from the accepted AM-29 tip `2e40f763254998654f8f777ee0def75c1681b9fe`. Both parents and tree `9e01ae26d760357c295c24739518b6bc926abb07` matched the preflight. The AM-29 integration and AM-30 candidate worktrees remain at their reviewed tips.

The fresh Windows review clone used Git 2.50.0.windows.1, Node 24.24.0 and pnpm 11.25.0. The frozen install and build passed. The compiled AM-30 replay observed pass/pass/fail with synthetic commit `bc6f3929fe6136d869e70ed401dbade976605bcd`, a conflict at `src/max-seats.mjs` with zero combined invocations, and pass/pass/pass with synthetic commit `872c98b1ef6ff5bf70c1f776106621e2ee2bf015`. Both merges had the expected ordered parents and trees. The replay also verified missing, unrelated and shallow histories, timeout, protected output, source preservation and scratch cleanup. An additional SHA-256 fast-forwardable fixture produced a checked two-parent commit.

The compiled AM-25 contribution and AM-26 review delta routes passed, as did the AM-27, AM-28 and AM-29 replays. The focused command below passed 19/19 across four files. The full candidate verification above passed 219/219.

```powershell
corepack pnpm exec vitest run --maxWorkers=2 packages/contracts/test/merge-rehearsal.test.ts packages/cli/test/merge-rehearsal.test.ts packages/cli/test/disposable-git.test.ts packages/cli/test/undo-preview.test.ts
```

## AM-31 · Windows verification started

The [fresh-clone verification record](AM31_VERIFICATION.md) covers the Windows root gates and all six compiled feature routes from the accepted AM-30 tip. Linux, hosted CI, viewer usability and signed-out release checks remain open.
