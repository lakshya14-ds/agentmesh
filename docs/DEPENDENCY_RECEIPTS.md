# AM-27 Dependency Receipts

Run the command from the selected Git checkout. The task must already have a local AM-25 contribution session. Supply the full base and receiving commit IDs from that repository. The receiving commit can differ from the checked-out HEAD.

```text
agentmesh dependency-receipt --task <id> --base <sha> --head <sha> [--rationale <json-path>] [--out <json-path>]
```

Use `node <agentmesh-checkout>/packages/cli/dist/index.js` as the executable after building. Without `--out`, the validated JSON goes to stdout. For a file export, choose a new filename in an existing directory outside the selected worktree or at an ignored, untracked path inside it. The command protects Git metadata and `.agentmesh/` and refuses to replace an existing file. This preserves checkout status and stored evidence during export.

## Rationale input

Supply a separate JSON file of up to 2 MiB. Each entry names one observed dependency row using the literal manifest path, dependency name and direction. `null` identifies an absent endpoint. Use the same section twice for a specifier update. Use two different sections for a move.

```json
{
  "schemaVersion": 1,
  "entries": [
    {
      "row": {
        "manifestPath": "packages/api tools/package.json",
        "name": "kleur",
        "fromSection": null,
        "toSection": "dependencies"
      },
      "contributionRecordId": "replace-with-local-implementation-record-id",
      "text": "Colorize the workspace terminal output."
    }
  ]
}
```

Use the ID returned by `agentmesh contribution record-edit` for the selected task. The implementation record must name the same full base and head and include the manifest in its declared path scope. Entries for another task, unknown records, duplicate row references, mismatched readable rows, or mismatched implementation records fail validation. A declaration accepts up to 1,000 characters on one line. Public declaration text and tool labels use the checkout verifier's redaction for local paths and credential assignments. The receipt retains the record's declared tool label and attribution, including `Unknown`. A rationale supplies explanation, and its linked AM-25 record supplies provenance for that declaration.

## Output and inspection

The strict [v1 schema](../packages/contracts/src/dependency-receipt.ts) validates the [golden receipt](../packages/contracts/fixtures/dependency-receipt/v1/receipt.valid.json). The JSON limit is 2 MiB.

| Field | Meaning |
|---|---|
| `kind`, `schemaVersion` | `dependency-receipt` and `1`. |
| `taskId`, `sessionId`, `baseHead`, `head` | Resolved local task/session and exact commit pair. |
| `comparison` | A complete outcome, a partial result with `MANIFEST_EVIDENCE_GAPS`, or an unavailable comparison with a reason. |
| `manifests` | Changed root and nested `package.json` paths in lexical order. Each row holds observed dependency changes or endpoint-specific evidence gaps. |
| `lockfiles` | Changed conventional pnpm, npm, Yarn, and Bun lockfile paths in lexical order. |
| `unverifiableRationales` | Optional operator declarations for unavailable manifests. Each entry keeps the requested row and contributor attribution with status `unverifiable` and reason `MANIFEST_UNAVAILABLE`. |

Manifest discovery uses the sorted endpoint tree diff. Each regular-file manifest is read by blob ID, with a 1 MiB limit. The comparison records exact specifiers from `dependencies` and `devDependencies`. Rows are ordered by dependency name and then by section, with runtime first. When both sections contain a name, retained same-section entries take priority. A move contains both entries, including a specifier change when present. Every dependency row has either a declared rationale or `{"status":"missing"}`. Added and removed manifests can yield additions and removals respectively.

A complete `lockfile-only` outcome requires all changed paths to be recognized lockfiles. Metadata-only changes, ignored dependency sections, and other committed changes can result in `no-supported-dependency-changes`. Peer and optional dependencies, transitive versions and advisories are outside this receipt's scope.

`SOURCE_UNAVAILABLE`, `TARGET_UNAVAILABLE`, `HISTORY_INCOMPLETE`, `TARGET_NOT_DESCENDANT`, and `INSPECTION_FAILED` indicate that Git could not establish the comparison. Rationale is evaluated once endpoints are comparable. A manifest gap reports the base or head endpoint and one of `MANIFEST_MALFORMED`, `MANIFEST_OVERSIZED`, `MANIFEST_UNREADABLE`, or `MANIFEST_UNSUPPORTED`. Non-regular entries and absolute local dependency specifiers are unsupported. This keeps public JSON portable while leaving the supported specifiers exact. A rationale for an unavailable manifest stays separate from the observed dependency rows. The partial result retains verified sibling manifests and exits 3.

| Exit | Meaning |
|---|---|
| `0` | Complete, including a lockfile-only or empty supported diff. |
| `2` | Invalid input, including a missing task, invalid rationale, protected output path, or oversized receipt. |
| `3` | Partial or unavailable inspection with JSON, or an I/O failure such as an existing output file. |

## Windows replay

Run these commands from the AgentMesh checkout with Node 24.24.0 and pnpm 11.25.0 active.

```powershell
pnpm install --frozen-lockfile
pnpm build
node scripts/replay-dependency-receipt.mjs
```

The replay invokes the compiled CLI in a disposable path containing spaces and prints its commits, task, contribution record ID, and export paths. It builds real commits for two changed workspace manifests, a lockfile-only update, and a metadata plus lockfile update. It asserts exact rows and rationale, exclusive output creation, and byte-identical comparison from a dirty checkout. A separate comparison supplies rationale for an oversized manifest and verifies exit 3, the unverifiable declaration, and the readable workspace's rows in the partial JSON. It also checks HEAD, status, index bytes and local evidence before and after each comparison. The replay uses synthetic declarations with zero package installations.
