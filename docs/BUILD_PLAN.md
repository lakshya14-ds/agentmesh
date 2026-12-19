# Five-day plan

Build Dec 21–25, 2026 (IST), with roughly six focused hours per day. Reserve Dec 26 for recovery and final link checks. The published deadline is Dec 27 at 10:30 p.m. IST [S1–S2]. Work can overlap once contracts are agreed. The maintainer merges shared contracts before agents build against them.

## Dec 21 · Day 1 · Establish the contract

| Task and owner | Build and handoff | Acceptance |
|---|---|---|
| **AM-01 · Codex** · 09:30–11:00 · start | Inspect any baseline repo. Set up the pnpm workspace, pinned versions, TypeScript config, root lint/type/test/build/smoke scripts, starter CI, docs and ignored private state. | Repeatable frozen install and green starter checks. Record the baseline commit and any pre-event work clearly. |
| **AM-02 · Codex** · 11:15–13:15 · AM-01 | Implement v1 Zod contracts and shared enums with valid, missing-evidence and invalid fixtures. Define report JSON fields and CLI defaults. Lock the handoff contract with Muse Code and Antigravity. | Consumers can load the same valid report; invalid versions and malformed fields are correctly rejected. |
| **AM-03 · Codex + maintainer** · 14:15–17:00 · AM-02 | Build the Git snapshot adapter and commit A/B fixture generator. Capture target HEAD, ancestry, dirty paths and file metadata. The maintainer checks all three build tools and probes a live runtime Gemini request using harmless fixture text. | Fixture builds twice in disposable folders. HEAD, clean/dirty and path-change cases produce expected snapshots. Record model and quota/access status. |

**Day gate:** merge the contracts and a small golden JSON sample. Confirm your usable runtime API. A provider access delay leaves Day 2's deterministic work independent. Start the offline ingestion path immediately if needed.

## Dec 22 · Day 2 · Make evidence and verdicts real

| Task and owner | Build and handoff | Acceptance |
|---|---|---|
| **AM-04 · Codex** · 09:30–11:30 · AM-02/03 | Implement init, atomic local persistence, JSON checkpoint capture, and the named-check runner. Record observed exits and pre/post Git state. | Repeat init preserves state. A passing fixture check creates evidence. A failing, dirty, or interrupted run cannot prove a clean pass. |
| **AM-05 · Codex** · 11:45–16:30 · AM-04 | Implement pure per-claim rules and wire `verify`. Start with the A-to-B replay, then add missing evidence, dirty paths and diverged target coverage. | JSON matches the four golden rows and carries reason codes. The selected checkout is never modified by verification. |
| **AM-06 · Muse Code** · 09:45–15:30 · AM-02; captured example for live test | Implement Gemini extraction for approved notes, schema validation, evidence-ID resolution, and the structured-input recovery route. | Run one live fixture extraction and record model metadata. Mock invalid response, unknown references, timeout and missing-key behavior in CI. |

**Day gate:** show the raw checkpoint, named-check receipt and JSON result in a terminal. Cut decorative features before weakening a verification rule.

## Continue and test the handoff

### Dec 23 · Day 3 · Make the transition usable

| Task and owner | Build and handoff | Acceptance |
|---|---|---|
| **AM-07 · Muse Code** · 09:30–13:00 · AM-05/06 | Build the focused Markdown compiler and `resume`. Use verified data to prioritize next actions. Preserve status, commits, evidence and failed attempts. Add optional model ranking with local fallback. | Packet contains each golden outcome and the next action. Oversized input still links to the full report. Output works offline from a JSON input checkpoint. |
| **AM-08 · Antigravity** · 09:30–14:30 · AM-02 + golden report | Build the local React viewer with import, status filters, claim details, an example report, and clear invalid/empty states. | A verified JSON file renders without a backend. Check desktop and narrow viewport, keyboard navigation and missing-field error. |
| **AM-09 · Antigravity** · 15:00–17:00 · AM-07/08 | Connect the skill and test a live handoff in Codex and Antigravity. Open the same packet in Muse Code. Record command and manual-file routes with separate support labels. | Each receiver cites the same stale test and next action. If skill discovery is unavailable, record use of the explicit Markdown route. |

**Day gate:** record a rough end-to-end demo showing the source checkout, target checkout, four outcomes and receiving agent. Switch the viewer to a local sample if styling work threatens the core demo.

### Dec 24 · Day 4 · Prove failure behavior and value

| Task and owner | Build and handoff | Acceptance |
|---|---|---|
| **AM-10 · Codex** · 09:30–13:00 · AM-05/07 | Run the complete deterministic regression suite. Expand Linux/Windows CI, missing-object and dirty-state coverage, and manual clean-clone smoke. | Required cases pass. Windows uses ordinary file paths and arguments with spaces. Failures and skipped checks are tracked. |
| **AM-11 · Muse Code** · 09:45–15:00 · AM-07/09 | Run paired baseline comparisons, capture raw files and compute counts and timing. Keep task identity and receiving model stable per pair. | Publish the method, denominator, end outcomes, input sizes, and raw observations for completed pairs. |
| **AM-12 · Antigravity** · 13:30–17:00 · AM-08/09 | Complete usability fixes. Add export spillover links, report examples and top-level screenshots. Verify the keyboard and offline viewer path. | A fresh reader can locate the stale claim and its reason and find the promised next action without external instructions. |

**Day gate:** cut the MVP release candidate only when deterministic checks and the end-to-end fixture pass. Freeze feature work. Record how model- or host-specific cases were exercised.

## Release and submit

### Dec 25 · Day 5 · Make it reproducible

| Task and owner | Build and handoff | Acceptance |
|---|---|---|
| **AM-13 · Codex** · 09:30–11:45 · AM-10/12 | Cut a release candidate. Verify a new clone from the pinned revision. Run `pnpm demo:replay` to build the fixture and both reports. Open the viewer, inspect the packet and rerun CI. | The README works for a new reviewer, including a zero-key replay. Tag `v0.1.0-hackathon` only after a passing candidate. |
| **AM-14 · Antigravity + Muse Code** · 11:45–14:30 · AM-11/13 | Rehearse the live capture and file-based receiver flow. Prepare screenshots, architecture graphic, short pitch, and voiceover. Make measured results attributable. | Public demo is at most 3 minutes. It shows the AI path, core workflow and working limitations. Playback and links work signed out. |
| **AM-15 · maintainer** · 15:00–17:00 · AM-13/14 | Assemble Devpost submission, verify repo/video permissions, enter Open Innovation, document what was built during the event and submit. | Verify Devpost confirmation and save submission link, video link, release reference and a local timestamp. |

**AM-16 · Stretch · Codex then Antigravity · only after AM-13 is green.** Implement read-only local stdio MCP with `get_report` and `verify_checkpoint` over an explicitly selected trusted repository. Keep filesystem scope to that root, schema-validate tool input, and prove Codex and Antigravity startup. Leave it out of the demo and release if it interferes with AM-14 or AM-15.

### Merge and cut order

- Merge AM-01 → AM-02 → AM-03 first. AM-04 and AM-06 can proceed in separate worktrees once contracts and the baseline fixture are available. AM-05 builds on AM-04, and AM-07 builds on AM-05/06. AM-08 uses the golden report and can overlap that track.
- Merge one task at a time. Codex owns Git/evidence paths, Muse Code owns model and packet paths, Antigravity owns viewer and host setup. The maintainer reviews changes to shared contracts and regression fixtures.
- If behind, preserve the structured checkpoint, verifier, portable packet, one live AI extraction, and recorded demo. Defer MCP, advanced viewer styling, extra SDK adapters, additional pilot repos and broad benchmark runs. Use the smallest measured baseline and label gaps exactly.
- Use Dec 26 to repair reviewer setup or links and resubmit if needed. Keep the final deadline as a buffer and confirm the current schedule in Devpost.

### Task completion record

Every task handoff includes its AM ID, actual prerequisites, changed paths, relevant checks with outcomes, artifact links or committed paths, and one concrete next action. If a claim remains open, state which evidence or decision is missing. Future execution prompts should reference the task ID and the latest completed task evidence.
