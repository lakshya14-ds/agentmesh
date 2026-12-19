import { expect, test, vi } from "vitest";
import {
  AiExtractionError,
  GEMINI_MODEL_ID,
  MAX_CATALOG_ENTRIES,
  MAX_NOTES_BYTES,
  createGeminiProvider,
  extractCheckpointDraft,
  type EvidenceCatalogEntry,
  type ExtractionProvider,
  type ExtractionProviderRequest,
} from "../src/index.js";

const catalog: EvidenceCatalogEntry[] = [
  { id: "file-limits", kind: "file", path: "docs/limits.md" },
  { id: "run-unit-a", kind: "test-run", namedCheck: "unit" },
];

function validDraft() {
  return {
    schemaVersion: 1,
    task: { title: "Resume the limit change", goal: "Finish the limit regression coverage." },
    authoringAgent: "Codex",
    claims: [
      {
        id: "claim-decision",
        kind: "file-unchanged",
        text: "The limit decision is recorded in docs/limits.md.",
        evidenceIds: ["file-limits"],
        paths: ["docs/limits.md"],
      },
      {
        id: "claim-unit-pass",
        kind: "test-passed",
        text: "Unit tests passed on the source checkout.",
        evidenceIds: ["run-unit-a"],
        namedCheck: "unit",
      },
      {
        id: "claim-followup",
        kind: "workflow",
        text: "Add a regression test for the upper limit.",
        evidenceIds: [],
        workflowState: "pending",
      },
      {
        id: "claim-manual",
        kind: "assertion",
        text: "The happy path was manually validated.",
        evidenceIds: [],
      },
    ],
    constraints: ["Preserve existing inputs at the boundary."],
    failedAttempts: [],
    nextActions: ["Run the approved unit check on the receiving checkout."],
  };
}

const notes = "Decision in docs/limits.md. Unit check passed. Regression test pending. Manual validation mentioned.";

test("extracts a valid draft through structured output with the documented model", async () => {
  const seen: ExtractionProviderRequest[] = [];
  const provider: ExtractionProvider = async (request) => {
    seen.push(request);
    return JSON.stringify(validDraft());
  };
  const result = await extractCheckpointDraft(notes, catalog, { provider });
  expect(result.model).toBe(GEMINI_MODEL_ID);
  expect(result.attempts).toBe(1);
  expect(result.droppedReferences).toBe(0);
  expect(result.draft.task.title).toBe("Resume the limit change");
  expect(result.draft.claims.map((claim) => claim.id)).toEqual([
    "claim-decision",
    "claim-unit-pass",
    "claim-followup",
    "claim-manual",
  ]);
  expect(seen).toHaveLength(1);
  const request = seen[0]!;
  expect(request.model).toBe(GEMINI_MODEL_ID);
  expect(request.responseJsonSchema).toBeDefined();
  expect(request.signal).toBeInstanceOf(AbortSignal);
  expect(request.userContent).toContain(notes);
  expect(request.userContent).toContain("file-limits");
  expect(request.userContent).toContain("run-unit-a");
  expect(request.systemInstruction).toContain("exactly as shown");
});

test("accepts fenced JSON output", async () => {
  const provider: ExtractionProvider = async () => `\`\`\`json\n${JSON.stringify(validDraft())}\n\`\`\``;
  const result = await extractCheckpointDraft(notes, catalog, { provider });
  expect(result.draft.claims).toHaveLength(4);
});

test("missing API key fails before any provider call", async () => {
  const previous = process.env["GEMINI_API_KEY"];
  process.env["GEMINI_API_KEY"] = "";
  try {
    expect(() => createGeminiProvider()).toThrowError(AiExtractionError);
    try {
      createGeminiProvider();
      expect.unreachable();
    } catch (error) {
      expect((error as AiExtractionError).code).toBe("missing-api-key");
    }
    const provider: ExtractionProvider = async () => {
      throw new Error("must not be called");
    };
    void provider;
  } finally {
    if (previous === undefined) delete process.env["GEMINI_API_KEY"];
    else process.env["GEMINI_API_KEY"] = previous;
  }
});

test("malformed JSON is reported without a retry", async () => {
  let calls = 0;
  const provider: ExtractionProvider = async () => {
    calls += 1;
    return "not json {";
  };
  await expect(extractCheckpointDraft(notes, catalog, { provider })).rejects.toMatchObject({
    code: "malformed-output",
  });
  expect(calls).toBe(1);
});

test("empty model output is reported as malformed", async () => {
  const provider: ExtractionProvider = async () => "   ";
  await expect(extractCheckpointDraft(notes, catalog, { provider })).rejects.toMatchObject({
    code: "malformed-output",
  });
});

test("schema mismatch surfaces the validation failure without a retry", async () => {
  let calls = 0;
  const provider: ExtractionProvider = async () => {
    calls += 1;
    return JSON.stringify({ schemaVersion: 1, task: { title: "Only a title" } });
  };
  await expect(extractCheckpointDraft(notes, catalog, { provider })).rejects.toMatchObject({
    code: "schema-mismatch",
  });
  expect(calls).toBe(1);
});

test("unknown evidence IDs are dropped while the claim is kept", async () => {
  const draft = validDraft();
  draft.claims[0]!.evidenceIds = ["file-limits", "invented-id", "run-unit-a"];
  const provider: ExtractionProvider = async () => JSON.stringify(draft);
  const result = await extractCheckpointDraft(notes, catalog, { provider });
  // run-unit-a is a test-run record: incompatible with a file-unchanged claim.
  expect(result.draft.claims[0]!.evidenceIds).toEqual(["file-limits"]);
  expect(result.droppedReferences).toBe(2);
});

test("incompatible, duplicate and malformed references are dropped per claim kind", async () => {
  const draft = validDraft();
  draft.claims[1]!.evidenceIds = ["run-unit-a", "run-unit-a", "file-limits", "not a valid id!!", "missing-id"];
  // A test-run record for another check must not satisfy this claim.
  const otherCheck: EvidenceCatalogEntry = { id: "run-other", kind: "test-run", namedCheck: "lint" };
  draft.claims[1]!.evidenceIds.push("run-other");
  const provider: ExtractionProvider = async () => JSON.stringify(draft);
  const result = await extractCheckpointDraft(notes, [...catalog, otherCheck], { provider });
  expect(result.draft.claims[1]!.evidenceIds).toEqual(["run-unit-a"]);
  expect(result.droppedReferences).toBe(5);
});

test("workflow and assertion claims keep no evidence links", async () => {
  const draft = validDraft();
  draft.claims[2]!.evidenceIds = ["file-limits"];
  draft.claims[3]!.evidenceIds = ["run-unit-a", "file-limits"];
  const provider: ExtractionProvider = async () => JSON.stringify(draft);
  const result = await extractCheckpointDraft(notes, catalog, { provider });
  expect(result.draft.claims[2]!.evidenceIds).toEqual([]);
  expect(result.draft.claims[3]!.evidenceIds).toEqual([]);
  expect(result.droppedReferences).toBe(3);
});

test("oversized notes are rejected before any provider call", async () => {
  const calls = vi.fn<ExtractionProvider>();
  const big = "x".repeat(MAX_NOTES_BYTES + 1);
  await expect(extractCheckpointDraft(big, catalog, { provider: calls })).rejects.toMatchObject({
    code: "oversized-input",
  });
  expect(calls).not.toHaveBeenCalled();
});

test("empty notes are rejected before any provider call", async () => {
  const calls = vi.fn<ExtractionProvider>();
  await expect(extractCheckpointDraft("   \n", catalog, { provider: calls })).rejects.toMatchObject({
    code: "oversized-input",
  });
  expect(calls).not.toHaveBeenCalled();
});

test("oversized catalogs are rejected before any provider call", async () => {
  const calls = vi.fn<ExtractionProvider>();
  const big = Array.from({ length: MAX_CATALOG_ENTRIES + 1 }, (_, index) => ({
    id: `file-${index}`,
    kind: "file" as const,
    path: `docs/page-${index}.md`,
  }));
  await expect(extractCheckpointDraft(notes, big, { provider: calls })).rejects.toMatchObject({
    code: "oversized-input",
  });
  expect(calls).not.toHaveBeenCalled();
});

test("a hanging provider hits the request deadline", async () => {
  const provider: ExtractionProvider = (request) =>
    new Promise<string>((_resolve, reject) => {
      request.signal.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted", "AbortError"));
      });
    });
  const started = Date.now();
  await expect(extractCheckpointDraft(notes, catalog, { provider, timeoutMs: 60 })).rejects.toMatchObject({
    code: "request-timeout",
  });
  expect(Date.now() - started).toBeLessThan(5_000);
});

test("caller cancellation aborts the request", async () => {
  const provider: ExtractionProvider = async (request) => {
    request.signal.throwIfAborted();
    return JSON.stringify(validDraft());
  };
  await expect(
    extractCheckpointDraft(notes, catalog, { provider, timeoutMs: 5_000, signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: "request-timeout" });
});

function statusError(status: number): Error {
  return Object.assign(new Error(`request failed with status ${status}`), { status });
}

test("one retry follows a transient failure, then the draft succeeds", async () => {
  let calls = 0;
  const provider: ExtractionProvider = async () => {
    calls += 1;
    if (calls === 1) throw statusError(500);
    return JSON.stringify(validDraft());
  };
  const result = await extractCheckpointDraft(notes, catalog, { provider });
  expect(result.attempts).toBe(2);
  expect(result.draft.claims).toHaveLength(4);
  expect(calls).toBe(2);
});

test("one retry follows a rate limit, then the draft succeeds", async () => {
  let calls = 0;
  const provider: ExtractionProvider = async () => {
    calls += 1;
    if (calls === 1) throw statusError(429);
    return JSON.stringify(validDraft());
  };
  const result = await extractCheckpointDraft(notes, catalog, { provider });
  expect(result.attempts).toBe(2);
  expect(calls).toBe(2);
});

test("persistent transient failure stops after the single retry", async () => {
  let calls = 0;
  const provider: ExtractionProvider = async () => {
    calls += 1;
    throw statusError(503);
  };
  await expect(extractCheckpointDraft(notes, catalog, { provider })).rejects.toMatchObject({
    code: "transient-failure",
  });
  expect(calls).toBe(2);
});

test("client errors are not retried", async () => {
  let calls = 0;
  const provider: ExtractionProvider = async () => {
    calls += 1;
    throw statusError(400);
  };
  await expect(extractCheckpointDraft(notes, catalog, { provider })).rejects.toMatchObject({
    code: "provider-error",
  });
  expect(calls).toBe(1);
});
