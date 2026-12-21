# AM-25 contribution receipt contract

The contribution export uses `kind: "contribution-receipt"` and its own `schemaVersion: 1`. Consumers import `contributionReceiptSchema` and `ContributionReceipt` from `@agentmesh/contracts`. Check UTF-8 byte length against `MAX_CONTRIBUTION_RECEIPT_BYTES` before export or import. The [golden receipt](../packages/contracts/fixtures/contribution/v1/receipt.valid.json) uses illustrative IDs, commits and outcomes.

## Evidence and display

| Data | Source and display |
|---|---|
| `taskId`, `sessionId`, `task`, `records`, `checkpointIds`, `exportedAt` | The operator selects the task ID. Begin creates and persists a random UUIDv4 for the local session. Repeated operations resolve that same stored session and append new record IDs. Each selected checkpoint ID must resolve in the selected worktree's local store. The schema validates ID syntax and uniqueness for external links. |
| `records[].tool`, `role`, `declaredBy` | These values describe the operator's declaration. Use the declared tool label in displays with its source. Git author metadata cannot identify the tool. |
| Implement record `baseHead`, `head`, `repoPaths`, `gitObservation` | The endpoints and scope are supplied. The adapter reads the exact Git objects, checks the parent chain and observes the union of paths changed by each commit. Paths temporarily changed and reverted still count. Renames carry both paths. The observation retains facts available even when attribution is Unknown. |
| Implement record `singleWriterDeclared`, `attribution` | `--single-writer` attests that the declared tool made the scoped edits. The schema permits `declared` only with that attestation and a Git-confirmed range. Show **Unknown** with the reason for a missing attestation, dirty or different checkout, merge or incomplete range, mixed Git author metadata, no edits, or a scope mismatch. A single author value shows consistency of metadata. |
| Review record `atHead`, `reviewAction` | Observe the selected checkout and require its HEAD to equal the supplied full commit ID before writing the record. This pins the operator's declared review action to a Git checkout. The action carries no observed code changes or path-level approval. |
| Check record `receiptId`, envelope `checkReceipts` | Join the check record to the included receipt summary by ID. The summary comes from the local named runner and carries both observed snapshots, configuration fingerprint and process outcome. A failed, interrupted or timed-out execution can still be part of the session's history. A spawn error is an attempted invocation. |
| Current checkout applicability | Use existing `verify` or `reconcile` results. A session-bound result records its invocation, including its historical outcome. Current HEAD, cleanliness, config and snapshot continuity are adjudicated by the verifier. |

The export contains no log reference, command definition or executable arguments. Keep notes, labels and paths scoped to what may be shared. A review action, a passing outcome and an attribution field in imported JSON are display data. Validation checks the structure and consistency of those claims. Local named-runner provenance comes from resolving immutable local state.

## Session-bound checks

1. In Muse's handler, load and validate the persisted session by `--task` before starting a check. Pass only its `{ taskId, sessionId }` to `captureContributionCheck(repo, store, session, name, guard?)`. Resolve the session from the selected worktree rather than accepting a UUID at the command line.
2. The shared helper uses the ordinary named runner and AM-20's paired guard. After it stores the runner's v1 evidence, it publishes a separate immutable binding for that returned ID under `.agentmesh/contribution-check-bindings/`. The handler appends a check record using the returned `receiptId`. If the guard refuses or a binding cannot be persisted, the handler has no attributable result to append. A crash can leave ordinary evidence without a binding or a binding without a feature record.
3. When exporting, call `readContributionCheckReceipt(store, session, receiptId)` for each stored check record. It loads the binding by ID, requires both task and session to match, and resolves a local test-run receipt with that same ID. Surface a broken link explicitly and keep other records available. Export only valid record-to-summary joins. The existing named-check command keeps its v1 format and never creates a session binding.
4. Use the persisted binding as the source of session membership. The same repository and the same clean checkout can have simultaneous sessions that run the same check.

## Shared CLI surface

Run the following commands through the compiled CLI after building the workspace. Start in an initialized checkout with an ignored `.agentmesh/` directory and a trusted named check definition.

```text
agentmesh contribution begin --task <id> --title <title> --goal <goal>
agentmesh contribution record-edit --task <id> --tool <label> --role implement --base <sha> --head <sha> [--paths <path...>] [--single-writer]
agentmesh contribution record-review --task <id> --tool <label> --role review --at <sha> --action <inspected|approved|requested-changes>
agentmesh contribution run-check --task <id> --tool <label> --role check-run --name <name> [--expect-head <sha> --expect-config <fingerprint>]
agentmesh contribution export --task <id> --out <json-path> --md-out <markdown-path> [--checkpoint <id...>]
agentmesh check --name <name> [--expect-head <sha> --expect-config <fingerprint>]
```

Muse supplies the `ContributionHandlers` object in `packages/cli/src/contribution.ts`, typed against `packages/cli/src/contribution-commands.ts`. Each handler receives `({ repo, store }, options)`. Begin returns the session ID, record-edit and record-review return their new record IDs, run-check returns the bound public check summary after appending the record, and export writes two new files. Options use Commander's camelCase flags (`singleWriter`, `expectHead`, `expectConfig`, `mdOut`). Variadic flags produce arrays (`paths`, `checkpoint`). Use `GitRepository.inspectContributionRange(base, head, paths)` for edits and `repo.snapshot()` for review pinning. Validate input and persisted feature records before appending or exporting. When the real handler object exists, import it and call `registerContributionCommands(program, openWorkspace, handlers)` in `packages/cli/src/index.ts` before `parseAsync`. Registration owns parsing, printing returned IDs and the check summary, and propagating the check outcome's exit code.
