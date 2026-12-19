# AgentMesh v1 contract and handoff

`@agentmesh/contracts` is the implementation contract for AgentMesh records. The verification rules live in [VERIFICATION.md](VERIFICATION.md). Use exported schemas at I/O boundaries and use the inferred types internally. Parse unknown JSON via `safeParse` when handling user input and keep the validation path in the diagnostic. Treat the fixtures as synthetic data. Schema validation establishes shape and consistency. AM-03 onward will collect evidence and determine its provenance.

| Boundary | Export | Rules |
|---|---|---|
| Structured author input | `checkpointInputSchema`, `CheckpointInput` | Input carries task, notes, ordered claims, constraints, failed attempts and next actions. A draft can carry empty or unresolved evidence references. |
| Captured checkpoint | `checkpointSchema`, `Checkpoint` | Capture adds ID, UTC timestamp, and source checkout. An optional branch name is for display. The full Git HEAD is authoritative. |
| Captured evidence | `fileEvidenceSchema`, `testEvidenceSchema`, `evidenceSchema` | File evidence records the source HEAD, tracked blob, regular-file mode and dirty state. Test evidence records the named check, configuration fingerprint, pre/post snapshots, observed outcome and a local log reference. |
| Exported verification | `verifyReportSchema`, `VerifyReport` | Contains task, schema and verifier versions, provider mode, checkpoint ID, timestamp, source/target checkouts, and ordered results with status, reason, supporting IDs and optional next action. A result with an applicable status requires at least one supporting ID. |
| Resume renderer input | `resumePacketSchema`, `ResumePacket` | The canonical groups are `carryForward`, `recheck`, `pendingOrHistorical` and `evidenceGaps`. Each group preserves the original result, including its claim ID and evidence pointers. |

Wire values for claim status are `applicable`, `needs-fresh-check`, `historical-pending`, and `unverified`. Use the shared `CLAIM_STATUS_LABELS` for display. The primary reason must agree with `STATUS_BY_REASON`. Optional `additionalReasonCodes` can carry other observed issues. `providerMode` records `none`, `gemini` or `fallback`. A checkout inspection without a usable HEAD can be represented as `{"head":null,"worktreeState":"unknown"}` in exported reports and end-of-run snapshots. Confidence about test applicability remains the verifier's responsibility.

## Fixtures and CLI defaults

The shared fixtures are in `packages/contracts/fixtures/v1/`. Use `report.valid.json` for a report with all four outcomes and `report.missing-evidence.json` for an accepted report with an unverified claim. The unsupported-version and malformed reports are both rejected. The checkpoint and two evidence fixtures are illustrative inputs for future capture/verification work. Their object IDs and receipts are synthetic.

`CLI_DEFAULTS` puts private state under `.agentmesh/`, writes verify and resume to stdout by default, and makes AI opt-in. `CLI_EXIT_CODES` defines success (0), invalid input (2) and inspection/I/O failure (3). A valid report can contain stale claims while the command succeeds. The named-check runner will propagate a nonzero outcome for a failed check. Day 2 implements `init`, `check --name`, `checkpoint --input` and `verify` in `packages/cli/src/index.ts`. `pnpm demo:replay` exercises these commands against real Git and check evidence. `captureCheckpoint` accepts an untrusted draft, validates it and captures local Git metadata.

## Consumer sign-off

- **Codex / AM-03.** Generate the Git fixture against the shared checkout and evidence shape. Keep observed evidence distinct from accepted verdicts.
- **Muse Code / AM-06 and AM-07.** Build on `checkpointInputSchema` and `resumePacketSchema`. Keep candidate extraction separate from verification. Model-produced evidence IDs must be checked against the available local catalog in AM-06.
- **Antigravity / AM-08.** Run `verifyReportSchema.safeParse` on the same fixtures before binding viewer state. Use `CLAIM_STATUS_LABELS` for row labels and keep an unknown result visible.

Confirm compatibility in each host before proposing a field change. Coordinate a change in the shared package first. The CLI, viewer, and model adapter should import it instead of copying schemas. Muse Code and Antigravity host review remains pending.
