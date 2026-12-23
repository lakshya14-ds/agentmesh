# AgentMesh — Verified Handoffs

**A local-first handoff verifier for AI coding agents.**

When you switch coding agents mid-task—or move to a newer commit, linked worktree, or branch—AgentMesh checks every claim in the handoff against actual Git state and locally observed test receipts. Instead of trusting a plausible summary, the next agent receives typed statuses, stable reason codes, a bounded Markdown resume packet, and an offline visual report.

- **Local-first & offline by default:** No backend server, no database, and no API key required for deterministic verification, replays, or the report viewer.
- **Deterministic verdicts:** Model outputs, chat notes, and imported text are untrusted input. Only the deterministic verifier assigns claim status from accepted Git state and local check receipts.
- **Safe execution boundaries:** Git runs with argument arrays inside the explicitly selected repository. AgentMesh never executes commands embedded inside a handoff; checks run only when an operator explicitly invokes a named entry from `.agentmesh/checks.json`.
- **Cross-platform:** Tested on Ubuntu and Windows with Node `24.24.0` and pnpm `11.25.0`.

---

## Contents

- [The Problem](#the-problem)
- [The Solution](#the-solution)
- [How It Works](#how-it-works)
- [Features](#features)
- [Quick Start (No API Key Required)](#quick-start-no-api-key-required)
- [Viewer Screenshots](#viewer-screenshots)
- [CLI Reference](#cli-reference)
- [Optional Gemini Integration](#optional-gemini-integration)
- [Verification Semantics](#verification-semantics)
- [Local State Layout](#local-state-layout)
- [Architecture & Repository Layout](#architecture--repository-layout)
- [Evaluation & Benchmarks](#evaluation--benchmarks)
- [Development & Verification Status](#development--verification-status)
- [Current Scope & Limitations](#current-scope--limitations)
- [Documentation Index](#documentation-index)

---

## The Problem

Developers and small teams using two or more AI coding agents in the same repository regularly lose accuracy at the handoff boundary. When one agent stops and another picks up the task—often after new commits, a rebase, a dirty working tree, or parallel branch edits—a plain-text summary can silently:

- **Carry forward stale test passes** that actually ran on an earlier commit, a dirty checkout, or a different check configuration.
- **Hide unfinished work or known failures**, making partial progress look complete.
- **Blur who changed what** across multi-agent sessions, reviews, dependency edits, and check runs.
- **Obscure integration risk** when two branches pass independently yet fail once combined—even without a textual merge conflict.
- **Waste context and operator effort** forcing the receiving agent (and developer) to re-verify facts from scratch instead of inspecting the specific stale or missing claim.

## The Solution

AgentMesh replaces prose-only handoffs with **evidence-backed, commit-aware verification** tailored for solo builders and small engineering teams:

1. **Typed checkpoints & immutable receipts:** Record the task goal, source commit, claims, constraints, failed attempts, next actions, and links to locally observed file and test evidence.
2. **Pure deterministic verification:** Compare the checkpoint against the receiving Git checkout and emit strict, schema-validated JSON (`schemaVersion: 1`) with four statuses (`Applicable`, `Needs Fresh Check`, `Historical / Pending`, `Unverified`) and 16 stable reason codes.
3. **Bounded Markdown resume packet:** Compile verified results into an 8,192-byte Markdown packet (`RESUME.md`) so the receiving agent can act immediately without drowning in context—with mandatory `--report-out` full-report linking if entries spill over budget.
4. **Offline local report viewer:** Inspect standard verification reports, reconciliation reports, and contribution receipts in browser memory on `127.0.0.1` with strict CSP, keyboard navigation, and zero external requests.
5. **End-to-end multi-agent workflow tools:** Reconcile two handoffs across linked worktrees, attribute contributions, track review scope drift, compare dependency declarations, replay one pinned test artifact across revisions, preview reversing a single-parent commit, and rehearse a two-branch merge in disposable local checkouts.

---

## How It Works

```mermaid
flowchart LR
  A["Approved Notes (optional)"] -. "GEMINI_API_KEY only" .-> B["Gemini Draft Extractor"]
  B -. "Candidate JSON + known evidence IDs" .-> C["Checkpoint (JSON)"]
  D["Structured Input"] --> C
  C --> E["Deterministic Verifier (@agentmesh/core)"]
  F["Git State & Local Check Receipts"] --> E
  E --> G["Validated JSON Report (schemaVersion: 1)"]
  G --> H["Resume Packet (RESUME.md, <= 8 KiB)"]
  G --> I["Offline Report Viewer (apps/viewer)"]
```

- **Dashed path (optional AI):** Sends only operator-approved notes (max `32 KiB`) and a minimal catalog of recognized local evidence IDs (max `64` entries) to Gemini. Raw file contents, test logs, absolute paths, credentials, and environment values are never sent. Any malformed output or fabricated evidence ID is rejected.
- **Solid path (always offline):** Git snapshots and locally observed receipts drive every verdict. If Gemini is unconfigured, times out, or fails, the deterministic structured-input workflow continues uninterrupted.
- **Single source of truth:** `@agentmesh/contracts` defines the strict Zod schemas consumed by the CLI, core verifier, AI adapter, and viewer.

### Trust & Safety Boundaries

- **Untrusted inputs:** Model outputs, chat notes, and imported artifacts may propose claims or summaries, never assign claim status. Pasted logs or commit messages do not count as proof of a passing test.
- **Trusted check execution:** `agentmesh check` and `agentmesh contribution run-check` run only named entries declared in the repository's `.agentmesh/checks.json`, invoked explicitly by the operator with argument arrays and pre/post Git snapshots. If the checkout changes mid-run or starts/ends dirty, the receipt cannot prove a clean pass.
- **Source checkout preservation:** `verify`, `resume`, `reconcile`, `review-delta compare`, `dependency-receipt`, `same-test-replay`, `undo-preview`, and `merge-rehearsal` leave the selected repository's `HEAD`, index, and working tree intact. Temporary operations for replay, reversal preview, and merge rehearsal run in isolated disposable checkouts via `@agentmesh/cli/disposable-git`.
- **Safe exports:** File outputs refuse to overwrite existing paths (`wx` semantics, mode `0600` where supported) and protect Git metadata and `.agentmesh/` from accidental replacement.

---

## Features

### Core handoff verification
- **Checkpoint & verify (`init`, `checkpoint`, `check`, `verify`):** Capture structured task state, record real named-check runs with configuration fingerprints, and verify claims against any receiving checkout.
- **Focused resume packet (`resume`):** Produce a concise, prioritized Markdown packet (`RESUME_BUDGET_BYTES = 8192`) separating **Carry forward**, **Recheck**, **Pending / historical**, and **Evidence gaps**. Optional `--ai` only suggests prioritization; status, reason, and commit fields always come from the verified record.

### Multi-agent reconciliation
- **Two-checkpoint reconciliation (`reconcile`):** Verify two checkpoints (including from linked worktrees sharing one Git common directory) against one receiving snapshot. Eligible stale check rows sharing the same receiving commit, check name, and configuration fingerprint collapse into **one** rerun group while preserving source links, missing evidence, dirty state, and unrelated pending work. Unrelated clones are rejected before source state is opened.
- **Guarded check runs (`--expect-head`, `--expect-config`):** Refuse to start a child process or write a receipt if the receiving checkout commit or check definition no longer matches the pinned expectation.

### Six workflow verification commands
| Feature | Command | What it verifies |
|---|---|---|
| **Contribution Receipts** | `agentmesh contribution ...` | Tracks a task session with explicit tool labels and roles (`implement`, `review`, `check-run`), Git-confirmed edit ranges, `Unknown` attribution when ownership is dirty/mixed/unscoped, bound check-run receipts, and append-only non-overwriting JSON + Markdown exports. |
| **Review Delta** | `agentmesh review-delta ...` | Saves a human review marker pinned to a commit and literal repo-relative paths. Comparing at a later revision reports unchanged, changed, and removed reviewed paths, new paths outside review scope, and stale linked check verdicts (plus explicit diagnostics for divergence or missing history). |
| **Dependency Receipts** | `agentmesh dependency-receipt` | Compares direct `dependencies` and `devDependencies` across committed `package.json` manifests (additions, removals, version updates, section moves), detects lockfile-only and metadata-only updates, links optional contributor rationales to local implementation records, and preserves partial receipts when rationales cannot be verified. |
| **Same-Test Replay** | `agentmesh same-test-replay` | Runs one maintainer-selected test artifact with identical bytes and configuration on two pinned commits inside disposable checkouts. Classifies expected `fail → pass`, `pass → pass`, `fail → fail`, or `inconclusive` (missing test, timeout, setup error, or interrupted child), keeping comparison receipts distinct from ordinary checkout verdicts. |
| **Keep One, Undo One** | `agentmesh undo-preview` | Previews reversing one recorded single-parent commit in a disposable checkout while preserving adjacent changes. Handles raw commit headers and Latin-1 patch bytes safely, pins `LC_ALL=C` for locale-independent empty-reversal detection, maps oversized patches (`> 4 MiB`) to `PATCH_OVERSIZED`, and emits either a validated patch or conflict paths. |
| **Merge Rehearsal** | `agentmesh merge-rehearsal` | Runs an explicitly configured named check on two pinned commits and their disposable `--no-ff` trial merge before integrating branches. Detects both behavioral regressions (A passes, B passes, combined fails with no textual conflict) and textual conflicts (zero combined invocations), recording exact synthetic SHAs, parents, and trees. |

### Local offline report viewer (`apps/viewer`)
- Loads **three strict v1 report formats** in browser memory (max `2 MiB`): standard **Verify Reports**, **Reconciliation Reports**, and **Contribution Receipts** (and reports a clear diagnostic for CLI-only report kinds).
- Bundled strict CSP (`default-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self';`), no backend server, no outbound requests, and Zod validation configured in `jitless` mode.
- Full keyboard navigation, live filter announcements, responsive narrow-viewport layout, and a one-click **Load bundled sample** option.

### Portable agent skill & host routes
- [skills/agentmesh/SKILL.md](skills/agentmesh/SKILL.md) documents a portable capture, verify, and resume workflow compatible with agents that read local instruction files.
- **Verified host routes:** Explicit CLI invocations and exported JSON/Markdown file routes have been verified with **Codex**, **Antigravity**, and **Muse Code**. Native automatic skill discovery across all host tools is not yet verified.

---

## Quick Start (No API Key Required)

### Prerequisites
- **Git** installed and available on `PATH`
- **Node.js `24.24.0`** (pinned in [.node-version](.node-version); `engines.node` requires `24.x`)
- **pnpm `11.25.0`** via Corepack (pinned in `packageManager` in [package.json](package.json))

### 1. Install and build

```sh
corepack enable
corepack pnpm install --frozen-lockfile
corepack pnpm -r run build
```

*(If a `pnpm` shim is already on your `PATH`, you can run `pnpm install --frozen-lockfile` and `pnpm build` directly.)*

On Windows, if your default system `PATH` points to an older Node binary, activate your user-scoped Node `24.24.0` + pnpm `11.25.0` environment first and confirm:

```powershell
pnpm exec node --version   # should print v24.24.0
```

### 2. Run the zero-key handoff replay

```sh
pnpm demo:replay
```

This creates a disposable A/B fixture repository (where `docs/limits.md` stays unchanged while `src/limit.mjs` changes), runs a real `unit` check (`node --test src/limit.test.mjs`) on commit A, captures checkpoint A, verifies against commit B, and prints the paths to `.agentmesh/report.json` and `.agentmesh/RESUME.md`.

### 3. Open the local report viewer

```sh
# Production preview (after build) — binds to http://127.0.0.1:4173
pnpm --filter viewer preview

# Or development server — binds to http://127.0.0.1:5173
pnpm --filter viewer dev
```

Open the printed `http://127.0.0.1` URL in your browser and inspect a report via any of three routes:
- **Bundled synthetic sample:** Click **Load bundled sample** to load [report.valid.json](packages/contracts/fixtures/v1/report.valid.json).
- **Saved sanitized real report:** Click **Import JSON** and select [P1-report.json](bench/inputs/P1-report.json).
- **Fresh local replay:** Click **Import JSON** and select the `report.json` printed by `pnpm demo:replay`.

To inspect a stale claim in [P1-report.json](bench/inputs/P1-report.json), click **1 Needs Fresh Check** (or tab to the `TEST_COMMIT_CHANGED` row and press **Enter**). The detail pane explains why receipt `8eb30109-97d4-4373-91b9-9b37e54d0858` belongs to source commit `e431472c6ab9` rather than receiving commit `e3b585a3fc10` and shows the verifier's exact `nextAction` (`Rerun the approved named check on the receiving checkout.`). Press **Escape** or click **Back to results** to restore focus.

### 4. Run the offline multi-feature replays

After building, run the remaining self-contained zero-key replay scripts:

```sh
pnpm fixture:generate                      # Create an isolated A/B fixture repo
pnpm demo:reconcile                        # Two linked worktrees, C failure, stale guard refusal, D pass
node scripts/replay-dependency-receipt.mjs # Manifest deltas, lockfile/metadata-only, partial receipts
node scripts/replay-same-test.mjs          # Identical-test replay (POSIX interrupted case skipped on win32)
node scripts/replay-undo-preview.mjs       # Reversal preview, conflicts, Latin-1 headers and patches
node scripts/replay-merge-rehearsal.mjs    # A/B pass + combined fail, textual conflict, A/B/combined pass
```

For step-by-step commands on your own repository for Contribution Receipts and Review Delta, see [docs/CONTRIBUTION_RECEIPT_CONTRACT.md](docs/CONTRIBUTION_RECEIPT_CONTRACT.md#shared-cli-surface) and [docs/REVIEW_DELTA.md](docs/REVIEW_DELTA.md#commands).

Validated sample JSON artifacts checked into the repo:
[v1 report](packages/contracts/fixtures/v1/report.valid.json) · [reconciliation](packages/contracts/fixtures/reconciliation/v1/report.valid.json) · [contribution receipt](packages/contracts/fixtures/contribution/v1/receipt.valid.json) · [review delta](packages/contracts/fixtures/review-delta/v1/report.valid.json) · [dependency receipt](packages/contracts/fixtures/dependency-receipt/v1/receipt.valid.json) · [same-test replay](packages/contracts/fixtures/same-test-replay/v1/receipt.valid.json) · [undo preview](fixtures/undo-preview-report.valid.json) · [merge rehearsal](packages/contracts/fixtures/merge-rehearsal/v1/receipt.valid.json).

---

## Viewer Screenshots

![AgentMesh report viewer overview showing the imported P1-report.json header, clean source and receiving checkouts, review focus bar, status filters, and all four claim outcomes: Applicable, Needs Fresh Check, Historical / Pending, and Unverified.](docs/screenshots/viewer-overview.png)
*Report viewer overview with [P1-report.json](bench/inputs/P1-report.json) loaded in browser memory (source `e431472c6ab9` → receiving `e3b585a3fc10`, all four claim statuses visible).*

![AgentMesh report viewer detail view for claim-unit-pass showing status Needs Fresh Check, reason TEST_COMMIT_CHANGED, plain-English explanation, source versus receiving checkout comparison, supporting receipt ID 8eb30109-97d4-4373-91b9-9b37e54d0858, and the recommended next action on the receiving checkout.](docs/screenshots/viewer-stale-detail.png)
*Stale-claim detail view for `claim-unit-pass` in [P1-report.json](bench/inputs/P1-report.json), showing why the earlier pass does not transfer across commits, its receipt ID, and the recommended rerun.*

---

## CLI Reference

After building, run the CLI via `node <path-to-agentmesh>/packages/cli/dist/index.js` (or the workspace bin `agentmesh`) from inside the target Git repository.

### Core & reconciliation commands

| Command | Purpose |
|---|---|
| `agentmesh init` | Create ignored `.agentmesh/` state (`metadata.json`, `checks.json`, `checkpoints/`, `evidence/`, `logs/`). Preserves existing state. |
| `agentmesh check --name <name> [--expect-head <commit>] [--expect-config <fingerprint>]` | Execute a named check from `.agentmesh/checks.json` with argument arrays and pre/post Git snapshots. Optional guards refuse to run when HEAD or config diverges. |
| `agentmesh checkpoint --input <path>` | Validate a structured v1 checkpoint draft (offline route), enrich it with the Git baseline, and print its ID. |
| `agentmesh checkpoint --notes <path> --ai` | Submit operator-approved notes (max `32 KiB`) to Gemini for draft claim extraction using recognized local evidence IDs. |
| `agentmesh verify <id> [--out <path>]` | Verify checkpoint `<id>` against the receiving checkout and emit validated JSON to stdout or a new file. |
| `agentmesh resume <id> [--out <path>] [--report-out <path>] [--ai]` | Compile the bounded `RESUME.md` packet (max `8,192` bytes). `--report-out` is required if entries spill over budget. `--ai` is optional prioritization with deterministic fallback. |
| `agentmesh reconcile <leftId> <rightId> [--left-worktree <path>] [--right-worktree <path>] [--receipt <id>] [--out <path>]` | Verify two checkpoints (optionally in linked worktrees sharing one Git common directory) against the receiving checkout and group duplicate check recommendations. |

### Workflow verification commands

| Command | Purpose |
|---|---|
| `agentmesh contribution begin --task <id> --title <title> --goal <goal>` | Start a local contribution session. |
| `agentmesh contribution record-edit --task <id> --tool <label> --role implement --base <commit> --head <commit> [--paths <path...>] [--single-writer]` | Record a Git-confirmed edit range with explicit tool attribution (or `Unknown` when unverifiable). |
| `agentmesh contribution record-review --task <id> --tool <label> --role review --at <commit> --action <action>` | Record a declared review action pinned to a commit. |
| `agentmesh contribution run-check --task <id> --tool <label> --role check-run --name <name> [--expect-head <commit>] [--expect-config <fingerprint>]` | Run a named check and bind its receipt to the task session. |
| `agentmesh contribution export --task <id> --out <path> --md-out <path> [--checkpoint <id...>]` | Export append-only JSON and Markdown contribution receipts without overwriting prior files. |
| `agentmesh review-delta mark --task <id> --at <sha> --reviewer <label> --paths <path...> [--checkpoint <id>]` | Save a review scope marker pinned to a commit and literal repo-relative paths. |
| `agentmesh review-delta compare <marker-id> [--out <json-path>]` | Compare the reviewed scope against the current checkout (unchanged/changed/removed paths, new paths outside scope, linked check freshness). |
| `agentmesh dependency-receipt --task <id> --base <sha> --head <sha> [--rationale <json-path>] [--out <json-path>]` | Compare direct `dependencies` / `devDependencies` across committed `package.json` manifests with optional rationale attribution. |
| `agentmesh same-test-replay --base <sha> --head <sha> --test-at <sha> --test-path <path> --name <named-check> --expect-failure <test-id> [--out <json-path>]` | Replay one pinned test artifact on two commits inside disposable checkouts. |
| `agentmesh undo-preview --task <id> --record <id> --commit <full-sha> --target <full-sha> [--out <json-path>] [--patch-out <patch-path>]` | Preview reversing one single-parent commit in a disposable checkout and emit a validated patch or conflict paths. |
| `agentmesh merge-rehearsal --left <full-sha> --right <full-sha> --name <named-check> [--out <json-path>]` | Run a named check on two pinned commits and their disposable `--no-ff` trial merge. |

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Command succeeded and emitted a valid report/packet (even when claims are stale, pending, or unverified). |
| `2` | Usage, schema validation, guard, budget-spillover (without `--report-out`), oversized-input, or missing-API-key error. |
| `3` | Incomplete Git inspection, I/O failure (including refusing to overwrite an existing `--out` path), or AI extraction runtime failure. |
| *Check exit code* | For `check` and `contribution run-check`, returns the observed child process exit code (or `3` if null, such as on interruption or timeout). |

### Handling resume budget spillover (`8,192` bytes)

When a packet exceeds `8,192` bytes, `resume <id>` exits with code `2` and asks for `--report-out` so omitted entries keep a real relative link to the full validated JSON report. Run from the receiving repository with unused output filenames:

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

Spillover packets include omission counts and a percent-encoded relative link (for example `../report%20folder%20%231/overflow%20report%20%231.json`). You can import that JSON file directly in the local report viewer.

---

## Optional Gemini Integration

AI extraction and resume prioritization use `@google/genai` with default model `gemini-helium`:

- **Environment variable:** `GEMINI_API_KEY` (read at call time, never logged).
- **Provider modes recorded in reports:** `"none"`, `"gemini"`, or `"fallback"`.
- **Hard request bounds:** `15,000 ms` deadline, max `2` attempts (initial request + at most one transient retry), max `32 KiB` approved notes, max `64` catalog entries.
- **Data minimization:** Sends only approved notes and minimal catalog entries (`id`, `kind`, and repo-relative `path` or `namedCheck`). File contents, receipts, logs, absolute paths, credentials, and environment values are never transmitted.
- **Failure handling:** If `GEMINI_API_KEY` is missing or the call fails during `checkpoint --notes --ai`, no checkpoint is written and stderr prints the offline recovery route (`agentmesh checkpoint --input <file>`). During `resume --ai`, failure falls back to the deterministic local packet and records `"fallback"`.

---

## Verification Semantics

Every checkpoint claim uses one of four authoring kinds (`file-unchanged`, `test-passed`, `workflow` with state `pending` or `historical`, or `assertion`). The verifier assigns one of four statuses and 16 stable reason codes defined in [packages/contracts/src/report.ts](packages/contracts/src/report.ts):

| Status | Reason code | Meaning |
|---|---|---|
| **Applicable** (`applicable`) | `FILE_UNCHANGED` | Tracked file was clean at source and keeps the same blob/mode and clean state at target (or descendant). |
| **Applicable** (`applicable`) | `TEST_PASS_MATCHED` | Locally observed passing receipt matches the current clean `HEAD` and named-check config fingerprint. |
| **Needs Fresh Check** (`needs-fresh-check`) | `TARGET_NOT_DESCENDANT` | Source commit exists, but receiving `HEAD` is older or divergent. |
| **Needs Fresh Check** (`needs-fresh-check`) | `PATH_CHANGED` | Previously evidenced file was edited, renamed, deleted, or modified locally at the original path. |
| **Needs Fresh Check** (`needs-fresh-check`) | `TEST_COMMIT_CHANGED` | Matching local receipt exists, but receiving `HEAD` differs from the tested commit. |
| **Needs Fresh Check** (`needs-fresh-check`) | `CHECKOUT_DIRTY` | Receiving checkout (or recorded check run) is dirty, so it cannot prove a clean pass. |
| **Needs Fresh Check** (`needs-fresh-check`) | `CHECK_CONFIG_CHANGED` | Named-check definition fingerprint changed relative to the recorded receipt. |
| **Historical / Pending** (`historical-pending`) | `DECLARED_PENDING` | Author-declared unfinished task; never auto-promoted to completed. |
| **Historical / Pending** (`historical-pending`) | `HISTORY_ONLY` | Author-declared prior event or failed attempt kept as context. |
| **Unverified** (`unverified`) | `EVIDENCE_MISSING` | Referenced evidence record is absent. |
| **Unverified** (`unverified`) | `EVIDENCE_UNSUPPORTED` | Evidence record uses an unsupported version/format or lacks local provenance. |
| **Unverified** (`unverified`) | `EVIDENCE_MISMATCH` | Evidence record does not match the claim kind or target expectation. |
| **Unverified** (`unverified`) | `SOURCE_UNAVAILABLE` | Source commit object is missing in the receiving repository (e.g., shallow clone). |
| **Unverified** (`unverified`) | `INSPECTION_FAILED` | Git snapshot or comparison could not be completed reliably. |
| **Unverified** (`unverified`) | `NO_VALID_PASS` | Referenced run exited nonzero, timed out, or was interrupted. |
| **Unverified** (`unverified`) | `SNAPSHOT_CHANGED` | Checkout state changed mid-run while executing the named check. |

---

## Local State Layout

`agentmesh init` requires `.agentmesh/` to be ignored by Git and untracked so local state and raw logs stay out of commits:

```text
.agentmesh/
├── metadata.json                # Schema version metadata (schemaVersion: 1)
├── checks.json                  # Trusted named-check definitions (argument arrays)
├── checkpoints/                 # Immutable checkpoint JSON records (<id>.json)
├── evidence/                    # Immutable file & test-run evidence receipts (<id>.json)
├── logs/                        # Bounded local check output logs (<id>.txt)
├── review-markers/              # Pinned review-delta scope markers (<id>.json)
└── contribution-check-bindings/ # Receipt-to-session bindings for contribution tasks
```

All JSON records are validated at the boundary and written atomically via temp file + rename. Readers ignore temporary files.

---

## Architecture & Repository Layout

```text
.
├── apps/
│   └── viewer/          # Offline React 19 + Vite 8 + Tailwind v4 report viewer (127.0.0.1, 2 MiB cap)
├── packages/
│   ├── contracts/       # @agentmesh/contracts — strict Zod v4 schemas, enums, reason codes, golden fixtures
│   ├── core/            # @agentmesh/core — pure verifier, reconciliation grouping, dependency deltas (no I/O)
│   ├── cli/             # @agentmesh/cli — Git adapter, disposable-git helper, local store, runner, CLI commands
│   └── ai/              # @agentmesh/ai — Gemini adapter, bounded extraction, resume packet renderer
├── skills/
│   └── agentmesh/       # Portable SKILL.md workflow instructions
├── fixtures/            # Deterministic demo/test fixture generators (A/B, reconciliation, replay, undo)
├── scripts/             # Smoke, regression, and zero-key replay scripts
├── bench/               # Exploratory paired benchmark harness, inputs, raw results, wall-time data
└── docs/                # Contracts, feature guides, architecture, verification records, screenshots
```

### Root workspace scripts

| Script | What it runs |
|---|---|
| `pnpm lint` | `eslint . --max-warnings 0` |
| `pnpm typecheck` | TypeScript checks across root workspace, viewer source, and viewer tests |
| `pnpm test` | Vitest suite across contracts, core, AI, CLI, and viewer |
| `pnpm build` | Builds all TypeScript packages and the Vite viewer bundle (`pnpm -r run build`) |
| `pnpm smoke` | Compiled consumer, Git adapter, Day 2 capture, missing-key Gemini recovery, and resume spillover checks |
| `pnpm test:regression` | Shallow checkout, spaced-path named check + config invalidation, and unrelated-dirt preservation |
| `pnpm fixture:generate` | Generates an isolated A/B fixture repository |
| `pnpm demo:replay` | Runs the end-to-end zero-key A → B handoff replay |
| `pnpm demo:reconcile` | Runs the two-worktree reconciliation, C failure, stale guard refusal, and D pass replay |

---

## Evaluation & Benchmarks

Measured results are small-sample and explicitly bounded—no claim of general productivity lift is made beyond the documented observations:

- **Exploratory paired resume benchmark** ([bench/AM11_RESULTS.md](bench/AM11_RESULTS.md), `n = 3` pairs using `gemini-helium`, `temperature=0`, `thinkingBudget=0`): AgentMesh produced `3/3` correct first recommendations (median final reply `2,664 ms`) versus `0/3` for plain Markdown baseline; both arms tied at `0/2` incorrect carry-forwards per pair, pending-work preservation, and evidence citation. Context size with the packet was `3.30–3.36×` the baseline handoff. Windows CLI `verify` wall time including startup (15 runs on P1) had median **`971 ms`** (`8/15` `< 1 s`, range `846.1–2,756.4 ms`, [walltime.json](bench/walltime.json)).
- **Reconciliation observation** ([docs/AM22_RESULTS.md](docs/AM22_RESULTS.md), `1` seats fixture, `2` sources, `8` claims on commit C): Consolidated `2 → 1` displayed rerun recommendations/groups, `1/1` approved invocations observed, `6/8` rows kept open after the real C failure, `0/8` incorrectly resolved, and `0` stale-guard invocations when attempting the C-specific action at D ([AM22-comparison.json](bench/AM22-comparison.json)).

---

## Development & Verification Status

Run the full local gate (with `pnpm build` before `smoke` and `test:regression`; default CI runs completely offline from model providers):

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

- **Latest release tag:** `v0.2.0` points to tested source commit `dc92373cc74c8b886019032221703baf799bf989` (tree `c1cc7f1370e04a32fccfb4cec780d4eaa0bd6626`). All six workspace `package.json` manifests and emitted `verifierVersion` remain at `0.1.0`.
- **Hosted CI (Ubuntu & Windows, Node `24.24.0`, pnpm `11.25.0`):** `CI #22`, `CI #23`, and `CI #28` (at `dc92373`) and `CI #27` (on `main` after docs-only PR `#5`, `ee2da8da9895299a51784703f3fb43a2ebeb6b40`) all passed: `30/30` test files, `221/221` tests, `5/5` smoke checks, `3/3` regression scenarios, `demo:replay`, and `demo:reconcile` (`receivingInvocations: 2`, `staleGuardInvocations: 0`).
- **Six-route feature matrix at `dc92373`:**
  - **Windows** (clean clone): `6/6` routes passed (`same-test-replay`: `16/16` executed cases passed, `1` POSIX-only interruption case explicitly skipped on `win32`).
  - **Linux** (Ubuntu workflow run [`51264301768`](https://github.com/lakshya14-ds/agentmesh/actions/runs/51264301768) on dedicated verification branch `codex/am31-linux-replays-dc92373`): `6/6` routes passed (`same-test-replay`: `17/17` passed including `TEST_INTERRUPTED`, process `{ status: "interrupted", exitCode: null }`, verdict `inconclusive`, cleanup `removed`/`removed`) plus `9/9` follow-up Vitest regression tests.
- Full SHA-linked evidence is recorded in [docs/AM31_VERIFICATION.md](docs/AM31_VERIFICATION.md).

---

## Current Scope & Limitations

- **Trusted local repository model:** AgentMesh assumes a trusted local checkout and operator. It does not provide remote attestation, multi-tenant access control, hosted storage, or centralized CI enforcement.
- **Not included in this release:** No MCP server (`packages/mcp` is absent), no database/SQLite search index, no cloud sync service, and no pull-request bot integration.
- **Host skill discovery:** Explicit CLI and exported JSON/Markdown file routes are verified across Codex, Antigravity, and Muse Code; native automatic skill discovery across all host tools remains unverified.
- **Windows POSIX interruption test:** The synthetic child `SIGKILL` interruption case in `scripts/replay-same-test.mjs` is skipped by platform guard on `win32` and exercised on Linux.
- **Strict v1 `report.json` shape:** `test-passed` result rows reference receipt IDs and reason codes without a dedicated `namedCheck` field on the row itself.
- **Windows global Node PATH:** Ensure your shell resolves Node `24.24.0` (e.g., via Corepack/toolchain activation) if your machine-wide `PATH` carries an older Node 24 minor version.

---

## Documentation Index

| Document | Contents |
|---|---|
| [AGENTS.md](AGENTS.md) | Repository engineering rules, boundaries, and quality gates |
| [docs/PRODUCT.md](docs/PRODUCT.md) | Problem statement, user journey, and positioning |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Package boundaries, data flow, and viewer design |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | Claim verification rules, provenance, and reason ordering |
| [docs/CONTRACTS_V1.md](docs/CONTRACTS_V1.md) | Shared v1 wire formats, fixtures, and CLI defaults |
| [docs/TEST_PLAN.md](docs/TEST_PLAN.md) | Regression cases, CI checks, and benchmark method |
| [docs/RECONCILIATION_CONTRACT.md](docs/RECONCILIATION_CONTRACT.md) | Multi-checkpoint reconciliation and guarded check runs |
| [docs/CONTRIBUTION_RECEIPT_CONTRACT.md](docs/CONTRIBUTION_RECEIPT_CONTRACT.md) | Contribution sessions, attribution, and exports |
| [docs/REVIEW_DELTA.md](docs/REVIEW_DELTA.md) | Review scope markers and cross-commit comparison |
| [docs/DEPENDENCY_RECEIPTS.md](docs/DEPENDENCY_RECEIPTS.md) | Direct dependency deltas and rationale format |
| [docs/SAME_TEST_REPLAY.md](docs/SAME_TEST_REPLAY.md) | Pinned test replay and disposable checkout runner |
| [docs/KEEP_ONE_UNDO_ONE.md](docs/KEEP_ONE_UNDO_ONE.md) | Single-parent reversal preview and patch validation |
| [docs/MERGE_REHEARSAL.md](docs/MERGE_REHEARSAL.md) | Two-branch trial merge rehearsal |
| [docs/RELEASE_ROADMAP.md](docs/RELEASE_ROADMAP.md) | Failure playbook, release boundaries, and future phases |
| [docs/AM22_RESULTS.md](docs/AM22_RESULTS.md) | Reconciliation paired observation and raw data |
| [docs/AM31_VERIFICATION.md](docs/AM31_VERIFICATION.md) | SHA-linked CI and cross-platform feature verification record |
| [bench/AM11_RESULTS.md](bench/AM11_RESULTS.md) | Exploratory paired resume benchmark and latency record |
| [skills/agentmesh/SKILL.md](skills/agentmesh/SKILL.md) | Portable agent workflow instructions |
