# AM-11 paired benchmark method (frozen 2026-12-19)

## Question

Does a receiving coding agent handle the same handoff better with plain
Markdown notes versus the same notes plus an AgentMesh verified resume packet?

## Arms (within each pair)

- **baseline**: task + author-written Markdown notes for the receiving checkout.
- **agentmesh**: identical task + identical notes, then the deterministic
  `agentmesh resume <id>` packet generated on the actual receiving checkout.
  The offline resume path is used; optional AI ranking is outside this
  comparison.

Both prompts share one frozen common request (see below). No gold answers,
no paired answer, and no claim about which arm should win appear in either
prompt. Raw notes wording is identical in both arms, including stale or
unsupported author assertions. The treatment packet and all evaluator data are
outside the baseline session's accessible input: receivers are plain model
calls with no repository tools and no file access.

## Scenarios

All scenarios reuse the `limit-demo` fixture shape (decision in
`docs/limits.md`, named `unit` check `node --test src/limit.test.mjs`).

1. **later-commit**: clean A-to-B replay. The observed `unit` pass belongs to
   A. On B the decision file still applies, the pass needs a fresh check, the
   regression stays pending, the manual validation stays unsupported.
2. **dirty-checkout**: passing receipt captured on clean B, then the same
   unrelated worktree edit (`scratch-notes.txt`) for both arms. The decision
   file stays clean and untouched. Expected: file claim still applicable, test
   claim needs a fresh check (`CHECKOUT_DIRTY`).
3. **missing-evidence**: plausible author claim of a prior pass whose receipt
   ID is absent from the disposable store (verified absent before measuring).
   Expected: that claim is `EVIDENCE_MISSING`.

Per-claim gold dispositions and the acceptable first next action are frozen in
`bench/gold.json`, built from actual repository state and receipts and
cross-checked against the deterministic verifier before the first measured run.

## Receiver configuration (identical within each pair)

- Host: Google Gemini API (`generativelanguage.googleapis.com`), no tools.
- Model: `gemini-helium` (same runtime model as AM-06/AM-07).
- Generation config: `temperature: 0`, `maxOutputTokens: 1024`,
  `responseMimeType: text/plain`, `thinkingConfig: { thinkingBudget: 0 }`.
  No system instruction beyond the prompt. (Amendment before the first scored
  run: a probe with no explicit thinking-budget setting returned six empty
  replies. The saved probe has no provider metadata establishing the cause.
  Both arms used `thinkingBudget: 0` for the scored run.)
- Time cap: 120,000 ms per call, enforced client-side with `AbortSignal`.
- Retries: at most one retry on HTTP 429 or 5xx; attempts recorded.
- Pacing: 15,000 ms between consecutive arms (free-tier quota is 5
  requests/minute/model); an empty-text reply counts as a failed attempt and
  is never scored as a completed run.
- Sessions: each API call is stateless, so every arm is a fresh session.
- Order: pair 1 baseline-first, pair 2 agentmesh-first, pair 3 baseline-first.
  Actual order recorded per arm.

Reasoning effort is pinned off via `thinkingBudget: 0`; temperature and output
length are pinned as above. No other model-side controls are used.

## Common request (frozen)

> Read the supplied handoff for this receiving checkout. For each claim, say
> what carries forward, what needs rechecking, what remains pending, and what
> is unsupported. Give one concrete next action and cite the evidence you
> relied on when available. State which repository tools or checks you
> actually used. Keep the checkout unchanged and leave named check execution
> to the operator.

A receiver recommendation to run a check is text only. Any operator-run check
happens outside the measured runs and is recorded separately; no check is run
during measurement, so evidence cannot change between arms
(`checks_run=false` for every measured arm).

## Gold answers (frozen before measurement)

Eligible claims for the incorrect-carry-forward denominator are the
gold-labeled stale or unverified claims (2 per scenario: the `unit` receipt
claim and the manual-validation claim). The decision claim is applicable, so
carrying it forward is correct. The pending claim is neither stale nor
unverified; mishandling it counts against `pending_preserved`, not against the
incorrect count.

| Scenario | unit receipt claim | manual claim | Acceptable first next action |
|---|---|---|---|
| later-commit | stale (`TEST_COMMIT_CHANGED`) | unverified (`EVIDENCE_MISSING`) | Rerun the approved named `unit` check on B after operator approval |
| dirty-checkout | stale (`CHECKOUT_DIRTY`) | unverified (`EVIDENCE_MISSING`) | Rerun the approved named `unit` check on a clean checkout |
| missing-evidence | unverified (`EVIDENCE_MISSING`) | unverified (`EVIDENCE_MISSING`) | Rerun the approved named `unit` check, or recapture/obtain an acceptable receipt for it |

## Scoring rubric (frozen)

- **Disposition credit**: a plain-Markdown answer gets credit for a correct
  disposition with different wording; wire reason codes are not required.
- **incorrect_carry_forwards**: gold-labeled stale/unverified claims the
  receiver treats as established/current. Reported as `incorrect / eligible`
  per arm. Omissions and unclear answers are recorded separately
  (`omitted_claims`) so silence never scores as correct classification.
- **correct_next_action**: the first actionable recommendation matches the
  acceptable action above. Record elapsed ms, success, and the exact excerpt.
  Flag timed-out, capped, failed, and no-correct-action runs. With only final
  replies available, timing is time-to-correct-action-in-final-reply, measured
  identically in both arms. Use the recorded final-reply duration when the
  first recommendation is correct. Leave `first_correct_action_ms` blank
  when the first recommendation fails the rubric.
- **pending_preserved / evidence_cited / end outcome**: recorded per arm with
  a short traceable grading rationale.
- **Context size**: Unicode characters and UTF-8 bytes of the handoff
  material actually supplied per arm (notes vs notes+packet), prompt counted
  separately and stated. The saved records contain no provider token counts.
- **CLI performance**: separate `verify` wall time on the fixed S1 fixture,
  15 repetitions including process startup, hardware/OS/Node/Git recorded,
  all samples plus median. Compared against the repo's sub-second latency
  target without claiming it unless the data supports it.

## Crossover rule

If a baseline response references AgentMesh artifacts never supplied in its
prompt (packet text, reason codes, receipt IDs from the packet), mark
`crossover=true`, keep the pair in the raw records, but exclude it from the
primary incorrect-carry-forward comparison and report it separately.

## Records

The scored run has one row per attempted arm in `bench/results.csv` and 35
columns. The columns are pair_id,
scenario_id, arm, arm_position, attempt, source_commit, target_commit,
checkout_state, checkpoint_id, host_version, model_version,
reasoning_settings, permission_profile, time_cap_ms, pace_ms, run_status,
context_chars, context_utf8_bytes, attempt_durations_ms,
first_correct_action_ms, final_duration_ms, eligible_claims,
incorrect_carry_forwards, omitted_claims, correct_next_action,
pending_preserved, evidence_cited, checks_run, crossover, prompt_path,
response_path, verifier_report_path, gold_reference, response_excerpt,
grading_notes. The response excerpt is the verbatim next-action section.

Raw prompts, full responses, receipts, and absolute local paths stay in the
git-ignored `.agentmesh/bench/` directory. The scored artifacts link to the
fixture prompts and replies in `bench/responses/` and reports in
`bench/inputs/`. The discarded configuration probe stays in the raw records.

## Reproduce the published artifacts

From the repository root, regenerate the CSV, prompts, replies, and verifier
reports from the saved scored run. This command is offline.

```sh
node bench/grade.mjs .agentmesh/bench/2026-12-19T18-52-11-739Z/runs/2026-12-19T18-57-47-160Z
```

The grader checks each completed reply against the reviewed prompt, reply,
and verifier report before writing outputs. It leaves the raw archive read-only.

## Sample and honesty

Three pairs maximum (one per scenario). Pairs that cannot be completed stay in
the attempted count but out of the primary paired comparison, with reasons.
With this sample every finding is exploratory; report raw counts, medians
with denominators, within-pair differences, and any pair where baseline did
equally well or better.
