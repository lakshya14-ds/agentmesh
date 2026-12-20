# Start here

**AgentMesh — Verified Handoffs** is a local tool for developers who switch between AI coding agents mid-task. It checks the evidence behind a handoff against the receiving checkout and gives the next agent a short, actionable resume packet.

**Submission:** ForgeHacks December 2026 · Open Innovation · five build days, Dec 21–25 IST.

## Quick reviewer path (no API key required)

1. Build and start the local viewer:
   ```sh
   corepack enable
   pnpm install --frozen-lockfile
   pnpm build
   pnpm --filter viewer preview
   ```
   Open the printed `http://127.0.0.1` URL in Chrome.
2. Inspect a report using any of three routes:
   - **Bundled sample (synthetic):** click **Load bundled sample** in the viewer to inspect [report.valid.json](packages/contracts/fixtures/v1/report.valid.json) without leaving the browser.
   - **Saved real report (sanitized later-commit example):** click **Import JSON** and choose [P1-report.json](bench/inputs/P1-report.json) (from the [exploratory AM-11 benchmark](bench/AM11_RESULTS.md)).
   - **Fresh replay on your machine:** in a second terminal at the AgentMesh repository root, run `pnpm demo:replay`. The `artifacts` field lists the full paths for `.agentmesh/report.json` and `.agentmesh/RESUME.md`. Import the JSON in the viewer and open the Markdown packet in your editor.
3. Locate the stale unit-test claim: click **1 Needs Fresh Check** in **Review focus** (or tab to the `TEST_COMMIT_CHANGED` row and press **Enter**). The detail pane explains why the recorded pass belongs to the source commit rather than the receiving commit, displays the receipt ID, and shows the verifier's exact `nextAction` (`Rerun the approved named check on the receiving checkout.`). In [P1-report.json](bench/inputs/P1-report.json), `claim-unit-pass` cites receipt `8eb30109-97d4-4373-91b9-9b37e54d0858`. Press **Escape** or click **Back to results** to return focus to the row.

### Viewer screenshots

![AgentMesh report viewer overview showing the imported P1-report.json header, clean source and receiving checkouts, review focus bar, status filters, and all four claim outcomes: Applicable, Needs Fresh Check, Historical / Pending, and Unverified.](docs/screenshots/viewer-overview.png)
*Overview of the production viewer with the sanitized later-commit report [P1-report.json](bench/inputs/P1-report.json) imported in browser memory (source `e431472c6ab9` → receiving `e3b585a3fc10`, all four outcomes visible).*

![AgentMesh report viewer detail view for claim-unit-pass showing status Needs Fresh Check, reason TEST_COMMIT_CHANGED, plain-English explanation, source versus receiving checkout comparison, supporting receipt ID 8eb30109-97d4-4373-91b9-9b37e54d0858, and the recommended next action on the receiving checkout.](docs/screenshots/viewer-stale-detail.png)
*Stale-claim detail view for `claim-unit-pass` from [P1-report.json](bench/inputs/P1-report.json), showing why the source pass does not carry across commits, the receipt token, and the verifier's recommended rerun.*

## Project files

| File | Read it for |
|---|---|
| [AGENTS.md](AGENTS.md) | Agent behavior, task protocol, merge quality gates |
| [docs/PRODUCT.md](docs/PRODUCT.md) | Problem statement, user journey, scope and competitive case |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack, code ownership, data flow, user entry points |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | Schemas, evidence provenance, states and reason codes |
| [docs/CONTRACTS_V1.md](docs/CONTRACTS_V1.md) | Shared wire formats, JSON fixtures, CLI defaults and downstream agent handoff |
| [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) | Five days, owners, prerequisites, task IDs and acceptance gates |
| [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | Required test cases, CI and benchmark method |
| [docs/DEMO_SUBMISSION.md](docs/DEMO_SUBMISSION.md) | Fixture, 3-minute script, Devpost and release checklist |
| [docs/RELEASE_ROADMAP.md](docs/RELEASE_ROADMAP.md) | Failure playbook, release boundaries, and path to real users |
| [docs/SOURCES.md](docs/SOURCES.md) | Hackathon rules, competitors and official implementation docs |
| [bench/AM11_RESULTS.md](bench/AM11_RESULTS.md) | Exploratory paired benchmark results (n = 3 pairs) |
| [skills/agentmesh/SKILL.md](skills/agentmesh/SKILL.md) | Portable checkpoint, verify and resume workflow |

## Develop locally

Use Node from [.node-version](.node-version) with Corepack enabled. Corepack selects the workspace's pinned pnpm version.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm smoke
pnpm test:regression
```

`smoke` and `test:regression` import the compiled package, so run them after `pnpm build`. If `pnpm` is not shimmed on `PATH`, prefix commands with `corepack` (for example `corepack pnpm --filter viewer preview`). CI runs the same sequence on Ubuntu and Windows. See [the build log](docs/BUILD_LOG.md) for pre-event history and verification records.

## Generate and replay a handoff

Run `pnpm fixture:generate` to create an isolated A/B repository and print its path and full commit IDs. Optionally supply a new destination directory. A's decision document (`docs/limits.md`) is unchanged in B, while the limit implementation changed. The fixture's unit check is `node --test src/limit.test.mjs`.

Run `pnpm build`, then `pnpm demo:replay` to create a disposable fixture, capture the real passing `unit` check on A, record the checkpoint on A, and verify on B. The zero-key replay writes `.agentmesh/report.json` for the viewer and `.agentmesh/RESUME.md` for the receiving agent. Its output includes both paths under `artifacts`. Verification and packet export leave the fixture's Git status and index bytes unchanged.

### Export a resume packet (including budget spillover)

When a resume packet exceeds its 8,192-byte Markdown budget, `resume <id>` exits with code `2` and asks for `--report-out` so omitted entries keep a real full-report reference. Run the commands from the receiving fixture repository. Create both output directories before exporting, and replace the two placeholders with the absolute path to the AgentMesh checkout and the checkpoint ID from the replay you want to resume.

**PowerShell**

```powershell
New-Item -ItemType Directory -Force -Path ".agentmesh/packet folder", ".agentmesh/report folder #1" | Out-Null
node "<path-to-agentmesh>/packages/cli/dist/index.js" resume "<checkpoint-id>" --out ".agentmesh/packet folder/resume packet.md" --report-out ".agentmesh/report folder #1/overflow report #1.json"
```

**Bash**

```sh
mkdir -p ".agentmesh/packet folder" ".agentmesh/report folder #1"
node "<path-to-agentmesh>/packages/cli/dist/index.js" resume "<checkpoint-id>" \
  --out ".agentmesh/packet folder/resume packet.md" \
  --report-out ".agentmesh/report folder #1/overflow report #1.json"
```

The CLI creates new output files, preserving any files already at those paths. Choose unused filenames for a second export.

When spillover occurs:

1. The CLI writes the validated full v1 JSON report to the `--report-out` path and prints omission counts in the Markdown packet.
2. The packet ends with an **Open the full JSON report** relative link (spaces and `#` are percent-encoded, e.g. `../report%20folder%20%231/overflow%20report%20%231.json`).
3. If your Markdown viewer suppresses local relative links, navigate directly to the path you passed to `--report-out`.
4. From the AgentMesh repository root, start the viewer with `pnpm --filter viewer preview`. Click **Import JSON** and select the generated `.json` file from the receiving fixture repository. The browser reads only the file you select, keeps it in browser memory (max 2 MB), validates it against `@agentmesh/contracts`, and makes no external network requests. Markdown packets are separate handoff artifacts.

## Open the local report viewer

- **Development server:** `pnpm --filter viewer dev`
- **Production preview (after `pnpm build`):** `pnpm --filter viewer preview`

Both bind to `127.0.0.1` and serve bundled local assets only.

## Current checkpoint

This release candidate includes AM-01 through AM-12: strict v1 contracts, Git snapshot adapter and A/B fixture, atomic persistence and named-check runner, deterministic verifier, optional Gemini extraction/ranking with offline fallback, bounded Markdown resume compiler with spillover export, local offline report viewer with usability pass and Chrome screenshots, cross-host AM-09 acceptance (Codex, Antigravity, Muse Code), deterministic CI regression suite, and the exploratory AM-11 paired benchmark (3/3 correct first recommendations vs 0/3 for plain Markdown; 0/2 incorrect carry-forwards in both arms; see [bench/AM11_RESULTS.md](bench/AM11_RESULTS.md)).

AM-13 verifies this candidate from a clean clone before tagging. The maintainer owns the release decision. See the [AM-13 gate](docs/BUILD_PLAN.md#dec-25--day-5--make-it-reproducible).
