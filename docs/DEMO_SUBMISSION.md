# Demo and Devpost checklist

## Demo fixture

Use a freshly generated task fixture with a small business rule, one tracked decision record and a named unit check backed by `node --test`. Commit A records a pass before handoff. A clean descendant B changes `src/limit.ts` without altering `docs/limits.md`. Notes include an unfinished regression test and an unsupported claim. The fixture should be safe to publish. If earlier project code is used as a test subject, document the pre-existing asset and the new AgentMesh work separately [S1–S2].

## Video script · target 2:55

| Time | Show and say |
|---|---|
| 0:00–0:20 | “When I switch coding agents, the next agent sees ‘tests passed’ even if my checkout has moved on.” Show Codex's original note and the A/B commit references. |
| 0:20–0:50 | Save the checkpoint on A. Show Gemini extracting candidate claims with links to supplied evidence IDs. Show the observed check receipt and commit. |
| 0:50–1:35 | Verify on B. In the viewer, show four outcomes and open the stale test row. Point to the old receipt and the recommended action. |
| 1:35–2:15 | Antigravity reads the verified packet and identifies the check to rerun. Show Muse Code reading the same Markdown packet. If time permits, manually approve and run the check on B. |
| 2:15–2:40 | Show one measured baseline comparison with its sample size. State how much was built during the event and what reviewers can replay. |
| 2:40–2:55 | Close with the GitHub release link, project name and track. Keep the total at 3:00 or less. |

Record the live run beforehand. If API connectivity fails during a live judging session, use the prerecorded live clip and zero-key fixture replay. Label the clip and the replay. The replay uses the same checkout and deterministic verifier. Keep model excerpts and logs free of private project data.

## Submission checklist

- [ ] Pick **Open Innovation** and use the title **AgentMesh — Verified Handoffs**.
- [ ] List all human team members. Explain the problem, target users, technical approach, how the product uses AI, and the impact you actually measured.
- [ ] Link the source repo and README. Make the code public or arrange private organizer access as allowed. Document work built during the event.
- [ ] Upload the public demo video, max 3 minutes. Open it in a signed-out browser to confirm access.
- [ ] Attach screenshots and the architecture diagram. Add a viewer deployment link only if it works; a local replay is the main judge path.
- [ ] Document prerequisites, setup, fixture replay, actual test results, integration modes, and what remains experimental.
- [ ] Submit Dec 25 if ready. Use Dec 26 as buffer. The published deadline is **Dec 27 at 10:30 p.m. IST** [S1–S2]. Save the final submission receipt.
