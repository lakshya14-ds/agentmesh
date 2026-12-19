# Build log and event disclosure

## Baseline and AM-01 · Dec 19, 2026 (IST)

The selected workspace contained the AgentMesh planning PDF and agent starter kit. It had no application Git repository or application commit to reuse. The starter kit documents were copied into this newly initialized repository.

The `am-01-baseline` tag identifies the first application commit. It includes the imported planning documents, pinned Node/pnpm/TypeScript tooling, workspace and shared package entry, private-state exclusions, local check commands, and Ubuntu/Windows CI workflow.

This work was started on Dec 19 IST, before the published event build opening on Dec 20 at 10:30 p.m. IST. The team should disclose all work in this baseline and subsequent pre-event entries separately from what it builds during the event. Record the exact event-start commit and add links or commits for the work done during ForgeHacks. [Official Rules](https://forgehacks-december-2026.devpost.com/rules) · [Devpost Overview](https://forgehacks-december-2026.devpost.com/)

## AM-02 · Dec 19, 2026 (IST)

Based on AM-01 commit `fde411f` (`am-01-baseline`). The `am-02-contract-v1` tag identifies the completed v1 contract checkpoint for follow-on work. AM-02 added strict Zod schemas, shared CLI defaults, portable fixtures and boundary tests. Fixtures describe example outcomes for a future verifier. See [the contract handoff](CONTRACTS_V1.md) for the inputs Muse Code and Antigravity should use.

AM-02 is pre-event work. Preserve the baseline when preparing the Devpost disclosure and record the new work separately. The next planned task is AM-03, which collects real Git snapshot data and creates a reproducible Git fixture.

Executed on Linux with Node 24.24.0 and pnpm 11.25.0. The frozen install, lint, typecheck, 18 Vitest cases, compiled build and package smoke checks passed. The GitHub Actions matrix is configured for Ubuntu and Windows. Its hosted runs and the two external agent reviews are still pending.
