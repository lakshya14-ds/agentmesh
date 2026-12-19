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

## Current checkpoint

AM-01 established the workspace, AM-02 defined the v1 contracts, and AM-03 added the Git snapshot adapter and reproducible A/B fixture. The next task is **AM-04**, covering local persistence, structured checkpoint capture, and the named-check runner. Start with `AGENTS.md`, `docs/BUILD_PLAN.md` and `docs/CONTRACTS_V1.md`.

For the judge path, the build will expose `pnpm demo:replay` to generate a temporary Git fixture, run the local verifier and export both reports. The README should document the resulting paths and `pnpm --filter viewer dev` for opening the report. The five-day estimate assumes one human maintainer with approximately six focused hours per day and three coding assistants. All planned commands, targets and sample paths in this brief refer to the planned implementation.
