
import {
  dependencyNameSchema, dependencySpecifierSchema, dependencySectionSchema,
  type DependencyChange, type DependencySection,
} from "@agentmesh/contracts";

type Manifest = Record<DependencySection, Map<string, string>>;
type Change = Omit<DependencyChange, "rationale">;
const sections = dependencySectionSchema.options;

function isObject(data: unknown): data is Record<string, unknown> {
  return data !== null && typeof data === "object" && !Array.isArray(data);
}

export function parseDependencyManifest(text: string):
  { kind: "manifest"; data: Manifest } | { kind: "malformed" | "unsupported" } {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/u, ""));
  } catch {
    return { kind: "malformed" };
  }
  if (!isObject(raw)) return { kind: "malformed" };
  const data: Manifest = { dependencies: new Map(), devDependencies: new Map() };
  for (const section of sections) {
    const entries = raw[section];
    if (entries === undefined) continue;
    if (!isObject(entries)) return { kind: "malformed" };
    for (const [name, specifier] of Object.entries(entries)) {
      if (typeof specifier !== "string") return { kind: "malformed" };
      if (!dependencyNameSchema.safeParse(name).success || !dependencySpecifierSchema.safeParse(specifier).success) {
        return { kind: "unsupported" };
      }
      data[section].set(name, specifier);
    }
  }
  return { kind: "manifest", data };
}

export function classifyDependencyChanges(base: Manifest | null, head: Manifest | null): Change[] {
  const names = new Set<string>();
  for (const section of sections) {
    for (const name of base?.[section].keys() ?? []) names.add(name);
    for (const name of head?.[section].keys() ?? []) names.add(name);
  }

  const changes: Change[] = [];
  for (const name of [...names].sort()) {
    const before = entriesFor(base, name);
    const after = entriesFor(head, name);
    const source = before[0];
    const target = after[0];
    if (before.length === 1 && after.length === 1 && source && target && source.section !== target.section) {
      changes.push({ name, change: "moved", before: source, after: target });
      continue;
    }
    for (const section of sections) {
      const oldEntry = before.find((entry) => entry.section === section) ?? null;
      const newEntry = after.find((entry) => entry.section === section) ?? null;
      if (oldEntry?.specifier === newEntry?.specifier) continue;
      changes.push({ name, change: oldEntry === null ? "added" : newEntry === null ? "removed" : "updated",
        before: oldEntry, after: newEntry });
    }
  }
  return changes;
}

function entriesFor(manifest: Manifest | null, name: string) {
  return sections.flatMap((section) => {
    const specifier = manifest?.[section].get(name);
    return specifier === undefined ? [] : [{ section, specifier }];
  });
}
