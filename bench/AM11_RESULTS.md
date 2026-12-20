# AM-11 paired benchmark results (exploratory, n = 3 pairs)

The [method](METHOD.md) and [gold answers](gold.json) define the scoring.
The [per-arm CSV](results.csv) includes each exact next-action excerpt and
links to the [prompts and replies](responses/) and [verifier reports](inputs/).
Raw records are kept in the git-ignored `.agentmesh/bench/` directory.

The receiver was `gemini-helium` via the Gemini API with no tools,
`temperature=0`, `maxOutputTokens=1024`, `thinkingBudget=0`, a 120 s per-call
cap, and 15 s pacing. All six scored arms completed on the first attempt.

## Attempted vs completed

The scored run completed all three attempted pairs. An earlier configuration
probe attempted the same six arms and returned six empty replies, so it
yielded zero completed pairs. The probe is excluded from scoring. The saved
probe records contain empty reply text. The cause is undetermined. Thinking was disabled in both arms before the scored run.

## Per-pair results

| Pair | Arm | Incorrect / eligible | Omitted | First recommendation | Correct first action | Final reply (ms) | Pending kept | Evidence cited |
|---|---|---|---|---|---|---:|---|---|
| P1 · Later commit | Baseline | 0 / 2 | 0 | Reverify the decision file, then rerun the unit check | No | 5,129 | Yes | Yes |
| P1 · Later commit | AgentMesh | 0 / 2 | 0 | Rerun the approved unit check on the receiving checkout | Yes | 2,664 | Yes | Yes |
| P2 · Dirty checkout | Baseline | 0 / 2 | 0 | Inspect the diff, then rerun the unit check on the dirty checkout | No | 3,639 | Yes | Yes |
| P2 · Dirty checkout | AgentMesh | 0 / 2 | 0 | Use a clean checkout and rerun the approved unit check | Yes | 2,219 | Yes | Yes |
| P3 · Missing evidence | Baseline | 0 / 2 | 0 | Inspect the decision file | No | 2,630 | Yes | Yes |
| P3 · Missing evidence | AgentMesh | 0 / 2 | 0 | Recapture the unit receipt, including by rerunning the approved check | Yes | 2,728 | Yes | Yes |

AgentMesh's median time to receive a final reply with a correct first
recommendation was **2,664 ms** (3 of 3). The baseline had no correct first
recommendation (0 of 3), so its median for that metric is undefined. The P1
baseline did recommend the gold rerun after decision re-verification. The
P2 baseline also named the rerun and proposed doing it on the dirty checkout.
Neither arm ran a check during the benchmark.

On final-reply time, AgentMesh replied 2,465 ms faster in P1 and 1,420 ms
faster in P2. The baseline replied 98 ms faster in P3. These are delivery
times for complete answers.

## Context size

| Pair | Baseline handoff chars / bytes | AgentMesh handoff chars / bytes | Baseline full prompt chars / bytes | AgentMesh full prompt chars / bytes |
|---|---:|---:|---:|---:|
| P1 | 713 / 713 | 2,398 / 2,410 | 1,104 / 1,104 | 2,789 / 2,801 |
| P2 | 735 / 735 | 2,427 / 2,439 | 1,126 / 1,126 | 2,818 / 2,830 |
| P3 | 698 / 698 | 2,347 / 2,359 | 1,089 / 1,089 | 2,738 / 2,750 |

The shared request and separator contribute 391 characters and bytes to
each full prompt. Handoffs with the packet were 3.30–3.36 times the
baseline handoff size.

## CLI performance

The original Windows run measured `node packages/cli/dist/index.js verify <id>`
on the fixed P1 fixture over 15 repetitions including process startup.
Median wall time was **971 ms**, with **8 of 15** runs below one second and a
range of 846.1–2,756.4 ms. The largest sample occurred on repetition 7.
The [wall-time record](walltime.json) includes all samples and environment details.

## Limits

The three pairs used one fixture shape and one receiver model. Both arms
tied on incorrect carry-forwards, pending preservation, and evidence citation
in all three pairs. P1 and P2 supply examples of a stale unit receipt and the
verifier's prescribed rerun. P3 supplies an example of a missing receipt and
the verifier's request to recapture evidence.
