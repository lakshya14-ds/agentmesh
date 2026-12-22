# AM-30 Merge Rehearsal

Run a named check on two exact local commits and, when Git creates one, their trial merge commit. The command checks out **left** and merges **right** into it. It uses three independent disposable repositories and leaves the source checkout, refs, index, and AgentMesh evidence in place.

## Run a rehearsal

Build AgentMesh with `corepack pnpm build`. Run the command from the trusted source repository that contains both commit objects.

```text
agentmesh merge-rehearsal --left <full-sha> --right <full-sha> --name <named-check> [--out <json-path>]
```

Initialize the local store with `agentmesh init` and keep `.agentmesh/` ignored and untracked. The following `.agentmesh/checks.json` example configures the seats check.

```json
{
  "schemaVersion": 1,
  "checks": {
    "seat-policy": {
      "command": "node",
      "args": ["--test", "--test-isolation=none", "src/seat-policy.test.mjs"],
      "timeoutMs": 10000
    }
  }
}
```

Use full 40- or 64-character lowercase commit IDs. The command reads the selected check once and uses the same executable, arguments, timeout and checkout-root working directory on every run. A configured `node` command uses the CLI's Node runtime. Supply trusted revisions and check code. Disposable directories isolate Git state. Checks still run with the operator's permissions, and any tools or dependencies they use must already be available to them.

Git uses its ordinary merge behavior with `--no-ff`, an explicit merge message, and isolated scratch identity and configuration. Git operations use the local source, a 30-second per-operation timeout, and a 4 MiB output bound. Shallow history is reported as incomplete, even when some common bases are visible. When Git can check out a shallow tip, its independent check can still run. If Git reports a conflict, the receipt records sorted literal unmerged index paths that fit the repository path contract. The combined check runs only on a clean synthetic commit whose two parents were verified in order.

## Read the receipt

The strict `merge-rehearsal` v1 receipt includes the following fields.

- `inputs` and `history` record the exact requested commits, direction, observed merge bases, and history status.
- `check` gives the named check, effective local definition fingerprint, timeout and working-directory policy.
- `left.observation`, `right.observation` and `combined` carry the tested pin, starting and ending HEAD, reason code and raw process outcome without process output. A recorded nonzero exit belongs to the named process. A changed or unreadable checkout can leave the process recorded while its result is inconclusive.
- `trial` records the Git merge outcome and process, conflict paths when available, and actual synthetic commit, ordered parents and tree when verified. An already-integrated right side has no synthetic commit and no combined invocation.
- `left.scratch`, `right.scratch` and `trial.scratch` carry setup or operation failure and cleanup separately. For example, a merge timeout remains a timeout even when Git wrote partial unmerged index entries.

The receipt is separate from ordinary test evidence and the reconciliation and same-test receipts. It omits raw output, private local evidence, command arguments and absolute scratch paths. [Validated example](../packages/contracts/fixtures/merge-rehearsal/v1/receipt.valid.json)

| Exit | Meaning |
| --- | --- |
| 0 | The reported rehearsals and cleanup completed. This includes nonzero check exits, textual conflicts and an already-integrated input. |
| 2 | Invalid arguments, missing or invalid named-check configuration, or protected or existing output. |
| 3 | Incomplete rehearsal, including unavailable commits, incomplete or unrelated history, setup or process failure, changed checkout, cleanup failure, or an output error. A receipt is emitted when the available observations can be reported. |

Omit `--out` for stdout. To export, choose a new filename outside the source worktree or an ignored and untracked path within it. The parent directory must exist. Git metadata, tracked paths, existing files and `.agentmesh/` are protected. Receipts are limited to 2 MiB.

## Replay the seats fixture offline

Run these commands from the AgentMesh root with Node 24.24.0 and pnpm 11.25.0.

```powershell
corepack pnpm build
node scripts/replay-merge-rehearsal.mjs
```

The replay prints the exact inputs, synthetic commits and trees, check results, and the exported v1 example. It uses the existing reconciliation A/B/C/D fixture, adds a competing maximum and a compatible default, and verifies independent invocations on the named seat-policy test. The replay also covers already integrated, unavailable, unrelated and shallow inputs, check timeout, output refusal and source-state preservation in a dirty linked worktree with spaces in its path.
