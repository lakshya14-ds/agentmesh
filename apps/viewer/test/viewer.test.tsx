// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { VerifyReport } from "@agentmesh/contracts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import invalidVersionRaw from "../../../packages/contracts/fixtures/v1/report.invalid-version.json?raw";
import missingEvidenceRaw from "../../../packages/contracts/fixtures/v1/report.missing-evidence.json?raw";
import reconciliationRaw from "../../../packages/contracts/fixtures/reconciliation/v1/report.valid.json?raw";
import validReportRaw from "../../../packages/contracts/fixtures/v1/report.valid.json?raw";
import p1ReportRaw from "../../../bench/inputs/P1-report.json?raw";
import { App } from "../src/App.js";
import { MAX_REPORT_BYTES } from "../src/report-loader.js";

const FIXTURES = {
  "report.valid": validReportRaw,
  "report.missing-evidence": missingEvidenceRaw,
  "report.invalid-version": invalidVersionRaw,
} as const;

function readFixtureRaw(name: keyof typeof FIXTURES): string {
  return FIXTURES[name];
}

function makeJsonFile(content: string, name: string): File {
  return new File([content], name, { type: "application/json" });
}

function getFileInput(): HTMLInputElement {
  return screen.getByLabelText("Import local JSON report file");
}

afterEach(() => {
  cleanup();
});

describe("AgentMesh report viewer", () => {
  it("imports a matched reconciliation and recovers from a broken group reference", async () => {
    render(<App />);
    const file = (text: string) => fireEvent.change(getFileInput(), { target: { files: [makeJsonFile(text, "review.json")] } });
    const broken = JSON.parse(reconciliationRaw);
    broken.checkGroups[0].members[0].claimId = "absent";
    file(JSON.stringify(broken));
    expect(await screen.findByRole("heading", { name: "Report failed v1 schema validation" })).toBeInTheDocument();
    file(reconciliationRaw);
    expect(await screen.findByRole("heading", { name: "unit · Resolved" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "right source" })).toHaveTextContent("TEST_COMMIT_CHANGED");
    expect(screen.getByText("unit · passed")).toBeInTheDocument();
  });

  it("keeps eligibility unknown when receiving inspection is incomplete", async () => {
    const report = JSON.parse(reconciliationRaw);
    report.inspection = "incomplete";
    report.checkGroups = [];
    delete report.receivingAttempt;
    render(<App />);
    const file = makeJsonFile(JSON.stringify(report), "partial.json");
    fireEvent.change(getFileInput(), { target: { files: [file] } });
    expect(await screen.findByText("Check eligibility could not be established.")).toBeInTheDocument();
    expect(screen.queryByText("No eligible checks on this checkout.")).not.toBeInTheDocument();
  });

  it("starts with clear initial load actions and no fabricated rows", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Open a verified AgentMesh JSON report" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import JSON report" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Load bundled sample" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Claim results" })).not.toBeInTheDocument();
  });

  it("loads the bundled sample, marks it synthetic, and supports keyboard inspection and focus return", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getAllByRole("button", { name: "Load bundled sample" })[0]!);

    expect(screen.getByText(/Bundled sample loaded/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Resume the limit change" })).toBeInTheDocument();
    expect(screen.getByText("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBeInTheDocument();
    expect(screen.getByText("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Loaded bundled sample report with 4 claim results/i);

    const staleRow = screen.getByRole("button", { name: /TEST_COMMIT_CHANGED/i });
    staleRow.focus();
    await user.keyboard("{Enter}");

    const detailHeading = screen.getByRole("heading", { name: "Claim details" });
    expect(detailHeading).toHaveFocus();

    const detailPanel = document.getElementById("claim-detail-panel")!;
    expect(within(detailPanel).getByText("claim-unit-pass")).toBeInTheDocument();
    expect(within(detailPanel).getByText("test-passed")).toBeInTheDocument();
    expect(within(detailPanel).getByText("TEST_COMMIT_CHANGED")).toBeInTheDocument();
    expect(within(detailPanel).getByText("run-unit-a")).toBeInTheDocument();
    expect(
      within(detailPanel).getByText("Rerun the approved unit check on the receiving checkout."),
    ).toBeInTheDocument();
    expect(within(detailPanel).getByText(/Recommendation only/i)).toBeInTheDocument();

    // Return to results via Back button and verify focus returns to the stale row.
    await user.click(within(detailPanel).getByRole("button", { name: "Back to results" }));
    expect(staleRow).toHaveFocus();

    // Open again and return via Escape.
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Claim details" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(staleRow).toHaveFocus();
  });

  it("imports report.missing-evidence.json, distinguishes empty filter result, and shows absent evidence", async () => {
    const user = userEvent.setup();
    render(<App />);

    const file = makeJsonFile(readFixtureRaw("report.missing-evidence"), "missing-evidence.json");
    await user.upload(getFileInput(), file);

    expect(await screen.findByText(/Imported local file:/i)).toBeInTheDocument();
    expect(screen.getByText("missing-evidence.json")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Imported missing-evidence\.json with 1 claim results/i);

    await user.click(screen.getByRole("button", { name: /claim-manual/i }));
    const detailPanel = document.getElementById("claim-detail-panel")!;
    expect(
      within(detailPanel).getByText("No supporting evidence IDs recorded for this claim."),
    ).toBeInTheDocument();

    const filterNav = screen.getByRole("navigation", { name: "Filter claims by status" });
    await user.click(within(filterNav).getByRole("button", { name: /^Applicable\s*0$/i }));
    expect(screen.getByText(/No claims match the/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all 1 claims" }));
    expect(screen.getByRole("button", { name: /claim-manual/i })).toBeInTheDocument();
  });

  it("distinguishes an empty valid report from an empty filter result", async () => {
    const user = userEvent.setup();
    render(<App />);

    const base = JSON.parse(readFixtureRaw("report.valid")) as Record<string, unknown>;
    base.results = [];
    await user.upload(getFileInput(), makeJsonFile(JSON.stringify(base), "empty.json"));

    expect(await screen.findByText("This valid report has no claim results.")).toBeInTheDocument();
  });

  it("renders unknown target checkout, absent branch name, additional reason codes, and absent next action", async () => {
    const user = userEvent.setup();
    render(<App />);

    const base = JSON.parse(readFixtureRaw("report.valid")) as {
      sourceCheckout: Record<string, unknown>;
      targetCheckout: Record<string, unknown>;
      results: Array<Record<string, unknown>>;
    };
    delete base.sourceCheckout.branch;
    base.targetCheckout = { head: null, worktreeState: "unknown" };
    base.results[1] = {
      ...base.results[1],
      additionalReasonCodes: ["CHECKOUT_DIRTY"],
    };
    delete base.results[0]!.nextAction;

    await user.upload(getFileInput(), makeJsonFile(JSON.stringify(base), "unknown-target.json"));

    expect(await screen.findByText("Unknown receiving checkout")).toBeInTheDocument();
    expect(screen.getByText("Branch not recorded")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /TEST_COMMIT_CHANGED/i }));
    let detailPanel = document.getElementById("claim-detail-panel")!;
    expect(within(detailPanel).getByText("CHECKOUT_DIRTY")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /FILE_UNCHANGED/i }));
    detailPanel = document.getElementById("claim-detail-panel")!;
    expect(within(detailPanel).getByText("No next action recorded.")).toBeInTheDocument();
  });

  it("renders hostile-looking text strictly as plain text with zero injected elements", async () => {
    const user = userEvent.setup();
    render(<App />);

    const hostileText = `<script>alert("xss")</script> <img src=x onerror="alert(1)"> [click](javascript:alert(2))`;
    const base = JSON.parse(readFixtureRaw("report.valid")) as {
      task: { title: string; goal: string };
      results: Array<{ text: string; nextAction?: string }>;
    };
    base.task.title = hostileText;
    base.results[3]!.text = hostileText;

    await user.upload(getFileInput(), makeJsonFile(JSON.stringify(base), "hostile.json"));

    expect(await screen.findByRole("heading", { name: hostileText })).toBeInTheDocument();
    expect(document.querySelectorAll("script").length).toBe(0);
    expect(document.querySelectorAll("img").length).toBe(0);
    expect(document.querySelectorAll("a[href^='javascript:']").length).toBe(0);
  });

  it("shows clear errors for invalid JSON, unsupported version, missing field, and recovers without refresh", async () => {
    const user = userEvent.setup();
    render(<App />);

    // First load a valid report so we verify an invalid file clears prior rows.
    await user.click(screen.getAllByRole("button", { name: "Load bundled sample" })[0]!);
    expect(screen.getByRole("heading", { name: "Claim results" })).toBeInTheDocument();

    // 1. Invalid JSON
    await user.upload(getFileInput(), makeJsonFile("not valid json {", "broken.json"));
    expect(await screen.findByRole("heading", { name: "Invalid JSON file" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Claim results" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/Invalid JSON file/i);

    // 2. Unsupported schema version
    await user.upload(
      getFileInput(),
      makeJsonFile(readFixtureRaw("report.invalid-version"), "v2.json"),
    );
    expect(
      await screen.findByRole("heading", { name: "Unsupported report schema version" }),
    ).toBeInTheDocument();
    expect(screen.getByText("schemaVersion")).toBeInTheDocument();

    // 3. Missing required field
    const missing = JSON.parse(readFixtureRaw("report.valid")) as { task: Record<string, unknown> };
    delete missing.task.goal;
    await user.upload(getFileInput(), makeJsonFile(JSON.stringify(missing), "no-goal.json"));
    expect(
      await screen.findByRole("heading", { name: "Missing required report field" }),
    ).toBeInTheDocument();
    expect(screen.getByText("task.goal")).toBeInTheDocument();

    // 4. Recover cleanly by loading bundled sample without refreshing.
    await user.click(screen.getAllByRole("button", { name: "Load bundled sample" })[0]!);
    expect(screen.getByRole("heading", { name: "Resume the limit change" })).toBeInTheDocument();
  });

  it("rejects oversized files before reading and ignores stale pending reads", async () => {
    render(<App />);
    const input = getFileInput();

    // Oversized file must not invoke text().
    const oversizedSpy = vi.fn(() => Promise.resolve("{}"));
    const oversized = {
      name: "too-big.json",
      size: MAX_REPORT_BYTES + 1,
      text: oversizedSpy,
    };
    fireEvent.change(input, { target: { files: [oversized] } });
    expect(
      await screen.findByRole("heading", { name: "Report file exceeds the 2 MB limit" }),
    ).toBeInTheDocument();
    expect(oversizedSpy).not.toHaveBeenCalled();

    // Stale read race condition: start a slow read, then immediately select the bundled sample.
    let resolveSlowRead!: (value: string) => void;
    const slowFile = {
      name: "slow-old.json",
      size: 512,
      text: () =>
        new Promise<string>((resolve) => {
          resolveSlowRead = resolve;
        }),
    };
    fireEvent.change(input, { target: { files: [slowFile] } });
    expect(screen.getByText(/Validating/i)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Load bundled sample" })[0]!);
    expect(screen.getByText(/Bundled sample loaded/i)).toBeInTheDocument();

    const slowReport = JSON.parse(readFixtureRaw("report.valid")) as { task: { title: string } };
    slowReport.task.title = "STALE_SHOULD_NOT_APPEAR";
    resolveSlowRead(JSON.stringify(slowReport));

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "STALE_SHOULD_NOT_APPEAR" })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { name: "Resume the limit change" })).toBeInTheDocument();
  });

  it("explains a file evidence change at the same commit without implying a test pass", async () => {
    const user = userEvent.setup();
    const report = JSON.parse(validReportRaw) as VerifyReport;
    const decision = report.results.find(({ claimId }) => claimId === "claim-decision")!;
    report.targetCheckout = { ...report.sourceCheckout, worktreeState: "dirty" };
    report.results = [{
      ...decision,
      status: "needs-fresh-check",
      reasonCode: "PATH_CHANGED",
      nextAction: "Inspect the affected path and recapture its evidence.",
    }];
    render(<App />);

    await user.upload(getFileInput(), makeJsonFile(JSON.stringify(report), "path-changed.json"));
    await user.click(await screen.findByRole("button", { name: /PATH_CHANGED/i }));

    const detailPanel = screen.getByRole("complementary", { name: "Claim details" });
    const explanation = within(detailPanel).getByRole("region", { name: "Reason explanation" });
    expect(explanation).toHaveTextContent("no longer matches the recorded file evidence");
    expect(explanation).not.toHaveTextContent("changed between source commit");
    const comparison = within(detailPanel).getByRole("region", { name: "Checkout comparison" });
    expect(comparison).toHaveTextContent("Source and receiving checkouts");
    expect(comparison).toHaveTextContent("(dirty)");
    expect(comparison).not.toHaveTextContent("Recorded pass");
    expect(within(detailPanel).getByText("Supporting evidence IDs")).toBeInTheDocument();
    expect(within(detailPanel).getByText(report.results[0]!.nextAction!)).toBeInTheDocument();
  });

  it("guides a reader through P1-report.json to the stale unit receipt, commit comparison, and next action", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.upload(getFileInput(), makeJsonFile(p1ReportRaw, "P1-report.json"));
    expect(await screen.findByText("P1-report.json")).toBeInTheDocument();

    // Jump straight to the stale claim via the Review focus shortcut.
    await user.click(screen.getByRole("button", { name: /1 Needs Fresh Check/i }));
    const staleRow = screen.getByRole("button", { name: /TEST_COMMIT_CHANGED/i });
    await user.click(staleRow);

    const detailPanel = document.getElementById("claim-detail-panel")!;
    expect(within(detailPanel).getByText("claim-unit-pass")).toBeInTheDocument();
    expect(within(detailPanel).getByText("TEST_COMMIT_CHANGED")).toBeInTheDocument();
    expect(within(detailPanel).getByText("Why this status applies")).toBeInTheDocument();
    expect(within(detailPanel).getByText(/does not carry across commits/i)).toBeInTheDocument();
    expect(within(detailPanel).getByText("Recorded pass vs receiving checkout")).toBeInTheDocument();
    expect(within(detailPanel).getByText("e431472c6ab99e462e913b201194c34d428ee395")).toBeInTheDocument();
    expect(within(detailPanel).getByText("e3b585a3fc1096213d47f839a9576d5116b28d85")).toBeInTheDocument();
    expect(within(detailPanel).getByText("Supporting receipt IDs")).toBeInTheDocument();
    expect(within(detailPanel).getByText("8eb30109-97d4-4373-91b9-9b37e54d0858")).toBeInTheDocument();
    expect(
      within(detailPanel).getByText("Recommended next action — receiving checkout"),
    ).toBeInTheDocument();
    expect(
      within(detailPanel).getByText("Rerun the approved named check on the receiving checkout."),
    ).toBeInTheDocument();
  });
});
