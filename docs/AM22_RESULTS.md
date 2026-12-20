# AM-22 reconciliation evaluation

Build the workspace with the pinned Node and pnpm versions, then run `pnpm demo:reconcile`. The replay prints paths to five viewer reports and the comparison JSON. Run `pnpm --filter viewer preview` and choose **Import JSON**. Start with `beforeIntegration` to see why the right source cannot carry forward. Open `integratedAfterCheck` to see the failed check at C, then `correctedAfterCheck` for the passing run at D. In `independentCheck`, follow the unit group's member links back to the source evidence and inspect the open syntax group.

## Paired observation on the integrated checkout

One generated seats fixture, two source checkpoints, four claims per source. Both arms inspected clean detached commit `933b35c85cfde49ae4821407d1ca45d45bcbe1fc`, the same source evidence and the same unit definition. The baseline used two compiled `verify` invocations in an isolated clone with the selected records copied into its local store. Reconciliation used the two original linked stores. In both arms the scripted operator approved one run per distinct proposed check. The invocation count comes from the running check. The fixture expects only the two file-continuity rows to be applicable on C.

| On C | Two single-checkpoint reports | Reconciliation report |
|---|---:|---:|
| Source rows examined | 8 | 8 |
| Displayed rerun recommendations or groups | 2 | 1 |
| Distinct checks proposed | 1 | 1 |
| Approved invocations observed | 1 | 1 |
| Real receiving outcome | Failed | Failed |
| Open source rows after failure | 6/8 | 6/8 |
| Incorrectly resolved rows | 0/8 | 0/8 |

Reconciliation presents one group with links to both claims. The baseline needed the operator to recognize the duplicate recommendation. Under the same approval policy both operators ran one check. This single fixture measures report behavior. It provides no timing or user-study estimate. [Raw counts, row IDs, reasons, configuration fingerprint and observed receipt IDs](../bench/AM22-comparison.json)

At corrected D, attempting the C-specific action started zero named-check processes and wrote zero receipts. A fresh D receipt resolved the unit group. The original source test rows stayed stale, pending work stayed pending, and the separate syntax group stayed open.

## Release evidence

The working branch is based on `055788871e016112a845afb579a5ea1e684bba65` (AM-06, December 19, 2026). AM-21 and AM-22 were implemented in its uncommitted working tree. The A/B/C/D hashes are generated fixture history. The clean-clone verification revision and Windows commands are recorded in the [build log](BUILD_LOG.md). Maintainer merge and actual release history remain separate.

The public repository URL returned HTTP 404 on a signed-out request. Maintainer-approved source access and Ubuntu execution remain open release gates. The maintainer deferred video recording and publication until the project is wrapped up.
