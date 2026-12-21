import { AssertionError } from "node:assert";
import { writeFile } from "node:fs/promises";
import { relative } from "node:path";

type TestEvent = {
  type: string;
  data: {
    name?: string;
    file?: string;
    nesting?: number;
    skip?: boolean | string;
    todo?: boolean | string;
    success?: boolean;
    counts?: { tests: number };
    details?: { type?: string; error?: { failureType?: string; cause?: unknown } };
  };
};

/** Runs in Node's test runner. Test stdout and stderr are never used as observations. */
export default async function* replayReporter(events: AsyncIterable<TestEvent>) {
  const destination = process.env["AGENTMESH_REPLAY_OBSERVATION"];
  const testFile = process.env["AGENTMESH_REPLAY_TEST_FILE"];
  if (!destination || !testFile) throw new Error("Replay reporter needs a private output and selected file");
  const tests: Array<{ name: string; status: string }> = [];
  let complete: { success: boolean; count: number } | null = null;
  let unsupported = false;
  let executionFailure = false;
  for await (const { type, data } of events) {
    if (type === "test:summary" && data.file === undefined &&
        typeof data.success === "boolean" && data.counts) {
      complete = { success: data.success, count: data.counts.tests };
    }
    if (type !== "test:pass" && type !== "test:fail") continue;
    const failure = data.details?.error;
    const assertion = failure?.failureType === "testCodeFailure" && failure.cause instanceof AssertionError &&
      failure.cause.code === "ERR_ASSERTION";
    if (type === "test:fail" && !assertion) executionFailure = true;
    if (data.nesting !== 0 || data.details?.type !== "test" || !data.file ||
        relative(testFile, data.file) !== "" || !data.name || data.name.length > 128 || tests.length === 128) {
      unsupported = true;
      continue;
    }
    tests.push({
      name: data.name,
      status: data.skip || data.todo ? "skipped" : type === "test:pass" ? "passed" : assertion ? "assertion-failed" : "failed",
    });
  }
  await writeFile(destination, JSON.stringify({ complete, unsupported, executionFailure, tests }), { flag: "wx", mode: 0o600 });
  yield "";
}
