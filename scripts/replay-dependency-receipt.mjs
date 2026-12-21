
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "node:console";
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { DEPENDENCY_RECEIPT_VERSION, MAX_DEPENDENCY_MANIFEST_BYTES, dependencyReceiptSchema } from "@agentmesh/contracts";
import { apiManifest, createDependencyFixture, fixtureTask, webManifest } from "../fixtures/dependency-receipt-demo.ts";

const { directory, root, base, head, git, write, commit } = createDependencyFixture();
const cli = fileURLToPath(new URL("../packages/cli/dist/index.js", import.meta.url));
const exportDir = join(directory, "Receipt exports #1");
mkdirSync(exportDir);
const paths = {
  rationale: join(exportDir, "rationale.json"),
  main: join(exportDir, "main.json"),
  partialRationale: join(exportDir, "partial rationale.json"),
  partial: join(exportDir, "partial.json"),
  lockfileOnly: join(exportDir, "lockfile-only.json"),
  manifestMetadata: join(exportDir, "manifest-metadata.json"),
};
function invoke(args, expectedExit = 0) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, windowsHide: true, encoding: "utf8" });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedExit, result.stderr);
  return result.stdout;
}
function state() {
  const index = readFileSync(join(root, ".git", "index"));
  const local = Object.fromEntries(readdirSync(join(root, ".agentmesh"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => [join(entry.parentPath, entry.name), readFileSync(join(entry.parentPath, entry.name))]));
  return { index, local, head: git("rev-parse", "HEAD"), status: git("status", "--porcelain=v1", "-z", "--untracked-files=all") };
}

invoke(["init"]);
const sessionId = invoke(["contribution", "begin", "--task", fixtureTask, "--title", "Dependency updates", "--goal", "Explain two workspace changes"]).trim();
const contributionRecordId = invoke([
  "contribution", "record-edit", "--task", fixtureTask, "--tool", "Fixture implementer", "--role", "implement",
  "--base", base, "--head", head, "--paths", apiManifest, webManifest, "--single-writer",
]).trim();
writeFileSync(paths.rationale, JSON.stringify({
  schemaVersion: DEPENDENCY_RECEIPT_VERSION,
  entries: [{
    row: { manifestPath: apiManifest, name: "kleur", fromSection: null, toSection: "dependencies" },
    contributionRecordId, text: "Colorize the workspace terminal output.",
  }],
}));
const compare = (from, to) => ["dependency-receipt", "--task", fixtureTask, "--base", from, "--head", to];
const main = [...compare(base, head), "--rationale", paths.rationale];
const before = state();
invoke([...main, "--out", paths.main]);
assert.deepEqual(state(), before);

const receipt = dependencyReceiptSchema.parse(JSON.parse(readFileSync(paths.main, "utf8")));
assert.deepEqual(receipt, {
  kind: "dependency-receipt", schemaVersion: 1, taskId: fixtureTask, sessionId, baseHead: base, head,
  comparison: { status: "complete", outcome: "dependency-changes" },
  manifests: [
    { path: apiManifest, status: "observed", change: "modified", dependencies: [
      { name: "kleur", change: "added", before: null, after: { section: "dependencies", specifier: "^4.1.5" },
        rationale: { status: "declared", declaredBy: "operator", text: "Colorize the workspace terminal output.",
          contribution: { recordId: contributionRecordId, tool: "Fixture implementer", attribution: "declared" } } },
      { name: "tsx", change: "removed", before: { section: "devDependencies", specifier: "~4.1.0" }, after: null,
        rationale: { status: "missing" } },
      { name: "vitest", change: "updated", before: { section: "devDependencies", specifier: "^3.1.0" },
        after: { section: "devDependencies", specifier: "^4.1.0" }, rationale: { status: "missing" } },
    ] },
    { path: webManifest, status: "observed", change: "modified", dependencies: [
      { name: "left-pad", change: "moved", before: { section: "dependencies", specifier: "1.3.0" },
        after: { section: "devDependencies", specifier: "~1.3.1" }, rationale: { status: "missing" } },
    ] },
  ],
  lockfiles: [],
});
invoke([...main, "--out", paths.main], 3);
assert.equal(invoke(main), readFileSync(paths.main, "utf8"));
const unavailable = dependencyReceiptSchema.parse(JSON.parse(invoke(compare("f".repeat(40), head), 3)));
assert.deepEqual(unavailable.comparison, { status: "unavailable", reasonCode: "SOURCE_UNAVAILABLE" });
assert.deepEqual(unavailable.manifests, []);
assert.deepEqual(state(), before);

git("switch", "-c", "partial-receipt-fixture");
write(webManifest, {
  name: "fixture-web", description: "x".repeat(MAX_DEPENDENCY_MANIFEST_BYTES), devDependencies: { "left-pad": "~1.3.1" },
});
const partialHead = commit("Make one committed manifest exceed the inspection limit");
const partialRecordId = invoke([
  "contribution", "record-edit", "--task", fixtureTask, "--tool", "Fixture implementer", "--role", "implement",
  "--base", base, "--head", partialHead, "--paths", apiManifest, webManifest, "--single-writer",
]).trim();
const partialRow = { manifestPath: webManifest, name: "left-pad", fromSection: "dependencies", toSection: "devDependencies" };
const partialText = "Keep this dependency in development.";
const mainRationale = JSON.parse(readFileSync(paths.rationale, "utf8")).entries[0];
writeFileSync(paths.partialRationale, JSON.stringify({
  schemaVersion: DEPENDENCY_RECEIPT_VERSION,
  entries: [{ row: partialRow, contributionRecordId: partialRecordId, text: partialText },
    { ...mainRationale, contributionRecordId: partialRecordId }],
}));
const beforePartial = state();
const partialArgs = [...compare(base, partialHead), "--rationale", paths.partialRationale];
const partialJson = invoke(partialArgs, 3);
const partial = dependencyReceiptSchema.parse(JSON.parse(partialJson));
const partialContribution = { recordId: partialRecordId, tool: "Fixture implementer", attribution: "declared" };
const [apiResult] = receipt.manifests;
const expectedApi = { ...apiResult, dependencies: apiResult.dependencies.map((row) => row.rationale.status === "declared"
  ? { ...row, rationale: { ...row.rationale, contribution: partialContribution } }
  : row) };
assert.deepEqual(partial.comparison, { status: "partial", reasonCode: "MANIFEST_EVIDENCE_GAPS" });
assert.deepEqual(partial.manifests, [expectedApi, {
  path: webManifest, status: "unavailable", gaps: [{ endpoint: "head", reasonCode: "MANIFEST_OVERSIZED" }],
}]);
assert.deepEqual(partial.unverifiableRationales, [{
  row: partialRow, status: "unverifiable", reasonCode: "MANIFEST_UNAVAILABLE", declaredBy: "operator",
  text: partialText, contribution: partialContribution,
}]);
assert.equal(invoke([...partialArgs, "--out", paths.partial], 3), "");
assert.equal(readFileSync(paths.partial, "utf8"), partialJson);
assert.deepEqual(state(), beforePartial);
git("switch", "main");

writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n# synthetic lock change\n");
const lockHead = commit("Change only the lockfile");
const beforeLock = state();
invoke([...compare(head, lockHead), "--out", paths.lockfileOnly]);
const lockOnly = dependencyReceiptSchema.parse(JSON.parse(readFileSync(paths.lockfileOnly, "utf8")));
assert.deepEqual(lockOnly.comparison, { status: "complete", outcome: "lockfile-only" });
assert.deepEqual(lockOnly.lockfiles, ["pnpm-lock.yaml"]);
assert.deepEqual(lockOnly.manifests, []);
assert.deepEqual(state(), beforeLock);

write("package.json", { name: "dependency-receipt-fixture", private: true, workspaces: ["packages/*"], description: "Metadata only" });
writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n# second synthetic lock change\n");
const metadataHead = commit("Change manifest metadata and lockfile");
const beforeMetadata = state();
invoke([...compare(lockHead, metadataHead), "--out", paths.manifestMetadata]);
const metadata = dependencyReceiptSchema.parse(JSON.parse(readFileSync(paths.manifestMetadata, "utf8")));
assert.deepEqual(metadata.comparison, { status: "complete", outcome: "no-supported-dependency-changes" });
assert.deepEqual(metadata.lockfiles, ["pnpm-lock.yaml"]);
assert.deepEqual(metadata.manifests, [{ path: "package.json", status: "observed", change: "modified", dependencies: [] }]);
assert.deepEqual(state(), beforeMetadata);

write(apiManifest, { dependencies: { "working-tree-only": "9.9.9" } });
git("add", "--", apiManifest);
write(webManifest, { dependencies: { "unstaged-only": "9.9.9" } });
const dirty = state();
assert.notEqual(dirty.status, "");
assert.equal(invoke(main), readFileSync(paths.main, "utf8"));
assert.deepEqual(state(), dirty);
log(JSON.stringify({
  node: process.version, root, taskId: fixtureTask, sessionId, contributionRecordId,
  base, head, partialHead, partialRecordId, lockHead, metadataHead, paths,
  results: { manifestCount: receipt.manifests.length, dependencyChanges: 4, linkedRationales: 1, missingRationales: 3,
    lockfileOnly: true, manifestMetadataOnly: true, dirtyComparisonByteIdentical: true,
    partialComparisonExit: 3, preservedPartialRows: 3, unverifiableRationales: 1,
    unavailableComparisonExit: 3, overwriteExit: 3, preservedState: true },
}, null, 2));
