# AM-28 Same-Test Replay

Same-Test Replay runs one selected, committed test file at the same literal path in two independent disposable checkouts. It uses an approved local named-check definition and reports both observations, the comparison, and cleanup. The comparison receipt has its own v1 schema and is separate from ordinary check evidence.

## Run a comparison

Build AgentMesh. Run the compiled CLI from the selected trusted source repository with an initialized, ignored `.agentmesh/` directory. Choose full commit object IDs and a named check in that repository's `.agentmesh/checks.json`.

```text
agentmesh same-test-replay --base <full-sha> --head <full-sha> --test-at <full-sha> --test-path <repo-relative-path> --name <named-check> --expect-failure <test-id> [--out <json-path>]
```

The supported check definition uses `"command": "node"` and `"args": ["--test", "<test-path>"]`. A leading `./` on the configured test path also works. Pass a slash-separated repository-relative `.js`, `.cjs`, or `.mjs` file and quote paths that contain spaces. The selected blob must be a regular file of at most 1 MiB. The comparison uses the exact Git blob bytes, including line endings. The receipt records the source commit, blob ID and SHA-256, plus the fingerprint of the fixed local check definition.

On both sides AgentMesh runs the pinned Node executable with the same path, timeout and reporter. It adds `--test-isolation=none` so the process timeout applies to the Node test process and uses a private reporter file for structured `node:test` observations. V1 supports uniquely named top-level tests in the selected file. Names can use letters, digits, spaces, periods, underscores and hyphens and must start with a letter or digit. Imported helpers can run as part of the selected test. Nested or ambiguous test layouts are inconclusive.

`--expect-failure` selects an exact test name. Expected fail → pass requires that test to be the sole base failure, with a `node:assert` assertion failure (`ERR_ASSERTION`), and to pass as part of a successful head run. Both sides must observe the selected test. A skipped or missing test, an unrelated failure on base, an import or execution error, or an incomplete reporter result can leave the comparison inconclusive. Process stdout, including TAP-like text, is separate from the reporter evidence. The side records preserve the actual process result, selected test outcome, and observed assertion identities where available.

| Exit | Meaning |
|---|---|
| 0 | The comparison was established and cleanup succeeded. This includes pass → pass, fail → fail and pass → fail. |
| 2 | Invalid input or local configuration, or a protected or existing output filename. |
| 3 | An inconclusive comparison, cleanup failure, or I/O failure. A validated receipt is emitted when observations are available and the output can be written. |

Omit `--out` for stdout. To write an export, choose a new file outside the checkout or at an ignored, untracked location. Git metadata and AgentMesh state are protected. The JSON limit is 2 MiB. The comparison leaves ordinary check evidence and raw logs alone. [Example receipt](../packages/contracts/fixtures/same-test-replay/v1/receipt.valid.json)

## Reproduce the offline fixture

Run from the AgentMesh root on the pinned runtime:

```powershell
corepack pnpm build
node scripts/replay-same-test.mjs
```

The script creates a source repository and report folder in a temporary directory with spaces. It prints the actual fixture commit IDs and receipt paths. It exercises expected fail → pass, pass → pass, fail → fail, unrelated failure, no selected test, missing inputs, timeout, setup error and a test that changes the scratch artifact. It also checks output guards, exact test bytes at both endpoints and source state preservation. The POSIX-specific signal check runs on platforms that report the signal through the child process interface.

## Disposable Git interface

Import `withDisposableCheckout`, `DisposableCheckout`, and `ScratchResult` from `@agentmesh/cli/disposable-git`. Call `withDisposableCheckout(sourceRoot, fullCommit, async (scratch) => value)`. The callback receives a pinned detached checkout, a private data directory and an isolated process environment. Use `git(args): Promise<string>` for strict UTF-8 Git output such as commit IDs or path listings. Use `gitBytes(args): Promise<Buffer>` for exact stdout bytes such as patches or blobs. Both use the same Git configuration, 30-second timeout, and 4 MiB buffer limit. The callback owns its operation and any additional process limits. Scratch paths expire when the callback returns.

The lifecycle initializes independent Git metadata, fetches the requested object from the explicit local source, verifies the checkout and cleans up the owned temporary root. It reports setup or callback failure separately from cleanup. Checkout, output and Git operation budgets are bounded. Scratch writes stay in the owned temporary root. AM-28 compares the guarded before and after scratch state and artifact digests, allowing the selected overlay. Both runs get fresh scratch state.

A disposable checkout isolates Git and fixture state. The named test still runs with the operator's process permissions. Use trusted revisions and test code.
