# AM-14 demo rehearsal

## Pitch

AgentMesh checks what still holds when one coding agent hands off work to another. It reads Git and locally recorded check results, then gives the receiver a JSON report and a short Markdown packet with a concrete next action.

## Architecture

```mermaid
flowchart LR
    N["Approved notes"] -.-> G["Gemini candidate extraction"]
    G -.-> C["Local checkpoint"]
    S["Structured JSON"] --> C
    C --> V["Deterministic verifier"]
    E["Git and observed check receipts"] --> V
    V --> R["Verified JSON report"]
    R --> P["Markdown resume packet"]
    R --> U["Offline report viewer"]
```

## Shot list and voiceover

The local MP4 runs 1:48 with synthesized narration. Approximate scene starts are 0:00, 0:14, 0:35, 0:55, 1:15 and 1:34. It uses the fresh fixture and real viewer captures, with the earlier live Gemini run described in the narration.

| Scene | Show | Say |
|---|---|---|
| The handoff | A prior unit pass and the source and receiving commit IDs. | You switch coding agents halfway through a task. The next agent sees that the unit tests passed. But your checkout has moved on. AgentMesh checks which parts of the handoff still apply and gives the receiver one concrete next action. |
| Capture on A | Real receipt from the fixture. Show the optional Gemini command and label the no-key route used in this recording. | First, we run the approved unit check on the source commit. AgentMesh records the exit code and the Git state before and after the check. Gemini can draft claims from approved notes and local evidence references. A prior live test confirmed that path. This recording uses the zero-key replay and captures the same fixture through structured JSON. |
| Verify on B | The real imported report with all four verdicts. | Now we move to the receiving commit. The decision file is unchanged. The unit pass needs a fresh check because it belongs to the source commit. The unfinished regression stays pending. Manual validation remains unverified because it has no receipt. The verifier computes these outcomes from the available evidence. |
| Read the packet | Stale detail and its receipt, then the Markdown packet. | Open the stale test in the local viewer. It shows the original receipt and tells the receiver to rerun the approved check on this checkout. The same instruction is in the Markdown packet. Codex, Antigravity, and Muse Code previously used explicit file or command routes. A fresh passing receipt on this checkout can support a new checkpoint. |
| Measure and qualify | Three pairs, first-action counts, per-arm carry-forward counts and measured input cost. | In three exploratory pairs with one Gemini receiver, AgentMesh gave the correct first recommendation in all three. Plain Markdown gave it in zero of three. Both arms had zero incorrect carry-forwards across six eligible claims each. The handoff was about three point three times larger with the packet. |
| Close | Architecture graphic, replay command, project name and track. | AgentMesh is a local tool for verified handoffs. A matched receipt covers its recorded check and checkout. To reproduce the workflow with no API key, build the project, run the demo replay, and open the two exports. |

Benchmark denominators and source artifacts are in the [AM-11 results](../bench/AM11_RESULTS.md) and [per-arm CSV](../bench/results.csv). The [build log](BUILD_LOG.md) records the earlier live Gemini extraction and the cross-agent routes.

## Release handoff

- [x] Rehearse the named check, A-to-B verification, JSON import, Markdown receiver route and a fresh receipt on B.
- [x] Prepare the pitch, architecture graphic, narration and a local walkthrough using the generated fixture.
- [ ] Add a real live Gemini clip from the harmless demo fixture and label it separately from the zero-key replay.
- [ ] Publish the final video at three minutes or less and verify signed-out playback and source access. Use maintainer-approved access or organizer access as required.
