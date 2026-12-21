
import { expect, test } from "vitest";
import { classifyDependencyChanges, parseDependencyManifest } from "../src/index.js";

function manifest(input: unknown) {
  const result = parseDependencyManifest(JSON.stringify(input));
  if (result.kind !== "manifest") throw new Error("Expected a supported fixture manifest");
  return result.data;
}

test("records a move with both exact specifiers, preserving whitespace and aliases", () => {
  const before = manifest({ dependencies: { "@scope/pkg": " npm:replacement@^1 " } });
  const after = manifest({ devDependencies: { "@scope/pkg": "workspace:~2" } });
  expect(classifyDependencyChanges(before, after)).toEqual([{
    name: "@scope/pkg", change: "moved",
    before: { section: "dependencies", specifier: " npm:replacement@^1 " },
    after: { section: "devDependencies", specifier: "workspace:~2" },
  }]);
});

test("matches same-section entries first when a package occupies both sections", () => {
  const before = manifest({ dependencies: { pkg: "a" }, devDependencies: { pkg: "b" } });
  const after = manifest({ devDependencies: { pkg: "c" } });
  expect(classifyDependencyChanges(before, after)).toEqual([
    { name: "pkg", change: "removed", before: { section: "dependencies", specifier: "a" }, after: null },
    { name: "pkg", change: "updated", before: { section: "devDependencies", specifier: "b" },
      after: { section: "devDependencies", specifier: "c" } },
  ]);
  expect(classifyDependencyChanges(after, before).map(({ change }) => change)).toEqual(["added", "updated"]);
  expect(classifyDependencyChanges(before, before)).toEqual([]);
});

test("ignores unsupported sections and preserves deterministic dependency ordering", () => {
  const data = manifest({ optionalDependencies: 42, peerDependencies: { peer: "1" },
    dependencies: { z: "2", b: "1" }, devDependencies: { a: "", b: "^1" } });
  expect(classifyDependencyChanges(null, data).map(({ name, after }) => [name, after?.section])).toEqual([
    ["a", "devDependencies"], ["b", "dependencies"], ["b", "devDependencies"], ["z", "dependencies"],
  ]);
  expect(classifyDependencyChanges(data, null).every(({ change, after }) => change === "removed" && after === null)).toBe(true);
});

test("distinguishes malformed manifests and path-bearing local specifiers", () => {
  for (const data of ["{", "null", '{"dependencies":[]}', '{"devDependencies":{"pkg":1}}']) {
    expect(parseDependencyManifest(data).kind).toBe("malformed");
  }
  for (const specifier of ["file:/home/operator/package", "link:C:\\Users\\Operator\\pkg", "file:///C:/local"]) {
    expect(parseDependencyManifest(JSON.stringify({ dependencies: { pkg: specifier } })).kind).toBe("unsupported");
  }
  expect(parseDependencyManifest('\uFEFF{"dependencies":{"local":"file:../local"}}').kind).toBe("manifest");
});
