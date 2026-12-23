# Start here

**AgentMesh — Verified Handoffs** is a local tool for developers who switch between AI coding agents mid-task. It checks the evidence behind a handoff against the receiving checkout and gives the next agent a short, actionable resume packet.

**Submission:** ForgeHacks December 2026 · Open Innovation · five build days, Dec 21–25 IST.

## Quick reviewer path (no API key required)

1. Build and start the local viewer:
   ```sh
   corepack pnpm install --frozen-lockfile
   corepack pnpm -r run build
   corepack pnpm --filter viewer preview
   ```
   Open the printed `http://127.0.0.1` URL in Chrome.
2. Inspect a report using any of three routes:
   - **Bundled sample (synthetic):** click **Load bundled sample** in the viewer to inspect [report.valid.json](packages/contracts/fixtures/v1/report.valid.json) without leaving the browser.
   - **Saved real report (sanitized later-commit example):** click **Import JSON** and choose [P1-report.json](bench/inputs/P1-report.json) (from the [exploratory AM-11 benchmark](bench/AM11_RESULTS.md)).
   - **Fresh replay on your machine:** run `pnpm demo:replay` from the repository root. The output lists both exports under `artifacts`. Import `report.json` in the viewer and open `RESUME.md` in an editor.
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
| [docs/RECONCILIATION_CONTRACT.md](docs/RECONCILIATION_CONTRACT.md) | Reconcile checkpoints and refresh a named check |
| [docs/CONTRIBUTION_RECEIPT_CONTRACT.md](docs/CONTRIBUTION_RECEIPT_CONTRACT.md) | Capture and export contribution receipts |
| [docs/REVIEW_DELTA.md](docs/REVIEW_DELTA.md) | Record a review scope and compare it across commits |
| [docs/DEPENDENCY_RECEIPTS.md](docs/DEPENDENCY_RECEIPTS.md) | Committed dependency comparisons, rationale format, and Windows replay |
| [docs/SAME_TEST_REPLAY.md](docs/SAME_TEST_REPLAY.md) | Pinned test comparison, disposable runner, and Windows replay |
| [docs/KEEP_ONE_UNDO_ONE.md](docs/KEEP_ONE_UNDO_ONE.md) | Preview reversing a selected change in a disposable checkout |
| [docs/MERGE_REHEARSAL.md](docs/MERGE_REHEARSAL.md) | Run a named check on two pinned commits and their trial merge |
| [docs/AGENTMESH_POST_AM14_EXECUTION_PLAN.md](docs/AGENTMESH_POST_AM14_EXECUTION_PLAN.md) | Integration milestones and release acceptance checklist |
| [docs/AM31_VERIFICATION.md](docs/AM31_VERIFICATION.md) | Observed AM-31 checks and remaining release gates |
| [docs/DEMO_SUBMISSION.md](docs/DEMO_SUBMISSION.md) | Fixture, 3-minute script, Devpost and release checklist |
| [docs/AM14_DEMO.md](docs/AM14_DEMO.md) | Demo rehearsal, pitch, architecture, and voiceover |
| [docs/AM01_AM14_AUDIT.md](docs/AM01_AM14_AUDIT.md) | Acceptance evidence, audit fixes, and remaining release gates |
| [docs/RELEASE_ROADMAP.md](docs/RELEASE_ROADMAP.md) | Failure playbook, release boundaries, and path to real users |
| [docs/SOURCES.md](docs/SOURCES.md) | Hackathon rules, competitors and official implementation docs |
| [bench/AM11_RESULTS.md](bench/AM11_RESULTS.md) | Exploratory paired benchmark results (n = 3 pairs) |
| [skills/agentmesh/SKILL.md](skills/agentmesh/SKILL.md) | Portable checkpoint, verify and resume workflow |

## Develop locally

Use Node `24.24.0` from [.node-version](.node-version) with Corepack enabled. Corepack selects pnpm `11.25.0`. On Windows with the user-scoped toolchain outside `%TEMP%`, dot-source it first (system `PATH` Node may be older unless overridden):

```powershell
. "$env:LOCALAPPDATA\Programs\agentmesh-toolchain\activate.ps1"
pnpm exec node --version
```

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

`smoke` and `test:regression` import the compiled package, so run them after `pnpm build`. With no `pnpm` shim on `PATH`, run the workspace build with `corepack pnpm -r run build` and use `corepack pnpm` for the other commands. CI runs the same sequence on Ubuntu and Windows. See [the build log](docs/BUILD_LOG.md) for pre-event history and verification records.

## Generate and replay a handoff

Run `pnpm fixture:generate` to create an isolated A/B repository and print its path and full commit IDs. Optionally supply a new destination directory. A's decision document (`docs/limits.md`) is unchanged in B, while the limit implementation changed. The fixture's unit check is `node --test src/limit.test.mjs`.

Run `pnpm build`, then `pnpm demo:replay` to create a disposable fixture, capture the real passing `unit` check on A, record the checkpoint on A, and verify on B. It writes `.agentmesh/report.json` and `.agentmesh/RESUME.md` and prints both paths. The exports preserve Git status and index bytes.

### Reconcile two handoffs

After `pnpm build`, run `pnpm demo:reconcile` for a zero-key replay with two linked source worktrees. It prints the JSON paths for the pre-merge review, integrated review, failed check on C, and passing check on D. The original stale verdicts and pending work stay visible in the final report. For the commands to reconcile your own checkpoints and run a guarded check, see the [reconciliation CLI guide](docs/RECONCILIATION_CONTRACT.md#reconcile-and-refresh-a-check).

Open the local viewer and import the path printed for `beforeIntegration`, `integratedAfterCheck`, `correctedAfterCheck`, or `independentCheck`. Follow a shared check's source links to inspect the original verdicts. The replay also prints a `comparison` file for the two-verifier baseline. See the [AM-22 observations and release gates](docs/AM22_RESULTS.md).

### Rehearse a merge and run the six feature routes

After `pnpm build`, run the compiled offline replays for AM-27 through AM-30, and use the documented CLI commands in the [AM-25 Contribution Receipts guide](docs/CONTRIBUTION_RECEIPT_CONTRACT.md#shared-cli-surface) and [AM-26 Review Delta guide](docs/REVIEW_DELTA.md#commands):

```sh
node scripts/replay-dependency-receipt.mjs
node scripts/replay-same-test.mjs
node scripts/replay-undo-preview.mjs
node scripts/replay-merge-rehearsal.mjs
```

- **Validated sample outputs:** [v1 report](packages/contracts/fixtures/v1/report.valid.json) · [reconciliation](packages/contracts/fixtures/reconciliation/v1/report.valid.json) · [AM-25 contribution receipt](packages/contracts/fixtures/contribution/v1/receipt.valid.json) · [AM-26 review delta](packages/contracts/fixtures/review-delta/v1/report.valid.json) · [AM-27 dependency receipt](packages/contracts/fixtures/dependency-receipt/v1/receipt.valid.json) · [AM-28 same-test replay](packages/contracts/fixtures/same-test-replay/v1/receipt.valid.json) · [AM-29 undo preview](fixtures/undo-preview-report.valid.json) · [AM-30 merge rehearsal](packages/contracts/fixtures/merge-rehearsal/v1/receipt.valid.json).
- **Supported host routes:** Explicit CLI and exported JSON/Markdown file routes are verified for Codex, Antigravity, and Muse Code; native skill auto-discovery across all hosts is unverified (see [skills/agentmesh/SKILL.md](skills/agentmesh/SKILL.md) and [AM-01–AM-14 audit](docs/AM01_AM14_AUDIT.md)).
- **Documented evaluation data:** [AM-11 paired benchmark](bench/AM11_RESULTS.md) (`n = 3` pairs, exploratory: `3/3` vs `0/3` correct first recommendations, median `2,664 ms` final reply, `0/2` incorrect carry-forwards per pair in both arms; Windows `verify` median `971 ms`, `8/15` runs under `1 s`) and [AM-22 reconciliation comparison](docs/AM22_RESULTS.md) (`1` fixture, `2` sources, `8` claims on commit C: `2 → 1` recommendations, `1/1` invoked, `6/8` open, `0/8` incorrectly resolved, `0` stale-guard invocations at D; [raw JSON](bench/AM22-comparison.json)).
- See the [Merge Rehearsal guide](docs/MERGE_REHEARSAL.md) for the command, receipt and offline seats replay.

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

## Release verification

- **Tested source revision:** `dc92373cc74c8b886019032221703baf799bf989` (integrated on default branch `main`, PR `#1`–`#4` merged; subsequent docs-only commits may advance `main`). Both `CI #22` and `CI #23` passed on Ubuntu and Windows (`30/30` test files, `221/221` tests, `5` smoke, `3` regressions, both core demos).
- **Six-route feature matrix at `dc92373`:** Fresh Windows clone passed `6/6` routes (AM-28: `16/16` executed, `1` POSIX case skipped on `win32`). Dedicated Ubuntu run `51264301768` (`codex/am31-linux-replays-dc92373`) passed `6/6` routes (AM-28: `17/17` incl. POSIX `TEST_INTERRUPTED`) plus PR `#4`'s `9/9` Vitest regressions.
- **Versions & scope:** Annotated tag `v0.1.0-hackathon` remains preserved at `b43f1c6` (`codex/am-13-rc`). Proposed GitHub milestone tag `v0.2.0` targets tested source revision `dc92373` (Option A: all workspace `package.json` versions and emitted `verifierVersion` stay `0.1.0`); tag creation and GitHub Release publication await maintainer approval. AM-16 (MCP) is skipped and the AM-31 demo remains deferred.
- See the [AM-31 verification record](docs/AM31_VERIFICATION.md) for exact SHA-linked evidence and historical runs. The [AM-01 through AM-14 audit](docs/AM01_AM14_AUDIT.md) and [AM-14 demo](docs/AM14_DEMO.md) preserve the earlier evidence.
