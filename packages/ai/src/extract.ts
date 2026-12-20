import {
  checkpointInputSchema,
  recordIdSchema,
  type CheckpointInput,
} from "@agentmesh/contracts";
import { draftJsonSchema } from "./schema.js";

/** Documented AgentMesh runtime model. */
export const GEMINI_MODEL_ID = "gemini-helium";
/** Plan bound: one request deadline for the extraction call. */
export const EXTRACTION_TIMEOUT_MS = 15_000;
/** Plan bound: approved notes are small; anything larger is rejected, not sent. */
export const MAX_NOTES_BYTES = 32 * 1024;
/** Plan bound: the evidence catalog sent to the model stays small and minimal. */
export const MAX_CATALOG_ENTRIES = 64;
/** Plan bound: one initial attempt plus at most one retry on transient failure. */
export const MAX_ATTEMPTS = 2;

export type CatalogEntryKind = "file" | "test-run";

/**
 * Minimal trusted metadata for one local evidence record. Never carries file
 * contents, receipts, logs, absolute paths, credentials or environment values.
 */
export type EvidenceCatalogEntry = {
  id: string;
  kind: CatalogEntryKind;
  /** Repo-relative path for file evidence. */
  path?: string;
  /** Declared check name for test-run evidence. */
  namedCheck?: string;
};

export type ExtractionProviderRequest = {
  model: string;
  systemInstruction: string;
  userContent: string;
  responseJsonSchema: unknown;
  signal: AbortSignal;
};

/** Injectable provider boundary: receives prompt text, returns raw model text. */
export type ExtractionProvider = (request: ExtractionProviderRequest) => Promise<string>;

export type ExtractionErrorCode =
  | "missing-api-key"
  | "oversized-input"
  | "request-timeout"
  | "rate-limited"
  | "transient-failure"
  | "malformed-output"
  | "schema-mismatch"
  | "provider-error";

export class AiExtractionError extends Error {
  readonly code: ExtractionErrorCode;
  readonly attempts: number;
  constructor(code: ExtractionErrorCode, message: string, attempts = 0) {
    super(message);
    this.name = "AiExtractionError";
    this.code = code;
    this.attempts = attempts;
  }
}

export type ExtractionResult = {
  /** Sanitized draft validated against `checkpointInputSchema`. */
  draft: CheckpointInput;
  /** Count of model-proposed evidence references dropped during sanitation. */
  droppedReferences: number;
  /** Model identifier that produced the draft. */
  model: string;
  /** Total provider attempts used (1 when the first attempt succeeded). */
  attempts: number;
};

export type ExtractOptions = {
  provider?: ExtractionProvider;
  model?: string;
  timeoutMs?: number;
  /** Caller cancellation; linked with the internal request deadline. */
  signal?: AbortSignal;
};

const SYSTEM_INSTRUCTION = [
  "Convert operator-approved handoff notes into a structured checkpoint draft.",
  "Preserve the task title and goal, the authoring agent, the ordered claims,",
  "constraints, failed attempts and next actions.",
  "Claim kinds: file-unchanged (requires repo-relative paths), test-passed",
  "(requires the named check), workflow (requires workflowState pending or",
  "historical), assertion (narrative only).",
  "evidenceIds may only reuse IDs from the supplied catalog. Copy every",
  "evidence ID, namedCheck value and repo-relative path exactly as shown in",
  "the catalog; never invent, reformat or alter one character.",
  "A test-passed claim must pair each test-run evidence ID with the identical",
  "namedCheck from its own catalog entry. Never invent an",
  "ID, a receipt, a verifier verdict or a checkpoint identifier.",
  "Keep pending work pending: workflowState pending with empty evidenceIds.",
  "Keep unsupported narrative claims as assertion with empty evidenceIds.",
  "Return only the draft object.",
].join(" ");

function catalogText(catalog: EvidenceCatalogEntry[]): string {
  if (catalog.length === 0) return "Evidence catalog: (empty — use empty evidenceIds everywhere).";
  const lines = catalog.map((entry) => {
    const detail = entry.kind === "file" ? `path=${entry.path ?? "?"}` : `namedCheck=${entry.namedCheck ?? "?"}`;
    return `- ${entry.id} kind=${entry.kind} ${detail}`;
  });
  return `Evidence catalog (trusted local records; reference by ID only):\n${lines.join("\n")}`;
}

function readStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

const PROVIDER_FAILURE_MESSAGES = {
  "request-timeout": "The model request was aborted.",
  "rate-limited": "The model rate limit was hit.",
  "transient-failure": "The model request failed transiently.",
  "provider-error": "The model request failed.",
} as const;

function classifyFailure(error: unknown): { code: keyof typeof PROVIDER_FAILURE_MESSAGES; retryable: boolean } {
  if (error instanceof Error && error.name === "AbortError") return { code: "request-timeout", retryable: false };
  const status = readStatus(error);
  if (status === 429) return { code: "rate-limited", retryable: true };
  if (status !== undefined) {
    if (status >= 500) return { code: "transient-failure", retryable: true };
    return { code: "provider-error", retryable: false };
  }
  // No HTTP status: network or transport failure. Treat as transient.
  if (error instanceof Error) return { code: "transient-failure", retryable: true };
  return { code: "provider-error", retryable: false };
}

function stripFences(text: string): string {
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return (fenced?.[1] ?? text).trim();
}

function sanitizeEvidenceIds(
  claim: Record<string, unknown>,
  catalog: Map<string, EvidenceCatalogEntry>,
): { ids: string[]; dropped: number } {
  const raw = claim["evidenceIds"];
  // A missing list is treated as "no links proposed", not as a dropped link.
  if (raw === undefined) return { ids: [], dropped: 0 };
  const candidates = Array.isArray(raw) ? raw : [];
  const kept: string[] = [];
  let dropped = Array.isArray(raw) ? 0 : 1;
  const kind = claim["kind"];
  const namedCheck = claim["namedCheck"];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !recordIdSchema.safeParse(candidate).success) {
      dropped += 1;
      continue;
    }
    const entry = catalog.get(candidate);
    if (!entry || kept.includes(candidate)) {
      dropped += 1;
      continue;
    }
    const compatible =
      (kind === "file-unchanged" && entry.kind === "file") ||
      (kind === "test-passed" && entry.kind === "test-run" && entry.namedCheck === namedCheck);
    if (!compatible) {
      dropped += 1;
      continue;
    }
    kept.push(candidate);
  }
  return { ids: kept, dropped };
}

function sanitizeDraft(value: unknown, catalog: EvidenceCatalogEntry[]): { draft: unknown; droppedReferences: number } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { draft: value, droppedReferences: 0 };
  }
  const record = value as Record<string, unknown>;
  const claims = Array.isArray(record["claims"]) ? record["claims"] : undefined;
  if (!claims) return { draft: value, droppedReferences: 0 };
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  let droppedReferences = 0;
  const sanitized = claims.map((claim) => {
    if (typeof claim !== "object" || claim === null || Array.isArray(claim)) return claim;
    const entry = claim as Record<string, unknown>;
    const { ids, dropped } = sanitizeEvidenceIds(entry, byId);
    droppedReferences += dropped;
    return { ...entry, evidenceIds: ids };
  });
  return { draft: { ...record, claims: sanitized }, droppedReferences };
}

async function runAttempt(
  provider: ExtractionProvider,
  request: Omit<ExtractionProviderRequest, "signal">,
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
): Promise<string> {
  const controller = new AbortController();
  const { promise: interruption, reject } = Promise.withResolvers<never>();
  const cancel = (failure: AiExtractionError) => {
    reject(failure);
    controller.abort(failure);
  };
  const onCallerAbort = () => cancel(new AiExtractionError(
    "request-timeout", "The extraction request was cancelled before it completed.",
  ));
  if (callerSignal?.aborted) {
    onCallerAbort();
    return interruption;
  }
  callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
  const timeout = new AiExtractionError(
    "request-timeout", `The extraction request exceeded its ${timeoutMs} ms deadline and was cancelled.`,
  );
  const deadline = performance.now() + timeoutMs;
  const timer = setTimeout(() => cancel(timeout), timeoutMs);
  try {
    const response = Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return provider({ ...request, signal: controller.signal });
    });
    const text = await Promise.race([interruption, response]);
    if (performance.now() >= deadline) {
      // The response can settle before the timer runs when the event loop is busy.
      controller.abort(timeout);
      throw timeout;
    }
    return text;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}

export async function extractCheckpointDraft(
  notes: string,
  catalog: EvidenceCatalogEntry[],
  options: ExtractOptions = {},
): Promise<ExtractionResult> {
  const { provider, model = GEMINI_MODEL_ID, timeoutMs = EXTRACTION_TIMEOUT_MS, signal } = options;
  if (!provider) throw new AiExtractionError("provider-error", "No extraction provider was supplied.");
  if (notes.trim().length === 0) {
    throw new AiExtractionError("oversized-input", "The approved notes are empty; nothing was sent to the model.");
  }
  if (Buffer.byteLength(notes, "utf8") > MAX_NOTES_BYTES) {
    throw new AiExtractionError(
      "oversized-input",
      `The approved notes exceed the ${MAX_NOTES_BYTES}-byte bound; shorten them before retrying.`,
    );
  }
  if (catalog.length > MAX_CATALOG_ENTRIES) {
    throw new AiExtractionError(
      "oversized-input",
      `The evidence catalog holds ${catalog.length} entries, above the ${MAX_CATALOG_ENTRIES}-entry bound.`,
    );
  }

  const request: Omit<ExtractionProviderRequest, "signal"> = {
    model,
    systemInstruction: SYSTEM_INSTRUCTION,
    userContent: `Approved notes:\n${notes}\n\n${catalogText(catalog)}`,
    responseJsonSchema: draftJsonSchema,
  };

  let attempts = 0;
  let lastError: unknown;
  while (attempts < MAX_ATTEMPTS) {
    attempts += 1;
    try {
      const text = await runAttempt(provider, request, timeoutMs, signal);
      const parsed: unknown = JSON.parse(stripFences(text ?? ""));
      const { draft, droppedReferences } = sanitizeDraft(parsed, catalog);
      const validated = checkpointInputSchema.safeParse(draft);
      if (!validated.success) {
        const detail = validated.error.issues
          .map((issue) => `${issue.path.join(".") || "draft"}: ${issue.code}`)
          .join("; ")
          .slice(0, 500);
        throw new AiExtractionError("schema-mismatch", `The model draft failed draft validation: ${detail}`, attempts);
      }
      return { draft: validated.data, droppedReferences, model, attempts };
    } catch (error) {
      if (error instanceof AiExtractionError) {
        if (error.code === "request-timeout" || error.code === "schema-mismatch" || error.code === "oversized-input") {
          throw error;
        }
        lastError = error;
      } else if (error instanceof SyntaxError) {
        throw new AiExtractionError("malformed-output", "The model did not return parseable JSON.", attempts);
      } else {
        const { code, retryable } = classifyFailure(error);
        lastError = new AiExtractionError(code, PROVIDER_FAILURE_MESSAGES[code], attempts);
        if (!retryable) throw lastError;
      }
      if (attempts >= MAX_ATTEMPTS) throw lastError;
    }
  }
  throw lastError instanceof AiExtractionError
    ? lastError
    : new AiExtractionError("provider-error", "The model request failed.", attempts);
}
