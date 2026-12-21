# AM-26 Review Delta operator guide

Review Delta records a scoped human approval marker (`kind: "review-marker"`, `schemaVersion: 1`) tied to an existing AM-25 task session, a full commit SHA, and a nonempty list of tracked regular files. It compares that marker read-only against the selected receiving checkout and reports check freshness separately through the existing verifier.

## Commands

Run from an initialized repository with `.agentmesh/` ignored and untracked, after building the workspace (`pnpm build`). Below, `agentmesh` represents `node "<path-to-agentmesh>/packages/cli/dist/index.js"`.

```text
agentmesh review-delta mark --task <id> --at <sha> --reviewer <label> --paths <path...> [--checkpoint <id>]
agentmesh review-delta compare <marker-id> [--out <json-path>]
```

- **`mark`** requires the persisted AM-25 session (`contribution begin`), a clean checkout whose `HEAD` equals `--at`, and tracked regular blobs (`100644` or `100755`) for every literal repo-relative path in `--paths`. Paths are sorted deterministically and saved with their Git blob ID and mode to immutable `.agentmesh/review-markers/<marker-id>.json`. The reviewer label is an operator declaration. An optional `--checkpoint` must exist locally and originate at `--at`.
- **`compare`** reads the marker and verifies its `taskId`/`sessionId` binding against `.agentmesh/contribution-sessions/<taskId>.json`, preserves Git status, `HEAD`, index bytes, and local evidence, and starts zero named checks. It emits `kind: "review-delta-report"` (`schemaVersion: 1`) to stdout or a new `--out` file (`wx`, `0o600`, max 2 MiB).

## Reading the report

| Field | Meaning |
|---|---|
| `ancestry` | `same`, `descendant`, `target-not-descendant` (older or divergent), `source-unavailable`, `history-incomplete` (shallow), or `inspection-failed`. Any ancestry other than `same` or `descendant` leaves every reviewed path `unverified` and signals that a fresh review is required. |
| `paths[]` | Exactly one entry per reviewed path: `unchanged / FILE_UNCHANGED` (clean, same blob and mode at `same` or `descendant`; exact endpoint reverts qualify), `changed / PATH_CHANGED`, `changed / PATH_DIRTY`, `removed / PATH_REMOVED`, or `unverified` (`PATH_UNSUPPORTED`, `TARGET_NOT_DESCENDANT`, `SOURCE_UNAVAILABLE`, `HISTORY_INCOMPLETE`, `INSPECTION_FAILED`). |
| `newPathsOutsideScope` | Committed endpoint additions outside marker scope (`--diff-filter=A --no-renames`). A rename leaves the reviewed path `removed` and lists the destination here. `[]` means none were observed; `null` means the listing was unavailable. |
| `checkpointVerification` | Omitted when `marker.checkpointId` is absent. When linked, `status: "evaluated"` preserves the existing verifier's `test-passed` results (`TEST_PASS_MATCHED`, `TEST_COMMIT_CHANGED`, etc.) confirmed against the same receiving snapshot; `status: "unavailable"` surfaces `CHECKPOINT_MISSING`, `CHECKPOINT_INVALID`, `CHECKPOINT_COMMIT_MISMATCH`, or `INSPECTION_FAILED` while keeping the path delta. |

Exit codes follow the existing CLI policy: `0` for a completed report (including stale checks, changed/removed/new paths, divergence, missing source, or shallow history), `2` for validation/usage/guard errors, and `3` for `ancestry: "inspection-failed"` or I/O errors (including an existing `--out` path).

## Quick replay (PowerShell)

Use a disposable checkout (including spaces in the checkout path and reviewed filename) after running `pnpm build`:

```powershell
$cli = 'C:\path\to\agentmesh\packages\cli\dist\index.js'
node $cli init
# Configure .agentmesh/checks.json with the trusted "unit" check before running it.
node $cli contribution begin --task AM26-demo --title 'Review delta demo' --goal 'Track review scope across commits'
node $cli contribution run-check --task AM26-demo --tool fixture-runner --role check-run --name unit
# Capture a v1 checkpoint at commit A linking the returned receipt ID.
$checkpointA = node $cli checkpoint --input '.agentmesh\checkpoint-a.json'
$commitA = git rev-parse HEAD
$markerId = node $cli review-delta mark --task AM26-demo --at $commitA --reviewer 'Human reviewer' --paths 'docs/limit notes.md' 'src/limit.mjs' --checkpoint $checkpointA
node $cli review-delta compare $markerId --out '.agentmesh\compare-a.json'
# Move to commit B (edit src/limit.mjs, leave docs/limit notes.md unchanged, add a new file outside scope).
node $cli review-delta compare $markerId --out '.agentmesh\compare-b.json'
```

Use [report.valid.json](../packages/contracts/fixtures/review-delta/v1/report.valid.json) for the golden JSON shape (illustrative IDs and commit hashes).
