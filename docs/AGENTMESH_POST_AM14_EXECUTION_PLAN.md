# AgentMesh post-AM-14 execution plan

**Starting point** · AM-01 through AM-14 are implemented, per the maintainer. This plan combines the existing Codex reconciliation plan with the six proposed product features and assigns each implementation task to Codex, Muse Code, Antigravity, or the maintainer.

**Start here** · Ask **Codex** to inspect `git status --short --branch`, `git rev-parse HEAD`, `docs/RECONCILIATION_CONTRACT.md`, and the AM-17 entry in `docs/BUILD_LOG.md`. The supplied plan references an AM-17 handoff and fixture. Confirm their presence and verification on the actual Windows checkout, then start **AM-18** if AM-17 passes or finish the remaining **AM-17** work. Assign Muse Code to **AM-25** and Antigravity to **AM-21** against a frozen reconciliation sample.

## Release order

1. **Hackathon core.** Complete AM-17 through AM-22. The demo shows two green source check receipts, one shared check after integration, a real failure on C, refusal when the operator tries to run the C-specific action at D, and a fresh pass on D. An independent pending item stays visible.
2. **First product feature.** Show Contribution Receipts in the same demo once AM-25 passes. A judge can inspect the test receipt and see which tool label was recorded for implementation, review, and the actual check run.
3. **All six product features.** Complete AM-25 through AM-31. Keep the first release at CLI, JSON, and targeted Markdown depth. Use the existing viewer for reconciliation and the contribution summary. The remaining features can ship with CLI output and validated artifacts.

AM-15 remains submission. AM-16 remains the optional MCP task. AM-23 and AM-24 retain the earlier plan’s optional reconciliation Markdown and second evaluation scenario. The six-feature track uses AM-25 onward.

## 1. Complete the existing reconciliation plan

| Task | Lead | Prerequisite | Deliverable and acceptance |
|---|---|---|---|
| **AM-17 · Confirm contract and fixture** | Codex + maintainer | Maintainer’s AM-14 baseline | Verify the strict reconciliation envelope and A/B/C/D fixture on the intended revision. Reject broken references and keep the existing v1 fixtures passing. Record the actual commit and test output. |
| **AM-18 · Reconciliation core and CLI** | Codex | AM-17 | Verify both checkpoints against one receiving snapshot. Group eligible rows by receiving commit, check name, and definition fingerprint. Two eligible rows produce one group, while missing evidence, changed definitions, and dirty state remain visible. |
| **AM-19 · Linked worktrees** | Codex | AM-18 | Read the two selected worktree stores after confirming the same Git common directory. Exercise a Windows path with spaces. A missing source from receiving history is flagged and an unrelated clone is rejected before source state is opened. |
| **AM-20 · Guarded check and fresh evidence** | Codex | AM-19 | Pin the expected receiving commit and named-check definition. At C, run the real check once and retain the failure. A C-specific action invoked at D starts zero child processes and writes zero receipts. A fresh passing D receipt resolves only its own group. |
| **AM-21 · Local evidence viewer** | Antigravity | Start from AM-17 sample, integrate with AM-20 | Show both source checkouts, original verdicts, the shared check, and the receiving result. Test v1 and reconciliation import, offline operation, keyboard navigation, and a narrow viewport. |
| **AM-22 · Evaluation and release** | Maintainer, with Codex for release, Muse Code for measurement, and Antigravity for playback | AM-20 and AM-21 or the terminal-led replay | Run a clean-clone replay. Record the real observation table and sub-three-minute walkthrough. Confirm signed-out access to the demo and source, and record event work using the actual commits. |

Keep the fixture from the existing Codex plan. Base uses maximum `10` and default `4`. A lowers the maximum to `6`. B raises the default to `8`. Each branch passes on its own. Integrated C fails because `8 > 6`. Corrected D passes after setting the default to `6`. Reuse these commits for the six-feature tests where they fit.

## 2. Implement the six features

| Task | Feature | Lead and review | Dependencies | Scope to implement |
|---|---|---|---|---|
| **AM-25** | **Contribution Receipts** | Muse Code leads capture UX, local records, and Markdown. Codex reviews evidence handling. Antigravity adds the viewer section. | AM-17 interfaces for reconciliation links. Capture and export can begin from the AM-14 baseline. | Use an explicit task ID, tool label, and role. Record a clean single-writer commit range for edits. Link check execution to the receipt emitted by the named runner. Export one per-task JSON/Markdown receipt. |
| **AM-26** | **Review Delta** | Antigravity leads. Codex reviews Git semantics. | AM-25 task ID and receipt contract | Save a human review marker for a commit and selected repository paths. Summarize reviewed paths that changed or were removed, new paths outside review scope, and checks that need refreshing. |
| **AM-27** | **Dependency Receipts** | Muse Code leads. Antigravity verifies the output is understandable. | AM-25 before/after commits | Compare changed `package.json` manifests from the task’s committed range. Show direct dependency additions, removals, version changes, and moves between runtime and development. Link any supplied rationale to its contributor. |
| **AM-28** | **Same-Test Replay** | Muse Code leads the reusable scratch runner and comparison. Codex reviews process execution, cleanup, and evidence. | Existing named-check runtime and the shared runner interface | Run one maintainer-selected test artifact with identical bytes and configuration on two pinned commits in a disposable local copy. Show whether the old version reproduces the expected failure and the new version passes. |
| **AM-29** | **Keep One, Undo One** | Antigravity leads the preview and operator flow. Codex reviews Git behavior and tests. | AM-25 commit link and AM-28 scratch runner | Select one recorded single-parent commit present in the target’s history. Preview reversing it inside a disposable checkout. Output the proposed patch or conflict paths. The operator reviews and applies any accepted patch through their normal Git workflow. |
| **AM-30** | **Merge Rehearsal** | Codex leads. Muse Code verifies the comparison and Antigravity reviews the operator output. | AM-19/20, AM-28, and the existing A/B/C/D fixture | Run an explicitly selected pair of branch tips and their trial merge in a disposable copy before integrating them. Reuse reconciliation’s branch/check semantics and the existing fixture. Show real branch A, branch B, and combined results plus the attempted revisions. |
| **AM-31** | **All-feature integration and release** | Codex owns release checks, Muse Code owns results, Antigravity owns usability, and the maintainer accepts the release. | AM-25 through AM-30 | Run all six from documented CLI entry points in a fresh clone. Publish sample outputs, exact pass/fail/skip counts, and the supported host routes. |

### Acceptance checks for the feature owners

- **AM-25 · Contribution Receipts.** Record Codex editing a file, Antigravity reviewing a pinned checkout, and Muse Code running a named check. Git confirms commits and paths. The tool identity is explicitly declared. Review remains a recorded action at a particular commit. A test execution needs a check receipt attributable to that task session. Dirty, mixed, unscoped, or missing contributions display **Unknown** where ownership cannot be established. A worktree change after a passing check shows the existing stale verdict when appropriate. A repeat save preserves earlier receipts.
- **AM-26 · Review Delta.** Approve two files at A, then change one and add a third at B. Show one changed reviewed file, one reviewed file with unchanged content, and one never-reviewed path. Show a stale test separately. Divergence or missing history requires a new review marker. Include one deletion or rename fixture.
- **AM-27 · Dependency Receipts.** In a committed fixture, add a runtime dependency, update and remove development dependencies, and move one package between sections. Report every change under the correct workspace manifest. Mark missing rationale explicitly. A lockfile-only change displays as such. Keep the input limited to direct `dependencies` and `devDependencies` in JSON manifests for v1.
- **AM-28 · Same-Test Replay.** Cover expected fail → pass, pass → pass, fail → fail, and infrastructure failure. The fail → pass label requires the expected test failure, with the check actually observed on both revisions. A missing test file, timeout, or setup error yields an inconclusive result. Store both commit IDs, test artifact identity, and observed results. Keep these comparison receipts distinct from ordinary checkout verdicts.
- **AM-29 · Keep One, Undo One.** Present two agents’ adjacent commits and preview reversing one. In the successful case the patch removes the selected change and preserves the adjacent change. A conflicting reversal lists the conflict paths. Unknown commits and merge commits receive explicit diagnostics. Test identical receiving HEAD, index, and working-tree status before and after the preview.
- **AM-30 · Merge Rehearsal.** On the seats fixture, observe A pass, B pass, and the combined checkout fail without a textual merge conflict. Add a textual conflict case and a passing combined case. Capture the actual synthetic merge commit for the combined result. The workshop target and branches stay intact. The result records the check’s scope and the exact input commits.

### Shared implementation decisions

- **Preserve old imports.** Use a separate strict, versioned contribution envelope and validate its references. Link records with task, checkpoint, receipt, and commit IDs. Existing v1 and reconciliation files remain supported. Export repo-relative paths and scoped results. Keep local logs and command definitions in the existing local evidence path.
- **Reuse check execution.** AM-28, AM-29, and AM-30 share one disposable local Git helper. Keep source repository writes outside that helper. Use the existing named-check definitions and explicit invocation flow. Record timeouts, setup failures, and cleanup outcomes separately from test results. Reuse AM-20’s checkout and definition checks when judging any receiving receipt.
- **Merge ownership.** Codex owns shared contracts, Git adapter, named runner, and CLI registration. Muse Code and Antigravity own feature-specific modules and fixtures. Muse Code owns Markdown output and measurement. Antigravity owns `apps/viewer/`. Use separate worktrees for active implementation and send shared changes to their owner.
- **Keep contracts small.** Agree on the contribution envelope and a representative golden JSON sample before wiring the viewer, Review Delta, and Dependency Receipts. Agree on the disposable runner’s inputs and result shape before wiring reversal and merge rehearsal. Build each feature’s fixture while its prerequisite is in review.

## 3. Five-day calendar

The earlier Codex plan budgets **48 hours** for reconciliation and release, including recovery. The six additions and their integrated release add roughly **24–34 hours of implementation and validation effort before parallel work**. These estimates include agent work, review, and fixture time. A five-day calendar is plausible with parallel implementation and the narrow scopes above. With the original six focused maintainer hours per day, protect the tested hackathon release and continue the remaining feature tasks in the listed order after submission if needed.

| Day | Codex | Muse Code | Antigravity | Maintainer gate |
|---|---|---|---|---|
| **1** | Verify AM-17 and start AM-18. Review the contribution contract. | AM-25 contribution schema, fixtures, capture flow, and Markdown. | AM-21 reconciliation viewer against the AM-17 sample. | Record current baseline, confirm existing task status, and approve contracts. |
| **2** | Finish AM-18 and AM-19. | Finish AM-25 capture and export, then start AM-27. | Integrate AM-21 with real outputs. Render AM-25 as soon as its sample is stable. | Replay receiving review in a real Windows worktree. Capture one real contribution from each tool. |
| **3** | AM-20 guarded checks and C/D fixture. | Finish AM-27. Land the AM-28 scratch-runner interface and first fixture. | AM-26 Review Delta and test cases. | End-to-end check of two source receipts, C failure, stale guard refusal, and fresh D pass. |
| **4** | AM-30 Merge Rehearsal after the scratch runner lands. | Complete AM-28 outcomes and start the AM-22 comparison. | AM-29 reversal preview after the scratch runner lands. | Run all available feature paths and freeze the submission candidate after its gates pass. |
| **5** | AM-31 regression matrix and clean-clone release checks. | Record actual benchmark data, results, and README examples. | Final keyboard/offline review, video capture, and signed-out playback check. | Complete AM-22 and AM-15. Tag and describe the exact scope exercised. Track any remaining feature with its owner, failing case, and next actionable step. |

### Evidence to collect

- **Reconciliation comparison.** Run the existing single-checkpoint verifier twice, then run reconciliation on the same receiving commit. Count distinct proposed checks, actual approved invocations, and incorrectly resolved or still-open claims. Keep the same trusted inputs in both arms.
- **Contribution comparison.** Give a reviewer equivalent scenarios with Git history and handoff notes versus the receipt. Record time and correctness for tool attribution, the observed check, and its applicability to the target. Publish the sample size and observed outcomes.
- **Whole release.** Start with the documented gates already in the repo, including pinned frozen install, lint, typecheck, tests, build, smoke, regression, and demo replay. Run the reconciliation replay and the new feature fixtures where implemented. Record Linux and Windows results separately. Run the default fixture without a provider key. Reuse the existing live Gemini path with approved fixture notes when recording the AI segment.

### Three-minute judge sequence

| Time | Show |
|---|---|
| 0:00–0:30 | A and B pass individually. Show the receipt with the tool roles recorded during a real run. |
| 0:30–1:20 | On receiving C, show both stale source rows grouped into one approved check and the observed failure. |
| 1:20–2:10 | Show the refusal at the wrong commit, then the real passing check at corrected D. The independent pending item remains visible. |
| 2:10–2:55 | Show the measured comparison and the offline replay command. If AM-30 has passed, show its A/B/combined preview briefly as a pre-integration version of the same problem. |

## 4. Prompts to start the three agents

**Codex**

> Read `AGENTS.md`, `docs/POST_AM14_HACKATHON_PLAN.md`, and `docs/AGENTMESH_POST_AM14_EXECUTION_PLAN.md` in my existing AgentMesh repo. Inspect the current Git revision and verify AM-17 against the reconciliation contract, fixture, and build log. Finish AM-17 if needed. Otherwise implement AM-18 only in your assigned worktree. Preserve existing v1 behavior, run focused and applicable repo checks, and return the commit, changed paths, observed results, and precise AM-19 handoff.

**Muse Code**

> Read `AGENTS.md` and `docs/AGENTMESH_POST_AM14_EXECUTION_PLAN.md`. Implement AM-25 Contribution Receipts in your assigned worktree once the shared contract is agreed. Own the feature-specific capture code, Markdown export, and fixtures. Coordinate any shared CLI registration with Codex. Prove implement, review, and observed check roles plus the Unknown case. Report the commit, checks, and the golden JSON artifact path for Antigravity.

**Antigravity**

> Read `AGENTS.md`, `docs/POST_AM14_HACKATHON_PLAN.md`, and `docs/AGENTMESH_POST_AM14_EXECUTION_PLAN.md`. Implement AM-21 in your assigned worktree from the frozen AM-17 reconciliation sample. Keep the existing report viewer import working and test offline import, keyboard navigation, and the narrow view. Then add the AM-25 contribution section using Muse Code’s agreed fixture. Report the commit, tests, fixture paths, and viewer playback evidence.

## Completion checklist

- [ ] Maintainer approved the actual starting commit and recorded AM-17’s verified status.
- [ ] Existing checkpoint, verify, resume, and named-check behavior pass the existing regression suite.
- [ ] Reconciliation shows the linked source worktrees, C failure, refusal when the requested target moves, and the fresh D pass.
- [ ] All six feature acceptance sections have observed artifacts or results for the full product-feature release.
- [ ] README commands, fixture reports, and raw measurement results match the demonstrated revision.
- [ ] Windows and Linux status, signed-out demo playback, source access, and submission disclosure are recorded for AM-15.

Plan inputs · `AgentMesh_ForgeHacks_5-Day_Build_Plan(1).pdf`, pp. 10–15, and the supplied `AgentMesh post-AM-14 hackathon build plan` with tasks AM-17 through AM-24.
