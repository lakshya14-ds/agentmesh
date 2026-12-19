# Start here

**AgentMesh — Verified Handoffs** is a local tool for developers who switch between AI coding agents mid-task. It checks the evidence behind a handoff against the receiving checkout and gives the next agent a short, actionable resume packet.

**Submission:** ForgeHacks December 2026 · Open Innovation · five build days, Dec 21–25 IST. This is the implementation brief. The application, benchmark results, and integrations are deliverables of the build.

## Copy into the build repository

Copy `AGENTS.md`, `docs/`, and `skills/` into the repository. Use this README as the initial project README or merge it into an existing one. Preserve existing repository guidance and integrate any conflicting instructions with the maintainer before making edits. The canonical filename is `AGENTS.md` (plural). Keep one canonical instruction file and point your other agents to it.

| File | Read it for |
|---|---|
| `AGENTS.md` | Agent behavior, task protocol, merge quality gates |
| `docs/PRODUCT.md` | Problem statement, user journey, scope and competitive case |
| `docs/ARCHITECTURE.md` | Stack, code ownership, data flow, user entry points |
| `docs/VERIFICATION.md` | Schemas, evidence provenance, states and reason codes |
| `docs/CONTRACTS_V1.md` | Shared wire formats, JSON fixtures, CLI defaults and downstream agent handoff |
| `docs/BUILD_PLAN.md` | Five days, owners, prerequisites, task IDs and acceptance gates |
| `docs/TEST_PLAN.md` | Required test cases, CI and benchmark method |
| `docs/DEMO_SUBMISSION.md` | Fixture, 3-minute script, Devpost and release checklist |
| `docs/RELEASE_ROADMAP.md` | Failure playbook, release boundaries, and path to real users |
| `docs/SOURCES.md` | Hackathon rules, competitors and official implementation docs |
| `skills/agentmesh/SKILL.md` | Portable checkpoint, verify and resume workflow |

## Develop locally

Use Node from `.node-version` with Corepack enabled. Corepack selects the workspace's pinned pnpm version.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm smoke
```

The smoke check imports the compiled package, so run it after the build. CI runs the same sequence on Ubuntu and Windows. See [the build log](docs/BUILD_LOG.md) for the starting baseline and pre-event work.

## Generate the Git fixture

Run `pnpm fixture:generate` to create an isolated A/B repository and print its path and full commit IDs. Optionally supply a new destination directory. The fixture leaves B checked out on `main`. A's decision document is unchanged in B, while the limit implementation changed. The fixture's unit check is `node --test src/limit.test.mjs` from the generated repository.

## Replay a captured handoff

Run `pnpm build`, then `pnpm demo:replay`. The replay creates a disposable fixture, captures the actual unit check on A, records the handoff and verifies on B. It prints the checkpoint, check receipt and report. The fixture retains `.agentmesh/muse-notes.md` as a sanitized input for AM-06.

After building, use `node /absolute/path/to/agentmesh/packages/cli/dist/index.js` from the receiving repository. Keep `.agentmesh/` ignored in that repository. Use `init`, configure the explicit named checks in `.agentmesh/checks.json`, then call `check --name <name>`, `checkpoint --input <path>`, and `verify <id>`. The demo configures `unit` with `{"command":"node","args":["--test","src/limit.test.mjs"]}`. Review local check definitions before running them. Verification writes to stdout by default. `--out <path>` creates a new report file at that path.

## Current checkpoint

AM-01 through AM-05 implement the local path from a structured checkpoint to a verified report. The next task is **AM-06**, Gemini extraction of a structured checkpoint draft from approved notes. From the repository root, ask Muse Code to read [the full 19-page build plan](docs/AgentMesh_ForgeHacks_5-Day_Build_Plan.pdf) and [the repository instructions](AGENTS.md) before starting AM-06. For text access, use [the task schedule](docs/BUILD_PLAN.md) and [the architecture guide](docs/ARCHITECTURE.md).
