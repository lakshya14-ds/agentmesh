import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { gradeArm } from "./grade.mjs";

const prompt = "Task and checked-out commit";
const report = "{}";
const response = "# Review\n\n### Next action\nRerun the approved unit check.\n\n### Tools used\nNone.\n";
const grade = {
  fingerprint: createHash("sha256").update(JSON.stringify([prompt, response, report])).digest("hex"),
  correct_next_action: true,
  grading_notes: "The unit check is the first recommendation.",
};

function completedArm(durationMs) {
  return {
    record: {
      pair_id: "P1",
      arm: "agentmesh",
      run_status: "completed",
      attempt: 1,
      attempt_durations_ms: [durationMs],
      final_duration_ms: durationMs,
    },
    response_text: response,
    attempts: [{ text: response, durationMs, error: null }],
  };
}

test("derives timing and the verbatim next action from the reviewed raw reply", () => {
  for (const durationMs of [123, 341]) {
    const raw = completedArm(durationMs);
    expect(gradeArm(raw, grade, prompt, report)).toMatchObject({
      first_correct_action_ms: durationMs,
      response_excerpt: "Rerun the approved unit check.",
      prompt_path: "bench/responses/P1_agentmesh_prompt.md",
    });
    expect(raw.record).not.toHaveProperty("first_correct_action_ms");
  }
});

test("leaves first-correct-action timing empty for a wrong first recommendation", () => {
  const raw = completedArm(123);
  const row = gradeArm(raw, { ...grade, correct_next_action: false }, prompt, report);
  expect(row.first_correct_action_ms).toBeNull();
  expect(row.final_duration_ms).toBe(123);
});

test("rejects an empty probe reply even if marked completed", () => {
  const raw = completedArm(123);
  raw.response_text = "";
  raw.attempts[0].text = "";
  expect(() => gradeArm(raw, grade, prompt, report)).toThrow("no completed non-empty reply");
});

test("rejects mismatched evidence or inconsistent timing", () => {
  const raw = completedArm(123);
  expect(() => gradeArm(raw, grade, "Different prompt", report)).toThrow("does not match the reviewed evidence");
  raw.record.final_duration_ms = 124;
  expect(() => gradeArm(raw, grade, prompt, report)).toThrow("inconsistent recorded attempt timings");
});
