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
