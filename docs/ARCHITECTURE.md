# Architecture and ownership

Use one TypeScript workspace on Node.js 24 LTS and pnpm. Pin the Node major, pnpm version and dependency lockfile. Keep the verifier independent of the CLI, browser and AI provider. The viewer runs with Vite, React and Tailwind. Use Commander, Zod, the official Gemini SDK, Vitest and GitHub Actions. Model integration uses a single JSON-schema adapter.

## Runtime flow

```mermaid
flowchart TD
    M["Gemini drafts (optional)"] -.-> C[Checkpoint]
    C --> V[Deterministic verifier]
    G[Git and local check receipts] --> V
    V --> R[JSON report]
    R --> P[Markdown resume packet]
    R --> U[Local report viewer]
```

The dashed path sends operator-approved notes and evidence IDs to Gemini. The model returns draft claims. Git and accepted local evidence determine statuses. Structured checkpoints and reports remain readable offline. The human remains responsible for named check execution and code edits.

| Package | Owns | Agent |
|---|---|---|
| `packages/contracts` | Zod schemas, enums, ID types and fixtures shared by CLI and viewer | Codex, with cross-package review |
| `packages/core` | Pure verifier, evidence rules, reason ordering and packet input | Codex |
| `packages/cli` | Git adapter, local storage, check runner, program entry and output | Codex |
| `packages/ai` | Gemini adapter, prompt templates, result validation and Markdown renderer | Muse Code |
| `apps/viewer` | File import, report table, evidence details and empty/error states | Antigravity |
| `skills/agentmesh` | Portable instructions and host smoke runs | Antigravity |
| `fixtures`, `bench` | Generated Git fixture, labeled scenarios and baseline evaluation | Codex + Muse Code |
| `packages/mcp` | Optional local stdio adapter limited to report reads and verification | Codex, then Antigravity smoke |

Core and viewer depend on contracts. CLI wires core, storage and AI together. AI depends on contracts and consumes checked results for summaries. The viewer parses exported reports locally. Keep evidence and checkpoint storage out of the browser bundle and retain one implementation of status logic.

## Viewer behavior

Show task, source and target commits, a dirty-checkout indicator, claim count by status, search or status filter, and an expandable row with the reason, scoped evidence and suggested next action. Include accessible text labels, keyboard access and a clearly marked sample report.

## CLI, state and report viewer

The following is the planned external interface. During development use `node packages/cli/dist/index.js` as the executable after `pnpm build`. The project's pinned scripts must work from a clean clone. The CLI is invoked within the selected repo.

| Command | Behavior |
|---|---|
| `agentmesh init` | Create local state and schema metadata. Detect existing state and preserve it. Use a repo-ignored state directory. |
| `agentmesh check --name unit` | Run a declared check from trusted local configuration with an argument array and explicit operator invocation. Save a result with its observed checkout. |
| `agentmesh checkpoint --input task.json` | Validate a structured checkpoint and enrich it with the Git baseline. Print its ID. |
| `agentmesh checkpoint --notes notes.md --ai` | Draft candidate claims via Gemini and save them with validated references. If the model fails, return actionable guidance and the structured input route. |
| `agentmesh verify <id> --out report.json` | Read the receiving checkout and emit JSON. Without `--out`, print JSON to stdout. |
| `agentmesh resume <id> --out RESUME.md` | Verify against the current checkout and write the packet. `--ai` is optional for a short summary. |

### Reliability and boundaries

- Use `.agentmesh/checkpoints/`, `.agentmesh/evidence/` and local config. Checkpoints and evidence use stable IDs and immutable files. Write to a temp file in the same directory and rename after validation. Each new record gets a fresh ID, so concurrent captures do not overwrite one another. Readers ignore temp files.
- Use Git metadata and literal repository-relative paths. Validate the repo root, reject out-of-repo paths, and treat symlinks, submodules and unsupported references as unverified for v1. Capture staged, unstaged, and untracked status. Take Git snapshots before and after each named check and guard against changes during verification. A failed snapshot yields explicit uncertainty.
- The model receives only approved bounded text and recognized evidence IDs. Read the API key from the environment. Use a 15-second request deadline and one retry on rate-limit or transient errors. Display that fallback was used. Handle malformed output through Zod and discard any unknown references.
- Keep test logs local, bounded and redacted before export. Reports default to safe excerpts and never contain absolute paths or environment values. Viewer imports a local file, bounds size to 2 MB, validates schema, renders content as text, and makes no API calls.

### CLI results

CLI exit codes are **0** for a produced report (even with flagged claims), **2** for usage/schema errors, and **3** for failed inspection or I/O. For a named check, report its actual exit outcome and return nonzero when it fails. Keep diagnostics on stderr.
