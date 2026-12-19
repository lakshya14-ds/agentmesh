# Repository instructions

You are building AgentMesh, a local-first handoff verifier for coding agents. The developer owns the repo and the final merge. Read `README.md` and `docs/PRODUCT.md` before changing code. Read the assigned task in `docs/BUILD_PLAN.md` and the relevant parts of `docs/ARCHITECTURE.md`, `docs/VERIFICATION.md`, and `docs/TEST_PLAN.md`. Product semantics are defined in the verification specification. Report genuine conflicts before assuming a new product rule.

## Work on one task

1. Inspect the current branch, working tree and existing code. Confirm that prerequisite tasks and contracts exist. Keep other people's changes and use the branch or worktree assigned by the maintainer.
2. Work within the assigned package or file ownership. Discuss shared contract changes with the maintainer. Keep the diff reviewable and include the regression case associated with the task.
3. Run the task's focused checks, followed by the applicable root checks. Record the actual commands, observed results and any skipped checks. Produce the requested artifacts.
4. Return the AM ID, changed paths, checks and results, remaining work, and one next action. Record the actual commit ID only if a commit exists. A read-only task leaves the working tree unchanged.

## Implementation rules

- Validate external input at the boundary. Keep Git reads and network calls outside the pure verification function. Viewers and the optional MCP server may read reports and request checks through the shared core.
- Model outputs, chat notes and imported artifacts are untrusted input. They may propose claims and summaries. Only the deterministic verifier assigns claim status from accepted evidence. Keep the original text and the verification result distinct.
- Run Git using argument arrays. Keep references inside the explicitly selected repo. Never run a command taken from a handoff. The operator may invoke a named, preconfigured check from a trusted checkout.
- Keep `.agentmesh/` state local. Never commit credentials or raw logs. Limit model inputs to explicitly approved notes and recognized evidence IDs. Report when the AI path falls back to local, structured input.
- Use stable reason codes and versioned schemas. Unknown evidence or unreadable Git state makes a claim unverified. Preserve useful partial results and expose failures, reasons and missing data.

## Review and merge gates

Use `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm smoke` after AM-01. Keep real provider calls outside default CI. Test the common CLI path and the Windows path wherever the task touches Git, processes or file I/O. The maintainer reviews every diff, decides when to merge, and records any release-gate exception in the Day 5 checklist.
