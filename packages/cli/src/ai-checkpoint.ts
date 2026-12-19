import { lstat, readFile } from "node:fs/promises";
import { stderr } from "node:process";
import {
  MAX_CATALOG_ENTRIES,
  MAX_NOTES_BYTES,
  createGeminiProvider,
  extractCheckpointDraft,
  type EvidenceCatalogEntry,
  type ExtractionProvider,
} from "@agentmesh/ai";
import { captureCheckpoint } from "./capture.js";
import type { GitRepository } from "./git.js";
import { InputError, type LocalStore } from "./store.js";

export type CheckpointRoute = { kind: "input"; input: string } | { kind: "ai-notes"; notes: string };

/**
 * Resolve the mutually exclusive checkpoint routes. The offline `--input`
 * route needs no credential and makes no provider call; the `--notes --ai`
 * route requires explicit opt-in. Anything else is a usage error reported
 * before Gemini is contacted.
 */
export function resolveCheckpointRoute(options: { input?: string; notes?: string; ai?: boolean }): CheckpointRoute {
  const { input, notes, ai } = options;
  if (input !== undefined && (notes !== undefined || ai === true)) {
    throw new InputError(
      "checkpoint --input cannot be combined with --notes or --ai; the offline and AI routes are mutually exclusive.",
    );
  }
  if (ai === true && notes === undefined) {
    throw new InputError("checkpoint --ai requires --notes <file>.");
  }
  if (notes !== undefined && ai !== true) {
    throw new InputError("checkpoint --notes <file> requires explicit --ai opt-in.");
  }
  if (input !== undefined) return { kind: "input", input };
  if (notes !== undefined) return { kind: "ai-notes", notes };
  throw new InputError("checkpoint requires --input <file> or --notes <file> --ai.");
}

async function readNotesFile(path: string): Promise<string> {
  const entry = await lstat(path);
  if (!entry.isFile()) throw new InputError("Expected the notes path to be a regular file");
  if (entry.size > MAX_NOTES_BYTES) {
    throw new InputError(
      `Notes exceed the ${MAX_NOTES_BYTES}-byte bound; shorten the approved notes before retrying.`,
    );
  }
  const text = await readFile(path, "utf8");
  if (Buffer.byteLength(text, "utf8") > MAX_NOTES_BYTES) {
    throw new InputError(
      `Notes exceed the ${MAX_NOTES_BYTES}-byte bound; shorten the approved notes before retrying.`,
    );
  }
  if (text.trim().length === 0) throw new InputError("The approved notes are empty; nothing was sent to the model.");
  return text;
}

/**
 * Read-only, bounded, deterministic catalog of the trusted local evidence.
 * Only validated records contribute minimal metadata (ID, kind, repo-relative
 * path or named check); temp files, malformed rows and unknown IDs never
 * reach the model.
 */
export async function buildEvidenceCatalog(
  store: LocalStore,
  limit = MAX_CATALOG_ENTRIES,
): Promise<{ catalog: EvidenceCatalogEntry[]; truncated: boolean }> {
  const { ids, truncated } = await store.listEvidenceIds(limit);
  const catalog: EvidenceCatalogEntry[] = [];
  for (const id of ids) {
    const record = await store.readEvidence(id);
    if (record === "missing" || record === "unsupported") continue;
    catalog.push(
      record.kind === "file"
        ? { id, kind: "file", path: record.path }
        : { id, kind: "test-run", namedCheck: record.namedCheck },
    );
  }
  return { catalog, truncated };
}

export async function runAiCheckpoint(
  repo: GitRepository,
  store: LocalStore,
  notesPath: string,
  dependencies: { provider?: ExtractionProvider } = {},
) {
  const provider = dependencies.provider ?? createGeminiProvider();
  const notes = await readNotesFile(notesPath);
  const { catalog, truncated } = await buildEvidenceCatalog(store);
  const result = await extractCheckpointDraft(notes, catalog, { provider });
  if (truncated) {
    stderr.write(`Evidence catalog truncated to ${MAX_CATALOG_ENTRIES} entries; extra local records were not offered.\n`);
  }
  if (result.droppedReferences > 0) {
    stderr.write(
      `Dropped ${result.droppedReferences} model-proposed evidence reference(s) with no matching local record.\n`,
    );
  }
  // The draft is fully validated before capture, so a provider failure leaves
  // no partial checkpoint behind; both routes share captureCheckpoint.
  return captureCheckpoint(repo, store, result.draft);
}
