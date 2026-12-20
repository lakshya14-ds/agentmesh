import assert from "node:assert/strict";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyReportSchema } from "@agentmesh/contracts";

// Called only by the trusted demo generator with freshly produced fixture records.
export function compareAtMerge({ baseline, receiving, left, right, ids, commits, git, mesh, report }) {
  git(baseline, "switch", "--detach", commits.c);
  mesh(baseline, ["init"]);
  const state = cwd => join(cwd, ".agentmesh");
  for (const file of ["checks.json", "unit.mjs"]) {
    copyFileSync(join(state(receiving), file), join(state(baseline), file));
  }
  const baselines = [left, right].map((source, i) => {
    const checkpointFile = join("checkpoints", ids[i] + ".json");
    copyFileSync(join(state(source), checkpointFile), join(state(baseline), checkpointFile));
    const checkpoint = JSON.parse(readFileSync(join(state(source), checkpointFile)));
    for (const id of new Set(checkpoint.claims.flatMap(claim => claim.evidenceIds))) {
      const evidenceFile = join("evidence", id + ".json");
      copyFileSync(join(state(source), evidenceFile), join(state(baseline), evidenceFile));
    }
    const verified = verifyReportSchema.parse(JSON.parse(mesh(baseline, ["verify", ids[i]])));
    assert.deepEqual(verified.targetCheckout, report.targetCheckout);
    return { checkpoint, verified };
  });
  const recommendations = baselines.flatMap(({ checkpoint, verified }) =>
    verified.results.filter(row => row.reasonCode === "TEST_COMMIT_CHANGED")
      .map(row => checkpoint.claims.find(claim => claim.id === row.claimId).namedCheck));
  const names = [...new Set(recommendations)];
  assert.deepEqual(names, ["unit"]);
  const baselineAttempt = JSON.parse(mesh(baseline, ["check", "--name", names[0]], 1));
  const attempt = report.receivingAttempt;
  assert.equal(baselineAttempt.checkConfigFingerprint, attempt.receipt.checkConfigFingerprint);
  for (const receipt of [baselineAttempt, attempt.receipt]) {
    assert.equal(receipt.startCheckout.head, commits.c);
    assert.deepEqual(receipt.startCheckout, receipt.endCheckout);
    assert.equal(receipt.startCheckout.worktreeState, "clean");
    assert.equal(receipt.outcome.status, "failed");
  }
  assert.match(readFileSync(join(baseline, baselineAttempt.localLogRef), "utf8"), /Default 8 exceeds maximum 6/);
  assert.equal(attempt.reasonCode, "NO_VALID_PASS");
  function observe(rows, slots, proposed, distinct, cwd, receipt) {
    const checked = rows.map((row, index) => ({
      source: slots[index], id: row.claimId, reason: row.reasonCode, status: row.status,
      evidenceIds: row.supportingEvidenceIds,
    }));
    const incorrectlyResolved = checked.filter(row => row.status === "applicable" && row.id !== "decision").length;
    return { recommendations: proposed, distinctChecks: distinct, approvedInvocations:
      readFileSync(join(state(cwd), "invocations"), "utf8").trim().split("\n").filter(Boolean).length,
      receiptId: receipt.id, outcome: receipt.outcome.status,
      openRows: checked.filter(row => row.status !== "applicable").length, incorrectlyResolved, rows: checked };
  }
  const results = baselines.flatMap(({ verified }) => verified.results);
  const slots = baselines.flatMap(({ verified }, i) => verified.results.map(() => i === 0 ? "left" : "right"));
  const grouped = Object.values(report.sources).flatMap(source => source.results.map(row => row.result));
  const baselineMetrics = observe(results, slots, recommendations.length, names.length, baseline, baselineAttempt);
  const reconciliation = observe(grouped, slots, report.checkGroups.length, report.checkGroups.length, receiving, attempt.receipt);
  assert.deepEqual(baselineMetrics.rows, reconciliation.rows);
  for (const arm of [baselineMetrics, reconciliation]) {
    assert.equal(arm.approvedInvocations, 1);
    assert.equal(arm.incorrectlyResolved, 0);
    assert.equal(arm.openRows, 6);
  }
  return { target: commits.c, checkpoints: ids, checkFingerprint: baselineAttempt.checkConfigFingerprint,
    baseline: baselineMetrics, reconciliation };
}
