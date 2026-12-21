import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, link, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  CLI_DEFAULTS, SCHEMA_VERSION, checkpointSchema, contributionCheckBindingSchema, evidenceSchema,
  namedCheckSchema, recordIdSchema, reviewMarkerSchema,
  type Checkpoint, type ContributionCheckBinding, type Evidence, type ReviewMarker,
} from "@agentmesh/contracts";

export class InputError extends Error {}

const maxJsonBytes = 2 * 1024 * 1024;
const metadataSchema = z.strictObject({ schemaVersion: z.literal(SCHEMA_VERSION) });
const processArgument = z.string().refine((value) => !value.includes("\0"), "Process arguments cannot contain NUL");
const checkSchema = z.strictObject({
  command: processArgument.refine((value) => value.trim().length > 0, "Expected a command"),
  args: z.array(processArgument),
  timeoutMs: z.int().min(1).max(300_000).default(30_000),
});
const checksSchema = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  checks: z.record(namedCheckSchema, checkSchema),
});
export type CheckDefinition = z.infer<typeof checkSchema>;

export function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export async function readJson(path: string): Promise<unknown> {
  const entry = await lstat(path);
  if (!entry.isFile()) throw new InputError("Expected a regular JSON file");
  const file = await open(path, "r");
  try {
    const contents = Buffer.alloc(maxJsonBytes + 1);
    let size = 0;
    while (size < contents.length) {
      const { bytesRead } = await file.read(contents, size, contents.length - size, null);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    if (size > maxJsonBytes) throw new InputError("JSON exceeds the 2 MiB limit");
    try {
      return JSON.parse(contents.subarray(0, size).toString("utf8"));
    } catch {
      throw new InputError("Invalid JSON");
    }
  } finally {
    await file.close();
  }
}

// Publishing by hard link keeps the final name absent until the bytes are complete,
// and lets concurrent initializers leave the first complete file in place.
async function publish(path: string, data: string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  const file = await open(temp, "wx", 0o600);
  try {
    try {
      await file.writeFile(data, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    await link(temp, path);
  } finally {
    await unlink(temp);
  }
}

function json(data: unknown): string {
  const contents = JSON.stringify(data, null, 2) + "\n";
  if (Buffer.byteLength(contents) > maxJsonBytes) throw new InputError("JSON exceeds the 2 MiB limit");
  return contents;
}

async function ensureDirectory(path: string, create = false) {
  if (create) {
    try {
      await mkdir(path, { mode: 0o700 });
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
    }
  }
  if (!(await lstat(path)).isDirectory()) throw new InputError("AgentMesh state must use regular directories");
}

async function seed(path: string, data: unknown) {
  try {
    await publish(path, json(data));
  } catch (error) {
    if (!hasCode(error, "EEXIST")) throw error;
  }
}

export class LocalStore {
  readonly #root: string;
  constructor(root: string) {
    this.#root = join(root, CLI_DEFAULTS.stateDirectory);
  }

  async init() {
    await ensureDirectory(this.#root, true);
    await seed(join(this.#root, "metadata.json"), { schemaVersion: SCHEMA_VERSION });
    await this.#checkMetadata();
    for (const dir of ["checkpoints", "evidence", "logs"]) {
      await ensureDirectory(join(this.#root, dir), true);
    }
    await seed(join(this.#root, "checks.json"), { schemaVersion: SCHEMA_VERSION, checks: {} });
  }

  async #checkMetadata() {
    await ensureDirectory(this.#root);
    metadataSchema.parse(await readJson(join(this.#root, "metadata.json")));
  }

  async #recordPath(dir: "checkpoints" | "evidence" | "review-markers", id: string) {
    recordIdSchema.parse(id);
    await this.#checkMetadata();
    const path = join(this.#root, dir);
    await ensureDirectory(path);
    return join(path, `${id}.json`);
  }

  async readCheckpoint(id: string): Promise<Checkpoint> {
    const record = checkpointSchema.parse(await readJson(await this.#recordPath("checkpoints", id)));
    if (record.id !== id) throw new InputError("Checkpoint ID does not match its filename");
    return record;
  }

  /**
   * Read-only, bounded, deterministic listing of stored evidence IDs for the
   * model catalog. Confined to this repository's local store; temp files and
   * malformed names are ignored, and IDs sort lexicographically so repeated
   * runs offer the same prefix when the bound truncates the list.
   */
  async listEvidenceIds(limit: number): Promise<{ ids: string[]; truncated: boolean }> {
    await this.#checkMetadata();
    let names: string[];
    try {
      names = await readdir(join(this.#root, "evidence"));
    } catch (error) {
      if (hasCode(error, "ENOENT")) return { ids: [], truncated: false };
      throw error;
    }
    const ids = [...new Set(
      names
        .filter((name) => name.endsWith(".json"))
        .map((name) => name.slice(0, -".json".length))
        .filter((id) => recordIdSchema.safeParse(id).success),
    )].sort();
    return ids.length > limit ? { ids: ids.slice(0, limit), truncated: true } : { ids, truncated: false };
  }

  async readEvidence(id: string): Promise<Evidence | "missing" | "unsupported"> {
    const path = await this.#recordPath("evidence", id);
    try {
      const result = evidenceSchema.safeParse(await readJson(path));
      return result.success && result.data.id === id ? result.data : "unsupported";
    } catch (error) {
      if (hasCode(error, "ENOENT")) return "missing";
      if (error instanceof InputError) return "unsupported";
      throw error;
    }
  }

  async saveContributionCheckBinding(binding: ContributionCheckBinding) {
    const value = contributionCheckBindingSchema.parse(binding);
    await this.#checkMetadata();
    const directory = join(this.#root, "contribution-check-bindings");
    await ensureDirectory(directory, true);
    await publish(join(directory, `${value.receiptId}.json`), json(value));
  }

  async readContributionCheckBinding(receiptId: string): Promise<ContributionCheckBinding | "missing" | "unsupported"> {
    recordIdSchema.parse(receiptId);
    await this.#checkMetadata();
    const directory = join(this.#root, "contribution-check-bindings");
    try {
      await ensureDirectory(directory);
      const result = contributionCheckBindingSchema.safeParse(await readJson(join(directory, `${receiptId}.json`)));
      return result.success && result.data.receiptId === receiptId ? result.data : "unsupported";
    } catch (error) {
      if (hasCode(error, "ENOENT")) return "missing";
      if (error instanceof InputError) return "unsupported";
      throw error;
    }
  }

  async readReviewMarker(id: string): Promise<ReviewMarker> {
    const marker = reviewMarkerSchema.parse(await readJson(await this.#recordPath("review-markers", id)));
    if (marker.id !== id) throw new InputError("Review marker ID does not match its filename");
    return marker;
  }

  async saveReviewMarker(record: ReviewMarker): Promise<void> {
    const marker = reviewMarkerSchema.parse(record);
    try {
      await this.#checkMetadata();
    } catch (error) {
      if (hasCode(error, "ENOENT")) throw new InputError("Run agentmesh init before saving review markers.");
      throw error;
    }
    if (marker.checkpointId !== undefined) {
      const checkpoint = await this.readCheckpoint(marker.checkpointId);
      if (checkpoint.sourceCheckout.head !== marker.reviewedHead) {
        throw new InputError("REVIEW_CHECKPOINT_COMMIT_MISMATCH: expected a checkpoint captured at the reviewed commit.");
      }
    }
    const directory = join(this.#root, "review-markers");
    await ensureDirectory(directory, true);
    await publish(join(directory, `${marker.id}.json`), json(marker));
  }

  async saveCheckpoint(record: Checkpoint) {
    const value = checkpointSchema.parse(record);
    await publish(await this.#recordPath("checkpoints", value.id), json(value));
  }

  async saveEvidence(record: Evidence) {
    const value = evidenceSchema.parse(record);
    await publish(await this.#recordPath("evidence", value.id), json(value));
  }

  async checks() {
    await this.#checkMetadata();
    return new Map(Object.entries(checksSchema.parse(await readJson(join(this.#root, "checks.json"))).checks));
  }

  async writeLog(id: string, contents: string) {
    recordIdSchema.parse(id);
    await this.#checkMetadata();
    await ensureDirectory(join(this.#root, "logs"));
    await publish(join(this.#root, "logs", `${id}.txt`), contents);
    return `${CLI_DEFAULTS.stateDirectory}/logs/${id}.txt`;
  }
}
