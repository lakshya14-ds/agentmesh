# Quality gates and regression cases

Test the verifier as pure data, the adapters through real disposable Git repos, and the product through its public CLI. Use Vitest with a clean temporary directory per test. Pin fixture content and expected verdicts. Use programmatic Git arguments and add coverage on Ubuntu and Windows. Run default CI without API keys. The maintainer separately records the live model and host smoke results.

Run `pnpm test:regression` after `pnpm build`. The Ubuntu and Windows CI jobs include it. It uses a real shallow clone missing the source commit, a real same-commit check with a spaced path argument, a changed check definition, and unrelated and referenced worktree edits. Each verification compares the before and after Git status and index bytes. For a fresh-checkout check, install from the lockfile in a clean clone of the candidate, build, run `pnpm smoke`, and run `pnpm test:regression` there.

| Case | Expected outcome |
|---|---|
| **V01 · unchanged clean checkout** | Proven file and observed test pass both apply. |
| **V02 · four-claim A → B demo** | Correct mixed results with reason codes, evidence references, and required next action. |
| **V03 · unrelated dirty file** | File proof remains valid for the referenced clean path. Test proof needs a fresh check. |
| **V04 · referenced path changes** | Staged, unstaged, renamed or deleted paths invalidate the prior file claim. |
| **V05 · diverged / older target** | Existing source object and divergent target trigger a fresh check. Missing source object yields unverified. |
| **V06 · missing/unsupported evidence** | Assertion stays unverified. Reject unsupported versions and out-of-repo paths. |
| **V07 · failed, timed-out, or changed-snapshot check** | No valid pass receipt. Preserve observed failure in history and return meaningful process status. |
| **V08 · check config changes** | A prior observed pass needs a fresh check on the same HEAD. |
| **V09 · model boundary** | Live smoke returns structured candidates. Offline tests cover fabricated evidence IDs, timeout, malformed JSON, and missing key. |
| **V10 · storage and output** | Repeat init is safe. Two captures have different IDs. Temp records are ignored. Invalid files fail clearly. Output remains parseable. |
| **V11 · viewer and receivers** | Viewer renders without network access, shows file errors, and respects keyboard focus. Codex and Antigravity use the documented skill or explicit route, and Muse Code reads the packet. |

## Definition of done

- Required regression cases pass, the project builds from the pinned branch, and the clean-clone CLI replay produces the expected four statuses.
- A verified claim links to accepted evidence. Every other claim has a reason and a recoverable next action where applicable.
- Verify and resume leave project source unchanged. Optional explicit output goes only to the chosen path. The CLI distinguishes a completed report with stale claims from a command failure.
- One runtime AI run and three agent handoff routes are checked with fixture data. Report the exact integration mode actually exercised.
- Each release checklist item has a reviewer or supporting artifact. Never report a test or demo as successful without a recorded result.

## Benchmark and evidence

### Compare against the workflow people already use

Use **plain Markdown handoff** as the baseline. Give both arms the same task, raw notes and receiving commit. In the AgentMesh arm, add the verified resume packet with evidence and actions. Use the same receiving model and reasoning settings within each pair. Use fresh sessions and alternate which arm runs first. Allow the same repository tools and time limit in both arms. Keep gold answers out of prompts and freeze them before testing.

Run at least **three paired scenarios** on a reproducible fixture. Suggested cases are a later commit, a dirty checkout, and missing evidence or a divergent branch. Optionally repeat with a sanitized GroundTutor handoff if authorized and suitable for publication. Keep the fixture as the default Devpost replay.

| Metric | Measurement |
|---|---|
| Incorrect carry-forwards | Count gold-labeled stale or unverified claims the receiver treats as established. Report count over eligible claims per arm. |
| Time to identify first correct next action | Measure from the receiver getting task context to its first correct actionable reply. Record capped or timed-out runs separately. |
| Context size | Count supplied handoff characters per arm. Add provider token counts only when measured consistently for both arms. |
| Outcome checks | Report whether the receiver correctly identified the test to rerun, kept pending work open and cited evidence. Track checks actually run. |
| CLI performance | Measure local `verify` wall time on the fixture, excluding startup measurements only if consistently specified. Report hardware and run count. |

Use a local CSV or JSON with scenario, arm, model, order, duration, outcome, invalid carry-forward count, context characters and artifact path. Report median and raw observations for this small sample. Record the checkpoint, target commit and how the gold answer was determined.

**Release targets:** expected deterministic outcomes in every golden fixture, zero applicable classifications from invalid or missing evidence in the regression set, all three agent routes demonstrated, and a local report in under one second on the tiny fixture when practical. Treat the latency target and any improvement as hypotheses until measured. If benchmark time runs short, publish actual completed paired runs with denominators and label them exploratory. A pilot cohort will determine whether benefits persist across teams.
