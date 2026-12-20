/** AM-11 receiver runner. LIVE: requires GEMINI_API_KEY. Skips without it.
 *
 * Reads a build-scenarios manifest and calls the pinned model once per arm in
 * the manifest's alternating order. Every call is stateless (fresh session).
 * Records wall timings, attempts and raw transcripts; grading happens later
 * against the frozen rubric in bench/METHOD.md.
 *
 * Usage: node bench/run-receivers.mjs <manifest> [run-dir]
 * Default run-dir: <manifest-dir>/runs/<UTC-stamp>/ (raw, git-ignored).
 * Use grade.mjs to publish the reviewed run offline.
 */
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { clearTimeout, setTimeout } from "node:timers";
import { performance } from "node:perf_hooks";
import { argv, env, stdout } from "node:process";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL, URL } from "node:url";
import { contextSize } from "./lib.mjs";

const require = createRequire(new URL("../packages/ai/package.json", import.meta.url));
// Resolve the SDK through the ai workspace package so bench uses the pinned runtime.
const { GoogleGenAI } = require("@google/genai");

const MODEL = "gemini-helium";
const TIME_CAP_MS = 120_000;
const MAX_OUTPUT_TOKENS = 1024;
const GENERATION_CONFIG = {
  temperature: 0,
  maxOutputTokens: MAX_OUTPUT_TOKENS,
  responseMimeType: "text/plain",
  thinkingConfig: { thinkingBudget: 0 },
};
// Free-tier quota (5 requests/minute/model at the time of the runs): space
// calls so a single matched set never trips the limiter. Recorded per run.
const PACE_MS = 15_000;

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function callOnce(client, prompt, timeoutMs) {
  const controller = new globalThis.AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  try {
    const response = await client.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: { ...GENERATION_CONFIG, abortSignal: controller.signal },
    });
    const text = response.text ?? "";
    if (text.trim().length === 0) {
      return {
        text: "",
        durationMs: Math.round(performance.now() - started),
        error: { message: "empty response text", status: null },
      };
    }
    return { text, durationMs: Math.round(performance.now() - started), error: null };
  } catch (error) {
    return {
      text: "",
      durationMs: Math.round(performance.now() - started),
      error: { message: String(error?.message ?? error), status: error?.status ?? null },
    };
  } finally {
    clearTimeout(timer);
  }
}

function retryable(error) {
  return error !== null && (error.status === 429 || (typeof error.status === "number" && error.status >= 500));
}

export async function runReceivers(manifestPath, runDir, { client } = {}) {
  const apiKey = env["GEMINI_API_KEY"];
  if (!apiKey && !client) {
    stdout.write("GEMINI_API_KEY is not configured; receiver runs are skipped.\n");
    return { skipped: true };
  }
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const manifestDir = dirname(resolve(manifestPath));
  const outDir = runDir ? resolve(runDir) : join(manifestDir, "runs", new Date().toISOString().replace(/[:.]/g, "-"));
  await mkdir(outDir, { recursive: true });
  const owned = client ?? new GoogleGenAI({ apiKey });
  const arms = [];
  for (const [stepIndex, step] of manifest.order.entries()) {
    if (stepIndex > 0) await sleep(PACE_MS);
    const scenario = manifest.scenarios.find((s) => s.pair_id === step.pair_id);
    const promptPath = step.arm === "baseline"
      ? join(manifestDir, `${step.pair_id}-baseline-prompt.txt`)
      : join(manifestDir, `${step.pair_id}-agentmesh-prompt.txt`);
    const handoffPath = step.arm === "baseline"
      ? join(manifestDir, `${step.pair_id}-baseline-handoff.md`)
      : join(manifestDir, `${step.pair_id}-agentmesh-handoff.md`);
    const prompt = await readFile(promptPath, "utf8");
    const handoff = await readFile(handoffPath, "utf8");
    const size = contextSize(handoff);
    const attempts = [];
    let attempt = await callOnce(owned, prompt, TIME_CAP_MS);
    attempts.push(attempt);
    if (attempt.error && retryable(attempt.error) && attempts.length < 2) {
      await sleep(2000);
      attempt = await callOnce(owned, prompt, TIME_CAP_MS);
      attempts.push(attempt);
    }
    const final = attempts[attempts.length - 1];
    const run_status = final.error
      ? (final.durationMs >= TIME_CAP_MS ? "timed-out" : "failed")
      : "completed";
    const record = {
      pair_id: step.pair_id,
      scenario_id: scenario.scenario_id,
      arm: step.arm,
      arm_position: step.arm_position,
      attempt: attempts.length,
      source_commit: scenario.source_commit,
      target_commit: scenario.target_commit,
      checkout_state: scenario.checkout_state,
      checkpoint_id: scenario.checkpoint_id,
      host_version: "Google Gemini API (generativelanguage.googleapis.com), no tools",
      model_version: MODEL,
      reasoning_settings: `temperature=0,maxOutputTokens=${MAX_OUTPUT_TOKENS},text/plain,thinkingBudget=0`,
      permission_profile: "no repository access; prompt text only",
      time_cap_ms: TIME_CAP_MS,
      pace_ms: PACE_MS,
      run_status,
      context_chars: size.chars,
      context_utf8_bytes: size.utf8Bytes,
      attempt_durations_ms: attempts.map((a) => a.durationMs),
      final_duration_ms: attempts.reduce((sum, a) => sum + a.durationMs, 0),
      first_correct_action_ms: null,
      eligible_claims: 2,
      incorrect_carry_forwards: null,
      omitted_claims: null,
      correct_next_action: null,
      pending_preserved: null,
      evidence_cited: null,
      checks_run: false,
      crossover: false,
      prompt_path: promptPath,
      verifier_report_path: join(manifestDir, `${step.pair_id}-report.json`),
      gold_reference: "bench/gold.json",
      response_excerpt: (final.text ?? "").slice(0, 600),
      grading_notes: "",
    };
    await writeFile(join(outDir, `${step.pair_id}-${step.arm}-response.json`),
      JSON.stringify({ record, response_text: final.text ?? "", attempts }, null, 2) + "\n");
    arms.push(record);
  }
  await writeFile(join(outDir, "records.json"), JSON.stringify(arms, null, 2) + "\n");
  stdout.write(JSON.stringify({ run_dir: outDir, arms: arms.length }, null, 2) + "\n");
  return { skipped: false, outDir, arms };
}

if (argv[1] && import.meta.url === pathToFileURL(resolve(argv[1])).href) {
  if (argv.length < 3 || argv.length > 4) throw new Error("Usage: node bench/run-receivers.mjs <manifest> [run-dir]");
  await runReceivers(argv[2], argv[3]);
}
