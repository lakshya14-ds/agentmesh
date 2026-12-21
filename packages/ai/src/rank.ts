import {
  AiExtractionError,
  EXTRACTION_TIMEOUT_MS,
  GEMINI_MODEL_ID,
  MAX_ATTEMPTS,
  type ExtractionProvider,
} from "./extract.js";
import type { Checkpoint, ResumePacket } from "@agentmesh/contracts";

/** Model request deadline, shared with extraction. */
export const RANK_TIMEOUT_MS = EXTRACTION_TIMEOUT_MS;
/** At most one retry on top of the initial attempt. */
export const RANK_MAX_ATTEMPTS = MAX_ATTEMPTS;
/** Bounds for the ranking request: recognized IDs plus short action text. */
export const MAX_RANK_ACTIONS = 16;
export const MAX_ACTION_CHARS = 280;
export const MAX_RANK_CONTEXT_CHARS = 500;

export type RankedAction = { id: string; text: string; source: "verifier" | "author" };

export type RankingInput = {
  goal: string;
  claims: { id: string; status: string; reasonCode: string; kind: string }[];
  actions: RankedAction[];
};

export type RankingResult = {
  /** Known claim IDs in suggested reading order, deduplicated. */
  focusOrder: string[];
  /** One known action ID, when the model selected among the enumerated actions. */
  recommendedActionId?: string | undefined;
  model: string;
  attempts: number;
};

export type RankOptions = {
  provider?: ExtractionProvider | undefined;
  model?: string | undefined;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
};

const RANK_SYSTEM_INSTRUCTION = [
  "Suggest a reading order for verified handoff claims and optionally recommend one next action.",
  "Reply with only known claim IDs in focusOrder and at most one known action ID as recommendedAction.",
  "Never invent IDs, text, verdicts, reasons or evidence. Copy every ID exactly as shown.",
  "When nothing should change, return an empty focusOrder and omit recommendedAction.",
].join(" ");

const rankResponseSchema = {
  type: "object",
  description: "A focus order over known claim IDs and one selected known action.",
  properties: {
    focusOrder: {
      type: "array",
      description: "Known claim IDs in suggested reading order.",
      items: { type: "string" },
    },
    recommendedAction: {
      type: "string",
      description: "Optional: one known action ID from the enumerated actions.",
    },
  },
  required: ["focusOrder"],
  additionalProperties: false,
} as const;

function codePoints(value: string, limit: number): string {
  const chars = Array.from(value);
  return chars.length > limit ? chars.slice(0, limit).join("") : value;
}

/**
 * Enumerate the actions the model may choose among: verifier next actions for
 * stale or gapped claims first (report order), then author next actions.
 * Model influence is limited to ordering these local items.
 */
export function buildRankingInput(packet: ResumePacket, checkpoint: Checkpoint): RankingInput {
  const seen = new Set<string>();
  const actions: RankedAction[] = [];
  let verifierIndex = 0;
  for (const section of ["recheck", "evidenceGaps"] as const) {
    for (const result of packet[section]) {
      if (result.nextAction && !seen.has(result.nextAction)) {
        seen.add(result.nextAction);
        actions.push({ id: `v${verifierIndex}`, text: result.nextAction, source: "verifier" });
        verifierIndex += 1;
      }
    }
  }
  let authorIndex = 0;
  for (const text of checkpoint.nextActions) {
    if (!seen.has(text)) {
      seen.add(text);
      actions.push({ id: `a${authorIndex}`, text, source: "author" });
      authorIndex += 1;
    }
  }
  const claims = [
    ...packet.recheck,
    ...packet.pendingOrHistorical,
    ...packet.evidenceGaps,
    ...packet.carryForward,
  ].map((result) => ({ id: result.claimId, status: result.status, reasonCode: result.reasonCode, kind: result.kind }));
  return {
    goal: codePoints(`${packet.task.title} — ${packet.task.goal}`, MAX_RANK_CONTEXT_CHARS),
    claims,
    actions: actions
      .slice(0, MAX_RANK_ACTIONS)
      .map((action) => ({ ...action, text: codePoints(action.text, MAX_ACTION_CHARS) })),
  };
}

function readStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

function rankAttempt(
  provider: ExtractionProvider,
  request: { model: string; systemInstruction: string; userContent: string; responseJsonSchema: unknown },
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
): Promise<string> {
  const controller = new AbortController();
  const { promise: interruption, reject } = Promise.withResolvers<never>();
  const cancel = (failure: AiExtractionError) => {
    reject(failure);
    controller.abort(failure);
  };
  const onCallerAbort = () =>
    cancel(new AiExtractionError("request-timeout", "The ranking request was cancelled before it completed."));
  if (callerSignal?.aborted) {
    onCallerAbort();
    return interruption;
  }
  callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
  const timeout = new AiExtractionError(
    "request-timeout",
    `The ranking request exceeded its ${timeoutMs} ms deadline and was cancelled.`,
  );
  const timer = setTimeout(() => cancel(timeout), timeoutMs);
  const response = Promise.resolve().then(() => {
    controller.signal.throwIfAborted();
    return provider({ ...request, signal: controller.signal });
  });
  return Promise.race([interruption, response]).finally(() => {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  });
}

function stripFences(text: string): string {
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return (fenced?.[1] ?? text).trim();
}

export async function rankResume(input: RankingInput, options: RankOptions = {}): Promise<RankingResult> {
  const { provider, model = GEMINI_MODEL_ID, timeoutMs = RANK_TIMEOUT_MS, signal } = options;
  if (!provider) throw new AiExtractionError("provider-error", "No ranking provider was supplied.");
  const knownClaims = new Set(input.claims.map((claim) => claim.id));
  const knownActions = new Set(input.actions.map((action) => action.id));
  const request = {
    model,
    systemInstruction: RANK_SYSTEM_INSTRUCTION,
    userContent: [
      `Goal: ${input.goal}`,
      "Claims:",
      ...input.claims.map((claim) => `- ${claim.id} status=${claim.status} reason=${claim.reasonCode} kind=${claim.kind}`),
      "Actions:",
      ...(input.actions.length > 0
        ? input.actions.map((action) => `- ${action.id} [${action.source}]: ${action.text}`)
        : ["(none enumerated — return an empty focusOrder)"]),
    ].join("\n"),
    responseJsonSchema: rankResponseSchema,
  };

  let attempts = 0;
  let lastError: unknown;
  while (attempts < RANK_MAX_ATTEMPTS) {
    attempts += 1;
    try {
      const text = await rankAttempt(provider, request, timeoutMs, signal);
      const parsed: unknown = JSON.parse(stripFences(text ?? ""));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new AiExtractionError("schema-mismatch", "The ranking reply was not a JSON object.", attempts);
      }
      const raw = (parsed as Record<string, unknown>)["focusOrder"];
      if (!Array.isArray(raw) || raw.some((id) => typeof id !== "string")) {
        throw new AiExtractionError("schema-mismatch", "The ranking reply did not list claim IDs.", attempts);
      }
      const focusOrder = [...new Set(raw.filter((id) => knownClaims.has(id)))];
      const rawAction = (parsed as Record<string, unknown>)["recommendedAction"];
      const result: RankingResult = { focusOrder, model, attempts };
      if (typeof rawAction === "string" && knownActions.has(rawAction)) {
        result.recommendedActionId = rawAction;
      }
      return result;
    } catch (error) {
      if (error instanceof AiExtractionError) {
        if (error.code === "request-timeout" || error.code === "schema-mismatch") throw error;
        lastError = error;
      } else if (error instanceof SyntaxError) {
        throw new AiExtractionError("malformed-output", "The ranking reply was not parseable JSON.", attempts);
      } else if (error instanceof Error && error.name === "AbortError") {
        throw new AiExtractionError("request-timeout", "The ranking request was cancelled.", attempts);
      } else {
        const status = readStatus(error);
        // No HTTP status means a network or transport failure: retry once.
        const retryable = status === undefined || status === 429 || status >= 500;
        const code =
          status === 429 ? "rate-limited" : status !== undefined && status < 500 ? "provider-error" : "transient-failure";
        lastError = new AiExtractionError(
          code,
          code === "rate-limited" ? "The model rate limit was hit." : "The ranking request failed.",
          attempts,
        );
        if (!retryable) throw lastError;
      }
      if (attempts >= RANK_MAX_ATTEMPTS) throw lastError;
    }
  }
  throw lastError instanceof AiExtractionError
    ? lastError
    : new AiExtractionError("provider-error", "The ranking request failed.", attempts);
}
