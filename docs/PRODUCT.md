# Product and competitive position

## Problem statement

Developers who switch AI coding agents during a task have to reconstruct what was done, what was tested, and which decisions still apply to the receiving checkout. A plausible summary can carry over a test pass from an old commit, omit a known failure, or make unfinished work look complete. AgentMesh makes those claims visible and checks the ones it can against Git and observed check results before the next agent relies on them.

The first users are solo builders and small teams that already use two or more coding agents in one repository. The first use case is handing off a single task across agents or checking out a newer commit during a task. The developer controls the workspace, explicit check runs, and any AI request.

## User journey

1. The outgoing agent writes task notes. The developer saves a checkpoint with the source commit, claims, evidence links and next actions.
2. The receiving agent opens another checkout or a later revision and runs verification. Results show the source and target commits, per-claim status, reason and evidence reference.
3. The receiver opens the Markdown packet or the report viewer. It can carry forward supported facts, rerun a named check with approval, or keep unfinished work pending.
4. After an approved check on a clean checkout, the developer records new evidence and captures a new checkpoint. The old checkpoint stays available for comparison.

## Competitive case

| Documented overlap | Demo implication |
|---|---|
| open-handoff saves Git-enriched checkpoints and reports branch-level freshness [S3]. | Show mixed statuses inside one checkpoint. |
| Agent Handoff checks age, commits, changed files and branch divergence [S4]. | Explain the status of each claim and the evidence behind it. |
| CodeRabbit checks PRs against linked issues and reports review state on the head commit [S5]. | Bring that clarity to the mid-task handoff while the developer is working locally. |
| Google Agent Mesh supports remote agent sessions; Arantic Labs AgentMesh syncs instructions and skills [S6–S7]. | Use a descriptive submission subtitle and demonstrate portability through shared artifacts. |

The differentiation to test is the combination of claim-level evidence, conservative verification and a task-specific resume packet. The competitor review establishes overlap and a positioning hypothesis. Benchmark and pilot evidence will determine its value.

## Scope and build decisions

| Priority | Ship at ForgeHacks | Acceptance signal |
|---|---|---|
| Required | CLI initialization; persisted task checkpoints; lightweight Git/path index | A fresh clone can reproduce capture and verification with the documented commands. |
| Required | Typed evidence, commit-aware status, reason codes and Markdown resume packet | One replay shows a supported claim, stale test pass, pending action and an unverified claim. |
| Required | Gemini extraction and focused resume summary with a structured-input fallback | A live run maps supplied evidence IDs to proposed claims. AI failure leaves the deterministic flow usable. |
| Required | Local JSON report viewer; shared skill; Codex and Antigravity workflows; Muse Code Markdown route | All three agents consume the same report contract. The viewer works with an exported JSON file. |
| Required | Regression fixtures, CI, benchmark, release docs and Devpost package | Judge can follow the replay unaided. Results include method and raw observations. |
| Stretch | Read-only local MCP endpoint | Add only after the release-critical flow passes the fresh-clone smoke test. |

### Roadmap boundaries

**Relay** delivers capture, checkout verification and cross-agent continuation. **Context** delivers a bounded packet with relevant claims, constraints, failed attempts and next actions. The hackathon index is built from referenced paths, Git state and explicit evidence. Local JSON holds the checkpoints and test evidence. Storage migration, repository-wide search and dependency graph enrichment belong to later Context work. **Guard**, **Sync**, **Proof**, and the broader control plane are described in the release roadmap.

### Build roles and runtime

- **Codex** owns the CLI, Git adapter, evidence rules, CI and release gate.
- **Antigravity (Gemini Helium High)** owns the viewer, skill install testing, cross-agent acceptance and demo polish.
- **Meta Muse Code (Muse Spark 1.3)** owns the model adapter, resume packet and evaluation harness. It is also a receiving agent in the demo.
- **Human maintainer** owns scope, checkout selection, model-data approval, merges and Devpost submission.
- **Runtime AI** is Gemini Helium via the official Gemini SDK. It extracts candidates from approved notes and summarizes checked outcomes. Runtime access is checked on Day 1 and is separate from the three build tools [S9–S11].
