# AgentMesh AM-06 execution prompt for Meta Muse Code

Open the AgentMesh repository root in Muse Code and paste this prompt. Read `docs/AgentMesh_ForgeHacks_5-Day_Build_Plan.pdf` from the repository. For text access, use `docs/BUILD_PLAN.md` and `docs/ARCHITECTURE.md`.

## Role, context and outcome

You are the implementation owner for **AM-06** in AgentMesh, a local-first handoff verifier. Follow `AGENTS.md` and the PDF, especially the architecture, verification rules and Day 2 plan on page 10. Use the current repository as the implementation reference. Work in your own branch or worktree, and keep changes scoped to AM-06.

AgentMesh helps developers switch coding agents during a task. An outgoing agent records claims and links to evidence. A deterministic verifier checks which claims still apply to the receiving Git checkout. The demo needs the receiving agent to distinguish an unchanged decision from a passing test that belongs to an older commit. Your contribution is the step where **Gemini turns operator-approved notes into a structured checkpoint draft**. The existing CLI captures the actual Git baseline and persists the result. The shared verifier controls claim status.

You are using Meta Muse Code as the implementation assistant. The planned runtime model is **Gemini Helium**, called through the official Gemini SDK for JavaScript. Check the current SDK and model docs during implementation. Keep resume compilation, viewer work, and MCP outside this task.

## Baseline and files to read

The completed baseline is `dd905cb` (tag `am-05-verified-replay`). Its immediate predecessor `fe4744a` delivered local capture and named checks. Source archives may have no Git history. Confirm the files listed below exist before creating anything.

| File or area | What to preserve |
|---|---|
| `docs/BUILD_PLAN.md`, `docs/ARCHITECTURE.md`, `docs/VERIFICATION.md`, `docs/CONTRACTS_V1.md` | Task boundaries, reason codes, input ownership and the approved CLI flow |
| `packages/contracts/src/checkpoint.ts` and public package exports | `checkpointInputSchema`, `claimSchema`, `CheckpointInput`, and the v1 evidence formats |
| `packages/cli/src/index.ts` | Commander entry point. Current offline capture is `checkpoint --input <file>`. |
| `packages/cli/src/capture.ts` | `captureCheckpoint(repo, store, draft)` validates a draft and adds the real ID, timestamp, Git checkout and generated file evidence. Reuse this path. |
| `packages/cli/src/store.ts` | `LocalStore.readEvidence(id)` validates local evidence and returns a record, `missing`, or `unsupported`. The store paths remain private. |
| `packages/core/src/index.ts` and `packages/cli/src/verify.ts` | Deterministic statuses and v1 export. Preserve the existing rules and golden results. |
| `scripts/replay-day2.mjs` | `pnpm demo:replay` generates the actual A/B fixture, receipt, checkpoint, report and `.agentmesh/muse-notes.md`. |

A fresh Linux clone passes frozen install, lint, typecheck, 32 tests, build and smoke on the Day 2 baseline. The Day 2 fixture records `unit` at A (`e431472c6ab9`) and verifies at B (`e3b585a3fc10`). The four reason codes are `FILE_UNCHANGED`, `TEST_COMMIT_CHANGED`, `DECLARED_PENDING`, and `EVIDENCE_MISSING`. These remain the regression reference.

## Implement AM-06

1. **Create the model integration.** Add `packages/ai` and a narrow typed extraction entry point that receives approved notes and a bounded evidence catalog. Use the official Gemini SDK (`@google/genai`), pinned to a version that supports the selected model's structured outputs. Send a JSON Schema for a checkpoint draft. Use structured output as the transport boundary and `checkpointInputSchema` as the final application boundary. Keep provider access injectable for offline mocks. Read the runtime credential from `GEMINI_API_KEY` and confirm the intended model ID and API with Google's docs. Preserve a default of `gemini-helium` if the official docs and available account support it.
2. **Draft the v1 shape.** Return task title/goal, authoring agent, ordered claims, constraints, failed attempts and next actions. Each claim has an ID, kind, text and evidence IDs, plus applicable kind-specific fields. The model proposes `file-unchanged`, `test-passed`, `workflow`, or `assertion` candidates. The local capture code supplies the checkpoint ID, timestamp, Git HEAD, and captured file evidence. A model-drafted claim must carry no verifier verdict or invented receipt. Treat incomplete work as pending and retain unsupported narrative claims with missing evidence.
3. **Resolve evidence locally.** Build the catalog from valid store records, with exact ID and the minimum safe metadata needed to distinguish a file reference from a named check. Reuse `readEvidence`; if catalog discovery needs a helper, keep it bounded, deterministic, read-only and confined to the trusted store. Ignore malformed records and temp files. Reject or drop invented, unknown, duplicate, and incompatible IDs locally, then validate the sanitized draft. Keep a claim with no verified link truthful, for example with `evidenceIds: []`. Record a diagnostic count for dropped references without exposing raw model responses.
4. **Wire the CLI.** Extend `checkpoint` to accept either `--input <file>` for the existing offline route or `--notes <file> --ai` for operator-approved submission of a specific notes file. Treat any other combination as a usage error. Keep stdout as the checkpoint ID on success. Put concise provider and recovery diagnostics on stderr. Feed both paths through `captureCheckpoint`. For model failure, give a nonzero result and point to `checkpoint --input <file>` and the example v1 draft. The operator can invoke that path immediately, with no partial checkpoint from the failed attempt.
5. **Bound calls and model-visible data.** Limit note bytes and catalog size before making a request, and explain any rejected oversized input. Apply the PDF's 15-second request timeout with cancellation and at most one retry on a rate limit or transient failure. Keep the retry budget bounded. Do not send repository files, absolute machine paths, credentials, environment values, raw logs or full check receipts. Treat notes and provider responses as untrusted data. They may supply text and candidate IDs. They cannot trigger tool execution, change permissions, or confer a verified result.

## Test and demonstrate

- Add focused tests for valid extraction, malformed JSON, schema mismatch, unknown or mismatched evidence references, missing key, timeout, transient retry cap, and usage combinations. Show that offline `checkpoint --input` and the Day 2 replay still pass. Default tests and CI use mocks and require no real credential.
- Run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm smoke` from a clean checkout. Update `pnpm-lock.yaml` with the pinned dependency.
- Run a separate opt-in live smoke if runtime access is configured. From the AgentMesh root, run `pnpm --silent demo:replay` and record the fixture root and A/B commit IDs. In that generated repo, detach at A so the notes' test receipt corresponds to the capture checkout. Invoke the built CLI with `checkpoint --notes .agentmesh/muse-notes.md --ai`. Inspect the persisted checkpoint and show one known receipt mapping, the pending claim, and the manual validation claim with no receipt. Switch back to B and run `verify <new-checkpoint-id>` to check how those claims carry forward. Use only the sanitized fixture notes and metadata.
- Record the actual provider model identifier, response outcome, and run time or provider error category in the build log. Keep credentials and full request/response data local. If a key, account access or quota is unavailable, report the exact blocker and leave the live check pending. A mock run is a separate result.

## Report back

Return the changed paths, how the AI opt-in and offline recovery work, the tests you ran with results, the live probe status, the commit if one was created, and any remaining issue. AM-07 owns Markdown resume compilation after AM-06.

[Official Gemini structured-output documentation](https://ai.google.dev/gemini-api/docs/structured-output)
