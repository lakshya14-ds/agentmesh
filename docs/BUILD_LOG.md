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
