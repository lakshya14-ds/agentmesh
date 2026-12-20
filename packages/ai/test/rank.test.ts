import { expect, test } from "vitest";
import {
  AiExtractionError,
  GEMINI_MODEL_ID,
  MAX_ACTION_CHARS,
  MAX_RANK_ACTIONS,
  MAX_RANK_CONTEXT_CHARS,
  RANK_MAX_ATTEMPTS,
  buildRankingInput,
  rankResume,
  type ExtractionProvider,
  type RankingInput,
} from "../src/index.js";

function input(): RankingInput {
  return {
    goal: "Finish the limit regression coverage.",
    claims: [
      { id: "claim-decision", status: "applicable", reasonCode: "FILE_UNCHANGED", kind: "file-unchanged" },
      { id: "claim-unit-pass", status: "needs-fresh-check", reasonCode: "TEST_COMMIT_CHANGED", kind: "test-passed" },
      { id: "claim-manual", status: "unverified", reasonCode: "EVIDENCE_MISSING", kind: "assertion" },
    ],
    actions: [
      { id: "v0", text: "Rerun the approved unit check.", source: "verifier" },
      { id: "a0", text: "Run the approved unit check on the receiving checkout.", source: "author" },
    ],
  };
}

function statusError(status: number): Error {
  return Object.assign(new Error(`request failed with status ${status}`), { status });
}

test("valid ranking orders known IDs and selects a known action", async () => {
  const seen: string[] = [];
  const provider: ExtractionProvider = async (request) => {
    seen.push(request.userContent);
    expect(request.model).toBe(GEMINI_MODEL_ID);
    expect(request.responseJsonSchema).toBeDefined();
    return JSON.stringify({ focusOrder: ["claim-manual", "claim-unit-pass"], recommendedAction: "v0" });
  };
  const result = await rankResume(input(), { provider });
  expect(result).toMatchObject({
    focusOrder: ["claim-manual", "claim-unit-pass"],
    recommendedActionId: "v0",
    model: GEMINI_MODEL_ID,
    attempts: 1,
  });
  expect(seen).toHaveLength(1);
  // The request carries only IDs, statuses, reasons and short enumerated actions.
  expect(seen[0]).toContain("claim-unit-pass");
  expect(seen[0]).not.toContain("C:\\");
  expect(seen[0]).not.toContain("/tmp/");
});

test("unknown and duplicated selections never affect the outcome", async () => {
  const provider: ExtractionProvider = async () =>
    JSON.stringify({
      focusOrder: ["claim-nope", "claim-unit-pass", "claim-unit-pass", "claim-manual"],
      recommendedAction: "action-nope",
    });
  const result = await rankResume(input(), { provider });
  expect(result.focusOrder).toEqual(["claim-unit-pass", "claim-manual"]);
  expect(result.recommendedActionId).toBeUndefined();
});

test("malformed and mismatched replies fail without a retry", async () => {
  let malformed = 0;
  await expect(
    rankResume(input(), {
      provider: async () => {
        malformed += 1;
        return "not json";
      },
    }),
  ).rejects.toMatchObject({ code: "malformed-output", attempts: 1 });
  expect(malformed).toBe(1);

  let mismatched = 0;
  await expect(
    rankResume(input(), {
      provider: async () => {
        mismatched += 1;
        return JSON.stringify({ focusOrder: "claim-unit-pass" });
      },
    }),
  ).rejects.toMatchObject({ code: "schema-mismatch", attempts: 1 });
  expect(mismatched).toBe(1);
});

test("one retry follows a transient failure or rate limit", async () => {
  for (const status of [429, 503]) {
    let calls = 0;
    const provider: ExtractionProvider = async () => {
      calls += 1;
      if (calls === 1) throw statusError(status);
      return JSON.stringify({ focusOrder: ["claim-manual"] });
    };
    const result = await rankResume(input(), { provider });
    expect(result.focusOrder).toEqual(["claim-manual"]);
    expect(result.attempts).toBe(2);
    expect(calls).toBe(2);
  }
});

test("persistent failures stop after the single retry", async () => {
  let calls = 0;
  await expect(
    rankResume(input(), {
      provider: async () => {
        calls += 1;
        throw statusError(500);
      },
    }),
  ).rejects.toMatchObject({ code: "transient-failure" });
  expect(calls).toBe(RANK_MAX_ATTEMPTS);
  expect(RANK_MAX_ATTEMPTS).toBe(2);
});

test("client errors are not retried", async () => {
  let calls = 0;
  await expect(
    rankResume(input(), {
      provider: async () => {
        calls += 1;
        throw statusError(400);
      },
    }),
  ).rejects.toMatchObject({ code: "provider-error" });
  expect(calls).toBe(1);
});

test("a hanging provider hits the deadline even without cooperation", async () => {
  const provider: ExtractionProvider = () => new Promise<string>(() => {});
  const started = Date.now();
  await expect(rankResume(input(), { provider, timeoutMs: 60 })).rejects.toMatchObject({
    code: "request-timeout",
  });
  expect(Date.now() - started).toBeLessThan(5_000);
});

test("caller cancellation aborts the ranking request", async () => {
  const provider: ExtractionProvider = async (request) => {
    request.signal.throwIfAborted();
    return JSON.stringify({ focusOrder: [] });
  };
  await expect(
    rankResume(input(), { provider, timeoutMs: 5_000, signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: "request-timeout" });
});

test("ranking input is bounded to short enumerated context", async () => {
  const packet = {
    task: { title: "T", goal: "G".repeat(MAX_RANK_CONTEXT_CHARS + 100) },
    recheck: [{ claimId: "r1", status: "needs-fresh-check", reasonCode: "TEST_COMMIT_CHANGED", kind: "test-passed", nextAction: "X".repeat(MAX_ACTION_CHARS + 50) }],
    pendingOrHistorical: [],
    evidenceGaps: [],
    carryForward: [],
  };
  const checkpoint = { nextActions: Array.from({ length: 30 }, (_, index) => `author action ${index}`) };
  const built = buildRankingInput(
    packet as unknown as Parameters<typeof buildRankingInput>[0],
    checkpoint as unknown as Parameters<typeof buildRankingInput>[1],
  );
  expect(built.goal.length).toBeLessThanOrEqual(MAX_RANK_CONTEXT_CHARS);
  expect(built.actions.length).toBeLessThanOrEqual(MAX_RANK_ACTIONS);
  expect(built.actions.every((action) => Array.from(action.text).length <= MAX_ACTION_CHARS)).toBe(true);
  expect(built.actions[0]?.id).toBe("v0");
});

test("empty focus order resolves without selecting an action", async () => {
  const provider: ExtractionProvider = async () => JSON.stringify({ focusOrder: [] });
  const result = await rankResume(input(), { provider });
  expect(result.focusOrder).toEqual([]);
  expect(result.recommendedActionId).toBeUndefined();
});

test("ranking reuses the runtime credential check", async () => {
  const { createGeminiProvider } = await import("../src/index.js");
  const previous = process.env["GEMINI_API_KEY"];
  process.env["GEMINI_API_KEY"] = "";
  try {
    expect(() => createGeminiProvider()).toThrowError(AiExtractionError);
  } finally {
    if (previous === undefined) delete process.env["GEMINI_API_KEY"];
    else process.env["GEMINI_API_KEY"] = previous;
  }
});
