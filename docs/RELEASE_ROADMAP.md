# Release discipline and growth

## Failure playbook

| Failure | Recovery |
|---|---|
| Gemini key invalid, quota unavailable or output malformed | Continue with typed JSON and the local resume compiler. Preserve the reason and record one live provider run when available. Use a labeled recorded run for judging if live access is unreliable. |
| File or Git reference unavailable | Emit unverified with the missing evidence reason. Ask for the target/source checkout or recapture the evidence there. |
| Checkout changed during test or verify | Treat the test receipt as ineligible or mark affected verification unverified. Rerun in an idle, trusted checkout after confirming the state. |
| Checkpoint write interrupted or incompatible schema read | Keep prior immutable records. Ignore temp files, diagnose the version, and recover through a fresh valid checkpoint or an explicit future migration. |
| Host skill unavailable or viewer breaks | Use the same Markdown packet by explicit path. Export JSON for judges and record the actual integration mode. |
| Release candidate breaks during final integration | Return to the last passing candidate. Rerun the replay and CI there. Mention disabled features in the release notes. Preserve local work for a later fix. |

## Release boundaries

The hackathon release uses production engineering practices at a local scope. Require reproducible builds, typed interfaces, observable reason codes, contract tests, CI, a fallback path and honest release notes. The local record store assumes a trusted repository and operator. Reports do not provide independent attestation or centralized enforcement. Tests prove only the scope of the check recorded. Keep hosting optional and treat private repo onboarding as a separate launch milestone.

## Scale after ForgeHacks

| Phase | Focus | Decision signal |
|---|---|---|
| **Relay pilot · first 2 weeks** | Put the local release in the hands of about five multi-agent builders or small teams. Observe their first successful cross-agent resume. | Track time to first handoff, a second handoff within seven days, disputed verdicts and false carry-forwards. |
| **Context · weeks 3–4** | Add search across compact checkpoints, SQLite/FTS5 if pilots need query speed, path-aware retrieval and reusable decisions. Move Git index and state behind a versioned store boundary. | Prioritize search if real users repeatedly reconstruct context from old runs. |
| **Guard and Proof · next** | Add project-defined architecture or requirements checks, GitHub checks backed by immutable CI evidence, reviewer overrides, and traceable exports. | Build GitHub integration after teams request review visibility and repeated local use is evident. |
| **Sync and platform · later** | Add overlap detection across isolated worktrees, team identity, retention controls, background jobs and Postgres when cross-user history or concurrency justify them. | Validate that multi-user workflow failures warrant coordination and hosting. |

Keep the CLI and portable skill as the adoption route. A possible paid layer is team policy, retained history and GitHub workflows after pilot demand is established. Before a hosted rollout, make repo access explicit and design permission boundaries, data deletion, tenant isolation, audit records, support and release management. Measure acceptance and repeat use before calling the product validated.
