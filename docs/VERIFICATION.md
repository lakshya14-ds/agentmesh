# Data contracts

## IDs and schema v1

Store stable checkpoint, claim and evidence IDs. Use `schemaVersion: 1` for persisted JSON and exports. Every input, persisted file and export is validated. Identifiers are opaque. Use full Git object IDs in data, shortening only in displays. Store timestamps in UTC. Preserve unknown or older input as a diagnostic for a future migration. Do not silently reinterpret it as v1.

| Record | Required information |
|---|---|
| Checkpoint | ID, task title/goal, authoring agent, created time, source HEAD, optional branch label, source worktree state, notes or excerpt, ordered claims, constraints, failed attempts and next actions |
| Claim | ID, kind, original text, referenced evidence IDs and optional literal dependency paths. For a test pass, store the named check. For pending/history, keep the author-provided workflow state. |
| File evidence | Source HEAD, repo-relative path, tracked blob and mode at capture, and whether this path had local changes. Capture only by inspecting Git. |
| Test evidence | Evidence ID, named check and its normalized configuration fingerprint, start/end HEAD, start/end checkout state, exit outcome, time and local log reference. Persist only results actually observed by the local runner. |
| Verify report | Checkpoint ID, generated time, source and target checkout details, schema version, verifier version, provider mode and claim results with status, reason code, supporting IDs and next action |
| Resume packet | Task goal, source/target, carry-forward facts, items to recheck, pending/history and open evidence gaps. Preserve links back to claim IDs and reasons. |

A checkpoint may contain an author assertion such as “unit tests passed.” It becomes a supported current test claim only by linking a matching local, observed run. A pasted log or imported report remains an author artifact in v1. Tests linked only by model text or by a commit message qualify as unverified.

## Authoring kinds and intended semantics

- **File unchanged.** Verifies the declared tracked file evidence against the receiving checkout. Its claim text may explain a decision. Verification covers file continuity. A human evaluates the decision’s rationale.
- **Test passed.** Checks that an accepted observed run matches the target snapshot and current named-check configuration.
- **Pending or historical.** Preserves a declared incomplete task, failed attempt or prior event as context. These entries never auto-promote to completed.
- **Free-form assertion.** Keeps important author claims that lack supported verification semantics. Ask for evidence or state what a person must inspect.

Gemini can propose the kind and resolve IDs from a supplied catalog. For resume compilation, it may prioritize existing claim IDs or choose among known next actions. Render status, reason and commit text from the verified record. A proposed action must be grounded in a report entry. Keep all pending work and all stale or unknown high-priority items visible within the packet's configured budget, or surface an overflow count and the full report path.

## Claim verification rules

Apply rules in order. An invalid entire record fails validation. A valid record can still produce a mix of outcomes. Keep statuses specific to what the proof establishes.

| Trigger | Status and reason |
|---|---|
| Explicit pending item or historic event | **Historical / Pending** · `DECLARED_PENDING` or `HISTORY_ONLY`. Preserve author wording. |
| Evidence absent, unsupported, mismatched to the claim, or imported without local provenance | **Unverified** · `EVIDENCE_MISSING`, `EVIDENCE_UNSUPPORTED` or `EVIDENCE_MISMATCH`. |
| Source object missing in the target, Git snapshot unreadable, or source-to-target comparison unresolved | **Unverified** · `SOURCE_UNAVAILABLE` or `INSPECTION_FAILED`. |
| Source exists but target is an earlier or divergent revision | **Needs Fresh Check** · `TARGET_NOT_DESCENDANT`. Preserve both commit IDs and advise inspecting the intended branch. |
| File was tracked and clean at source, same blob/mode at target, and path is clean in the receiving checkout | **Applicable** · `FILE_UNCHANGED`. Applies at the source commit or a descendant. |
| Previously evidenced file is now edited, deleted, or renamed at the original path | **Needs Fresh Check** · `PATH_CHANGED`. Ask the receiver to reopen the path and recapture evidence. Unrelated changes do not invalidate this file-level claim. |
| Test observed passing on the current clean HEAD with identical named-check config | **Applicable** · `TEST_PASS_MATCHED`. Display the named check and receipt. |
| Matching local test receipt exists but HEAD, checkout cleanliness, or check configuration differs | **Needs Fresh Check** · `TEST_COMMIT_CHANGED`, `CHECKOUT_DIRTY` or `CHECK_CONFIG_CHANGED`. Suggest a manual rerun. |
| Check exited nonzero, timed out, or its snapshot changed mid-run | **Unverified** for a claim of passing · `NO_VALID_PASS` or `SNAPSHOT_CHANGED`. Keep the failed run separately as history. |

If multiple staleness reasons apply, give source availability or branch comparison priority, then report commit, dirty-state and configuration differences in that order. A named check that starts or ends dirty cannot prove a pass for a clean commit. Changes to check parameters or supported config invalidate test evidence. Do not reuse a pass across commits even when referenced files look unchanged. A matching pass means a recorded check ran on that snapshot. It does not certify the whole release or recreate the test environment.

### Worked example

Source commit A already contains an unchanged product decision in `docs/limits.md` and a recorded passing `unit` check. Codex also says import needs a second test and mentions a manual validation with no receipt. Target commit B changes `src/limit.ts`. The four output rows are **Applicable** for the unchanged decision reference, **Needs Fresh Check** for the old pass, **Historical / Pending** for the remaining test, and **Unverified** for the unsupported validation. When the developer approves, a clean B run can establish a new result for B without rewriting A's record.
