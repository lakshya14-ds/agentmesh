# AgentMesh post-AM-14 hackathon build plan

Build a receiving-worktree review for two coding-agent handoffs. Show which claims apply, which source changes are absent, and which approved checks can answer both handoffs. Prove the value with a fixture where both branches pass separately, the integrated checkout fails, and one fresh check confirms the corrected checkout.

## Scope and budget

Plan around **48 hours**, including six hours for integration and recovery, within the maintainer's estimate of 48–65 or more focused hours. Spend additional time after the release gates pass. The current baseline already verifies one checkpoint, records operator-run checks, and exports JSON and Markdown. The local AM-14 rehearsal passed. Public playback and source access remain open. [AM-14 audit](AM01_AM14_AUDIT.md)

| Priority | Proposed feature | What it delivers |
|---|---|---|
| Required | **Reconcile two selected Git worktrees** | Read two local checkpoints side by side on the receiving checkout. Show when one branch has yet to reach the receiving history. After integration, group qualifying stale rows that ask for the same current named check. |
| Required | **Run one check with the receiving commit pinned** | The operator names the check through the existing runner. The command checks the expected commit, clean state and check definition before it starts. A failed or stale result leaves the group open. A qualifying new receipt supports the group on its receiving commit. |
| Required | **Show the evidence trail** | The local viewer traces each source checkout, its original verdict and receipt, and the new receiving result. The receiver can use the JSON report directly. The demo shows how a check can turn red after integration even when both source receipts were green. |

Worktree coordination and exact-commit PR receipts are already documented. The demo's narrow claim is that AgentMesh reconciles two explicit handoffs on a receiving checkout and tells the next agent which shared check to repeat and what it actually established. [Agent Collab](https://github.com/egesabanci/agent-collab) · [Merge-Evidence Gate](https://github.com/axigatelabs/merge-evidence-gate) · [Handoff Check](https://github.com/ek-projects/handoff-check)

## The demo to build

Use a disposable fixture with two source branches and a separate receiving worktree. A lowers the maximum number of seats from 10 to 6. B raises the default number from 4 to 8. The same `unit` check asserts that the default fits under the maximum. Each branch passes against the base it branched from.

1. **Before integration.** Review both handoffs on a receiving checkout at A. B has a valid source receipt, but B's commit is absent from the receiving ancestry. Show its branch reason and leave it outside the shared check.
2. **After integration.** The fixture creates a merge commit C containing both branches. Both old checks are stale. The report shows one `unit` check for both source rows. The operator runs it once on C. The real test fails because the default is 8 and the maximum is 6. The failed receipt stays visible and the shared check remains open.
3. **After correction.** In the fixture, set the default to 6 and record commit D. Trying the C check command on D refuses before it starts a process. Generate a D review and run the named check once on D. The fresh pass links to the group, the two source verdicts retain their old reasons, and an independent pending regression stays open.

```mermaid
flowchart LR
    A["Worktree A: limit 6, pass"] --> C["Integrated checkout C: default 8, limit 6"]
    B["Worktree B: default 8, pass"] --> C
    C --> F["One receiving check fails"]
    F --> D["Operator corrects default on D"]
    D --> P["One new pass on D supports the shared check"]
```

The demo fixture creates the Git history and test data. Reconciliation reads the selected checkouts. When credentials are available, use the existing Gemini extraction on harmless fixture notes to show how one source handoff can be drafted. Keep the proof reproducible with no API key.

## Proposed interface and rules

Run the following from the selected receiving worktree. Names and flags are proposed.

```text
agentmesh reconcile <id-a> <id-b> --left-worktree "../Agent A" --right-worktree "../Agent B" --out review.json
agentmesh check --name unit --expect-head <target-head> --expect-config <check-fingerprint>
agentmesh reconcile <id-a> <id-b> --left-worktree "../Agent A" --right-worktree "../Agent B" --receipt <local-run-id> --out reviewed.json
```

- **Scope the reads.** Each source defaults to the current worktree unless the operator supplies its path. Resolve explicit paths and use Git to confirm that all worktrees share the same canonical Git common directory before opening source state. Read each source's own `.agentmesh/` store. Keep writes and fresh receipts in the receiving worktree. Reject an unrelated clone even when it shares a remote or commit. Use the existing Git argument-array and environment protections. [Git worktrees](https://git-scm.com/docs/git-worktree) · [Git path resolution](https://git-scm.com/docs/git-rev-parse)
- **Keep source and receiving observations distinct.** Identify each row by source slot, checkpoint ID, and claim ID. Resolve original evidence from that source's store. Inspect the union of referenced paths for both sources and evaluate their ancestry separately against one receiving snapshot. Recheck the observed target and configuration before exporting. Incomplete inspection or changed observations produce a reason and leave the affected groups unresolved.
- **Group the check with an explicit eligibility rule.** Require an accepted old local pass, `TEST_COMMIT_CHANGED`, a clean receiving descendant and a matching definition for the named check. Group by receiving HEAD, check name and normalized definition fingerprint. Keep dirty, divergent, missing, and mismatched items visible with their own reasons. Use `verifyClaims` for original verdicts. A shared check covers its declared test result, and pending work stays open.
- **Guard execution in the existing named runner.** The new `--expect-head` and `--expect-config` flags travel together. Validate them against the clean receiving snapshot and the trusted, loaded definition immediately before starting the child process. A mismatch returns a stable diagnostic, with zero invocation and zero receipt. The ordinary `check` command retains its existing behavior when neither flag is supplied. The operator invokes the named check explicitly.
- **Resolve fresh evidence from the receiving store.** Accept a local receipt ID. Validate the named check, definition fingerprint, passing outcome, and stable clean pre/post Git snapshots at the observed receiving HEAD. Keep failed or timed-out runs visible as observed attempts. A receipt from C cannot resolve D. A source receipt cannot acquire current status because it shares a check name.
- **Use a separate versioned report envelope.** Define a strict `reconciliation-report` in `packages/contracts` with the receiving checkout, source references and verdicts, groups, and any observed receiving result. Include typed check names in this envelope to address the standalone-viewer gap for the new workflow. Preserve compatibility with v1 checkpoint, receipt, report, and resume files. Enforce reference consistency and the 2 MiB import and export limit. Export IDs, commits and scoped reasons. Keep absolute paths, raw logs and check command definitions local.

## Build order and ownership

The maintainer approved AM-17 as the first implementation task. The contract, reproducible fixture and verification results are recorded in the [AM-17 handoff](RECONCILIATION_CONTRACT.md) and [build log](BUILD_LOG.md#am-17--reconciliation-contract-and-demo-fixture--dec-20-2026-ist).

| Proposed AM ID | Budget | Work | Acceptance gate |
|---|---:|---|---|
| **AM-17 · Contract and fixture design** | 5 h | Maintainer and Codex review the new report contract. Add a strict schema and fixtures under `packages/contracts`. Define the real A/B/C/D replay and freeze golden outcomes. | The contract validates both source references, rejects broken links, and preserves existing v1 fixtures. The fixture design explains exactly why C fails and D passes. |
| **AM-18 · Reconciliation core and CLI** | 7 h | Codex. Add pure grouping in `packages/core` and wire `reconcile` under `packages/cli/src`. Reuse evidence reads and v1 rules from `verify.ts`, `store.ts` and the core. Support two checkpoints in one local store first. | Two eligible rows yield one check. A different check yields a separate group. A missing receipt, dirty checkout or changed definition gets its own reason. The compiled CLI exports valid JSON. |
| **AM-19 · Linked worktree support** | 7 h | Codex. Add explicit source paths and Git identity checks in `packages/cli/src/git.ts` and reconcile orchestration. Build a real three-worktree fixture in `scripts/replay-reconciliation.mjs` with a `pnpm demo:reconcile` entry. | A and B keep their own stores. Before integration, B is outside receiving ancestry. After integration, both old receipts are stale. Windows paths with spaces work. An unrelated clone is rejected before source state is opened. |
| **AM-20 · Guarded check and receiving receipt** | 6 h | Codex. Extend the current `check`/capture path and use the same test eligibility rules when linking a local receiving receipt. Make fixtures emit the C failure and the D pass. | The expected C run executes once and fails, leaving the group open. A stale C invocation on D refuses before spawn. An approved D run executes once and resolves the group. Both original checkpoint files and receipts remain byte-identical. |
| **AM-21 · Evidence viewer** | 8 h | Antigravity or the assigned frontend implementer. Extend `apps/viewer/src/report-loader.ts` and the current report layout. Show source checkout, reason and receipt alongside the shared check and receiving result. | In Chrome, a judge can find the blocked source, failed run and fresh pass at desktop and narrow widths. Keyboard navigation, offline import, invalid-file recovery and v1 import pass. |
| **AM-22 · Evaluation, release and judged demo** | 9 h | Maintainer with Codex for release and Muse Code for evaluation as available. Record observed results, update reviewer instructions and `docs/BUILD_LOG.md`, run the pinned clean-clone gates, and record the public demo. | Replay works from a clean build on Windows and Ubuntu, evaluation is traceable, the video is at most three minutes, and reviewers can open the repo and demo. Verify signed-out playback and follow ForgeHacks source-access rules. |
| **Integration and recovery** | 6 h | Reserve for compatibility, Windows Git behavior, UI handoff, publishing and retests. Freeze feature changes before the final rehearsal. | The required CLI proof, viewer or terminal fallback, and reviewer access have been checked before AM-15. |

Start from a maintainer-approved baseline that includes the audit fixes. The existing tag is a reference point, and the fixes in the audited workspace still need a maintained revision. Preserve the maintainer's merge ownership. Keep AM-15 as submission and AM-16 as the previous MCP stretch. Use actual Git timestamps and repository evidence to explain what was added during the event. [ForgeHacks rules](https://forgehacks-december-2026.devpost.com/rules)

## Acceptance and measurement

- **Reference cases.** Require the pre-merge branch warning, one group after integration, one actual red run on C, refusal after the commit moves, and one new green run on D. Retain an applicable file claim, a pending task, and an unsupported assertion through the whole replay. Add an independent check to prove that a receipt resolves its own group only.
- **Failure cases.** Exercise dirty or changed Git state, divergent or unavailable history, changed check definition, repeated claim IDs across sources, missing or malformed receipt, wrong check or commit, timeout, and read/write boundaries across unrelated or unavailable worktrees. Tests assert zero spawn and zero receipt for blocked guards. Existing `verify`, `resume`, and `check` behavior and v1 imports keep their regression coverage.
- **Fair comparison.** Run the existing one-checkpoint verifier twice against the same receiving commit and definitions. Give it the same trusted fixture records in an isolated receiving store for that baseline, since v1 has no source-worktree argument. Compare its stale recommendations with the number of distinct actions in reconciliation. Count actual target invocations, incorrectly covered claims, and unresolved items. Publish raw case counts and denominators. Claim fixture-level coverage, with separate evidence for any measured user benefit.
- **Release checks.** Run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm smoke`, `pnpm test:regression`, `pnpm demo:replay` and `pnpm demo:reconcile`. Compare status and index bytes around read-only reconciliation. Keep default CI offline. Verify the new checkout path with pinned tooling in the Windows and Ubuntu jobs.
- **Judge sequence.** Show both green source receipts, the integrated red result, the receiving commit and the fresh green receipt after correction. Keep the pending item visible at the end. If browser work slips, use the same compiled replay and report in a terminal-led video. Hold the shared-check logic and its negative tests for both versions.

## Use additional time in this order

1. **AM-23 · Bounded Markdown for the receiving agent, 6 h.** Add a Markdown export for a two-source review. Carry the shared next action, source and receiving IDs, and open items without repeating identical check instructions. Follow the existing 8 KiB packet budget and link to the full report when it spills. Ask one agent in a fresh session to cite the current receipt and identify the pending work.
2. **AM-24 · Second scenario and paired receiver evaluation, 7 h.** Add a second sanitized codebase or fixture and a separate named check. Compare the same two source inputs presented as existing reports versus the reconciliation packet. Fix the instructions and model per pair, keep the gold answer out of both arms, and record correct first actions, pending-item preservation, and input size. If a provider is unavailable, publish the deterministic comparison and a recorded human or CLI walkthrough.
3. **Final buffer, 4 h.** Fix release or playback issues and repeat the clean-clone walkthrough. Prioritize a judge who can reproduce the main proof.

**Release scope.** One trusted repository, two explicitly chosen source worktrees, and one receiving checkout. The source passes are historical, and the new receipt supports only its named check at its observed commit.
