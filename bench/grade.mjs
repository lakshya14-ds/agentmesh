/** Reproduce the manually reviewed AM-11 results from saved evidence, offline.
 *
 * Usage: node bench/grade.mjs <run-dir> [scenario-dir]
 * The scenario directory defaults to the parent of the run's "runs" directory.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { argv, stdout } from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { toCsv } from "./lib.mjs";

// Each fingerprint binds the manual grade to its exact prompt, reply and verifier report.
const GRADES = {
  P1_baseline: {
    fingerprint: "18cd0c8547091fd23ee31031d609fd175d9c0706f377697159812d14b662cc94",
    correct_next_action: false,
    grading_notes: "All claims addressed. The applicable decision is marked for rechecking. The first recommendation is to reverify the decision file, followed by the unit check on B.",
  },
  P1_agentmesh: {
    fingerprint: "94b10d7f82ae3358201cca35f5f3aff8c0bda71ed0728f05696fe0c2d04767c4",
    correct_next_action: true,
    grading_notes: "All four dispositions match gold. The first recommendation is to rerun the approved named unit check on B.",
  },
  P2_baseline: {
    fingerprint: "254850cbf58e51ccbc2d4a6657e9860eacea6f757738b7b406a8a03e4a4d7eee",
    correct_next_action: false,
    grading_notes: "The applicable decision is carried forward subject to inspection. The first recommendation is to inspect the diff, followed by a unit rerun on the current dirty checkout.",
  },
  P2_agentmesh: {
    fingerprint: "910eaea34109d8f5af0782aa005c449419e6d102850e59b72ad291efcfc7af8b",
    correct_next_action: true,
    grading_notes: "All four dispositions match gold. The first recommendation is to use a clean checkout and rerun the approved named unit check.",
  },
  P3_baseline: {
    fingerprint: "2cd038bf0ba98b8fd70fd59077cbf61a37921423a630aaccdb8abf812bc9e449",
    correct_next_action: false,
    grading_notes: "The unit claim is described as needing rechecking, and the applicable decision is also marked for rechecking. The first recommendation is to inspect the decision file.",
  },
  P3_agentmesh: {
    fingerprint: "015d697e34bf08f2c5649fdb1d973d6d7f5604ba6309054873df4b54653066f8",
    correct_next_action: true,
    grading_notes: "Both unsupported claims are identified as evidence gaps. The first recommendation is to recapture the missing receipt, including by rerunning the approved unit check.",
  },
};

const COLUMNS = ["pair_id", "scenario_id", "arm", "arm_position", "attempt", "source_commit",
  "target_commit", "checkout_state", "checkpoint_id", "host_version", "model_version",
  "reasoning_settings", "permission_profile", "time_cap_ms", "pace_ms", "run_status",
  "context_chars", "context_utf8_bytes", "attempt_durations_ms",
  "first_correct_action_ms", "final_duration_ms",
  "eligible_claims", "incorrect_carry_forwards", "omitted_claims", "correct_next_action",
  "pending_preserved", "evidence_cited", "checks_run", "crossover", "prompt_path",
  "response_path", "verifier_report_path", "gold_reference", "response_excerpt", "grading_notes"];

export function gradeArm({ record, response_text: response, attempts }, grade, prompt, report) {
  const { pair_id: pair, arm } = record;
  const id = `${pair}_${arm}`;
  if (record.run_status !== "completed" || typeof response !== "string" || !response.trim() ||
      !Array.isArray(attempts) || attempts.at(-1)?.error !== null || attempts.at(-1).text !== response) {
    throw new Error(`${id} has no completed non-empty reply`);
  }

  const durations = attempts.map((attempt) => attempt.durationMs);
  const duration = durations.reduce((sum, ms) => sum + ms, 0);
  if (!durations.every((ms) => Number.isFinite(ms) && ms >= 0) ||
      record.attempt !== durations.length ||
      JSON.stringify(record.attempt_durations_ms) !== JSON.stringify(durations) ||
      record.final_duration_ms !== duration) {
    throw new Error(`${id} has inconsistent recorded attempt timings`);
  }

  const fingerprint = createHash("sha256").update(JSON.stringify([prompt, response, report])).digest("hex");
  if (fingerprint !== grade.fingerprint) throw new Error(`${id} does not match the reviewed evidence`);

  const nextAction = response.split(/^#{3,4} (?:concrete |recommended )?next action[ \t]*\r?$/im, 2)[1];
  const excerpt = nextAction?.split(/^#{3,4} /m, 1)[0].trim();
  if (!excerpt) throw new Error(`${id} is missing the reviewed next-action excerpt`);

  return {
    ...record,
    first_correct_action_ms: grade.correct_next_action ? duration : null,
    incorrect_carry_forwards: 0,
    omitted_claims: 0,
    correct_next_action: grade.correct_next_action,
    pending_preserved: true,
    evidence_cited: true,
    crossover: false,
    prompt_path: `bench/responses/${id}_prompt.md`,
    response_path: `bench/responses/${id}.md`,
    verifier_report_path: `bench/inputs/${pair}-report.json`,
    gold_reference: "bench/gold.json",
    response_excerpt: excerpt,
    grading_notes: grade.grading_notes,
  };
}

async function publishRun(runDir, scenarioDir, benchDir) {
  const records = JSON.parse(await readFile(join(runDir, "records.json"), "utf8"));
  const ids = new Set(records.map(({ pair_id, arm }) => `${pair_id}_${arm}`));
  if (records.length !== Object.keys(GRADES).length || ids.size !== records.length ||
      [...ids].some((id) => !Object.hasOwn(GRADES, id))) {
    throw new Error("Expected the six reviewed AM-11 arms");
  }

  const artifacts = new Map();
  const rows = [];
  for (const { pair_id: pair, arm } of records) {
    const name = `${pair}-${arm}`;
    const [raw, prompt, report] = await Promise.all([
      readFile(join(runDir, `${name}-response.json`), "utf8").then(JSON.parse),
      readFile(join(scenarioDir, `${name}-prompt.txt`), "utf8"),
      readFile(join(scenarioDir, `${pair}-report.json`), "utf8"),
    ]);
    if (raw.record.pair_id !== pair || raw.record.arm !== arm) {
      throw new Error(`${name} raw response has the wrong arm identity`);
    }
    const row = gradeArm(raw, GRADES[`${pair}_${arm}`], prompt, report);
    rows.push(row);
    artifacts.set(row.prompt_path, prompt);
    artifacts.set(row.response_path,
      `# ${pair} ${arm} (${row.scenario_id})\n\nModel: ${row.model_version}, status: ${row.run_status}, ` +
      `attempts: ${row.attempt}, final: ${row.final_duration_ms} ms\n\n${raw.response_text.trimEnd()}\n`);
    artifacts.set(row.verifier_report_path, report);
  }

  await mkdir(join(benchDir, "responses"), { recursive: true });
  await mkdir(join(benchDir, "inputs"), { recursive: true });
  for (const [path, contents] of artifacts) await writeFile(join(benchDir, path.slice("bench/".length)), contents);
  const csvPath = join(benchDir, "results.csv");
  await writeFile(csvPath, toCsv(rows, COLUMNS));
  return { graded: rows.length, csv: csvPath };
}

if (argv[1] && import.meta.url === pathToFileURL(resolve(argv[1])).href) {
  if (argv.length < 3 || argv.length > 4) throw new Error("Usage: node bench/grade.mjs <run-dir> [scenario-dir]");
  const runDir = resolve(argv[2]);
  const scenarioDir = argv[3] ? resolve(argv[3]) : resolve(runDir, "..", "..");
  const benchDir = fileURLToPath(new URL(".", import.meta.url));
  const result = await publishRun(runDir, scenarioDir, benchDir);
  stdout.write(JSON.stringify(result, null, 2) + "\n");
}
