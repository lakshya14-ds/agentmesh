# AM-17 reconciliation report contract and demo fixture

The reconciliation report compares two source checkpoints against a single receiving checkout. Its source rows carry the existing verifier's results, with a typed check name beside each test pass claim. The schema checks report structure and references. The verifier establishes local evidence provenance in each selected worktree's local store.

## Boundary

Consumers import `reconciliationReportSchema` and `ReconciliationReport` from `@agentmesh/contracts`. The envelope has `kind: "reconciliation-report"` and its own `schemaVersion: 1`. Continue to parse the existing verification report with `verifyReportSchema`. Check serialized UTF-8 byte length against `MAX_RECONCILIATION_REPORT_BYTES` on export and before parsing an imported file.

| Field | Meaning |
|---|---|
| `targetCheckout` and `inspection` | The one observed receiving checkout and whether inspection completed. A complete inspection needs a known HEAD and worktree state. Actionable check groups require a clean target and complete inspection. |
| `sources.left` and `sources.right` | Each source's checkpoint ID, agent, task, captured checkout, ancestry relative to the receiver, and original claim results. Claim IDs are unique within a source. The same claim ID can occur in both sources. Each test pass row has `namedCheck`. |
| `checkGroups` | Each group represents one named check and configuration at the report's target. A member joins by source slot, checkpoint ID, and claim ID. The source must be an ancestor and the row must have an old receipt reference, the same check name and `TEST_COMMIT_CHANGED` as its only reason. The producer verifies the selected old receipt against the live configuration before grouping it. |
| `receivingAttempt` | An optional result for a submitted receipt. Missing or unsupported receipts carry their input ID and reason. Observed receipts carry the check name, configuration fingerprint, checkout metadata, outcome and receipt ID. `TEST_PASS_MATCHED` requires a passing receipt for a report group with the same name and fingerprint, matching clean pre/post snapshots at the receiving HEAD, and a stable branch during the run. |

A group is resolved only when `receivingAttempt` records `TEST_PASS_MATCHED` for that group. In the viewer, pair the attempt with the group using the typed name and fingerprint. Preserve the original source statuses. A receiving pass covers the named check at its observed commit. It leaves separately declared pending work and unsupported assertions open.

The receiving receipt summary omits local log paths and commands. The producer sanitizes free text using the existing export boundary. Public imports are display data. The checker resolves a receipt ID through trusted local state.

[Example report](../packages/contracts/fixtures/reconciliation/v1/report.valid.json) uses the pinned fixture commit IDs, with illustrative receipt IDs, a sample check fingerprint, and fixed timestamps. [Legacy v1 examples](../packages/contracts/fixtures/v1/) cover the earlier contract.

## Reproduce the Git history

Run from the AgentMesh project root with the pinned Node version. Without an argument, the generator creates a fresh temporary directory. A supplied destination must be a new directory.

```text
node fixtures/reconciliation-demo.ts
node fixtures/reconciliation-demo.ts "<new directory>"
```

The output lists the receiving directory and both linked source worktrees. The receiving worktree starts on D. The two source worktrees remain on A and B. Run `node --test src/seat-policy.test.mjs` in the worktree to observe its result. To observe C, switch the disposable receiving worktree to C and run that same check, then return it to `main`.

| Revision | Maximum | Default | Expected observed unit exit |
|---|---:|---:|---:|
| A · source left | 6 | 4 | 0 |
| B · source right | 10 | 8 | 0 |
| C · merge of A and B | 6 | 8 | 1 |
| D · correction | 6 | 6 | 0 |

C fails on the actual assertion that the default fits within the maximum. D changes the default to six. The Git fixture uses fixed commit timestamps for reproducibility. Those timestamps belong to the demo fixture.

[Golden outcomes](../fixtures/reconciliation-golden.json) pin the history and the expected review stages. Before integration at A, the right source yields `TARGET_NOT_DESCENDANT`. On C, both original test rows yield `TEST_COMMIT_CHANGED`, the report shows one check group and the red run leaves it open. On D, one new receipt can resolve that group while the A and B rows stay stale. The decision file, pending regression and unsupported manual validation retain their independent dispositions.

## Reconcile and refresh a check

After `pnpm build`, run `pnpm demo:reconcile` at the AgentMesh root to generate the linked worktrees, execute the checks and export the four review stages. An optional argument selects a new fixture directory. The replay prints the report paths.

From a receiving worktree, use the compiled CLI (shown as `agentmesh` below). Initialize its local store and configure the trusted named check in its ignored `.agentmesh/checks.json`. Both source paths default to the receiving worktree. Use a new output filename in an ignored directory or outside the worktree.

```sh
agentmesh reconcile <left-id> <right-id> --left-worktree "../Agent A" --right-worktree "../Agent B" --out .agentmesh/review.json
agentmesh check --name unit --expect-head <targetCheckout.head> --expect-config <group.checkConfigFingerprint>
agentmesh reconcile <left-id> <right-id> --left-worktree "../Agent A" --right-worktree "../Agent B" --receipt <local-run-id> --out .agentmesh/reviewed.json
```

The operator chooses a group and takes both guard values from the same review. A refused guard emits a diagnostic and creates no check receipt. A check that starts and fails prints its receipt and exits nonzero. Supply that receipt ID to retain the observed failure in the report. After moving to another commit, generate a new review to get the current guard values.
