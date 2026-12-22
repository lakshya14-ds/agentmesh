// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { VerifyReport } from "@agentmesh/contracts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import invalidVersionRaw from "../../../packages/contracts/fixtures/v1/report.invalid-version.json?raw";
import missingEvidenceRaw from "../../../packages/contracts/fixtures/v1/report.missing-evidence.json?raw";
import contributionReceiptRaw from "../../../packages/contracts/fixtures/contribution/v1/receipt.valid.json?raw";
import reconciliationRaw from "../../../packages/contracts/fixtures/reconciliation/v1/report.valid.json?raw";
import validReportRaw from "../../../packages/contracts/fixtures/v1/report.valid.json?raw";
import p1ReportRaw from "../../../bench/inputs/P1-report.json?raw";
import type { ContributionReceipt, ReconciliationReport } from "@agentmesh/contracts";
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
    expect(screen.getByText("review.json")).toBeInTheDocument();
    expect(screen.getByText(/Imported local file:/i)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "right source" })).toHaveTextContent("TEST_COMMIT_CHANGED");
    expect(screen.getByRole("region", { name: "right source" })).toHaveTextContent("Source is in receiving history");
    expect(document.getElementById("claim-right-claim-unit-pass")?.className).toContain("focus:outline-2");
    expect(document.getElementById("claim-right-claim-unit-pass")?.className).toContain("target:ring-2");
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
    expect(screen.getByText("No claims to inspect")).toBeInTheDocument();
    expect(screen.queryByText("Select a claim to inspect its evidence")).not.toBeInTheDocument();
  });

  it("clears stale URL fragments when switching reports and announces contribution filter counts", async () => {
    const user = userEvent.setup();
    window.history.replaceState({ retained: true }, "", "/?review=1#claim-right-unit");
    render(<App />);

    await user.click(screen.getAllByRole("button", { name: "Load bundled sample" })[0]!);
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("?review=1");
    expect(window.history.state).toEqual({ retained: true });

    await user.upload(getFileInput(), makeJsonFile(contributionReceiptRaw, "receipt.valid.json"));
    expect(await screen.findByRole("heading", { name: "Seat-policy correction (fixture)" })).toBeInTheDocument();
    const filterNav = screen.getByRole("navigation", { name: "Filter contributions by role" });
    await user.click(within(filterNav).getByRole("button", { name: /Review\s*1/i }));
    expect(screen.getByRole("status")).toHaveTextContent(
      /Showing 1 of 3 contribution records for filter Review\./i,
    );

    window.history.replaceState(null, "", "/#help");
    await user.click(screen.getAllByRole("button", { name: "Load bundled sample" })[0]!);
    expect(window.location.hash).toBe("#help");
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

  it("imports the golden contribution receipt, separates evidence layers, answers all five task questions, and supports keyboard focus return", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.upload(getFileInput(), makeJsonFile(contributionReceiptRaw, "receipt.valid.json"));

    expect(await screen.findByRole("heading", { name: "Seat-policy correction (fixture)" })).toBeInTheDocument();
    expect(screen.getByText("receipt.valid.json")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Imported contribution receipt receipt\.valid\.json with 3 records/i);

    // Overview lists all declared tool/role pairs and Unknown summary immediately.
    expect(screen.getByText("codex · implement")).toBeInTheDocument();
    expect(screen.getByText("antigravity · review")).toBeInTheDocument();
    expect(screen.getByText("muse · check-run")).toBeInTheDocument();
    const unknownsSection = screen.getByRole("region", { name: "Unknown contributions & fields" });
    expect(within(unknownsSection).getByText(/current applicability/i)).toBeInTheDocument();
    expect(within(unknownsSection).getByText(/review scope & worktree state/i)).toBeInTheDocument();

    // 1. Inspect implement record via keyboard (Enter) -> separate Operator declaration vs Git observation.
    const editRow = screen.getByRole("button", { name: /cr-edit-fixture/i });
    editRow.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Contribution details" })).toHaveFocus();

    let detailPanel = document.getElementById("contribution-detail-panel")!;
    const operatorDecl = within(detailPanel).getByRole("region", { name: "Operator declaration" });
    const gitObs = within(detailPanel).getByRole("region", { name: "Git observation" });
    expect(within(operatorDecl).getByText("codex")).toBeInTheDocument();
    expect(within(operatorDecl).getByText("implement")).toBeInTheDocument();
    expect(within(operatorDecl).getByText("Declared (--single-writer)")).toBeInTheDocument();
    expect(within(operatorDecl).getByText("src/seat-policy.ts")).toBeInTheDocument();
    expect(within(gitObs).getByText("RANGE_CONFIRMED")).toBeInTheDocument();
    expect(within(gitObs).getByText("1 commit")).toBeInTheDocument();
    expect(within(gitObs).getByText("src/seat-policy.ts")).toBeInTheDocument();
    expect(within(gitObs).getByText(/does not identify which tool wrote the edits/i)).toBeInTheDocument();

    // Return via Back button -> focus returns to row.
    await user.click(within(detailPanel).getByRole("button", { name: "Back to contributions" }));
    expect(editRow).toHaveFocus();

    // 2. Inspect review record -> rendered as a review action pinned to atHead.
    const reviewRow = screen.getByRole("button", { name: /cr-review-fixture/i });
    reviewRow.focus();
    await user.keyboard(" ");
    detailPanel = document.getElementById("contribution-detail-panel")!;
    expect(within(detailPanel).getByText("Review action: inspected")).toBeInTheDocument();
    expect(within(detailPanel).getByText("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")).toBeInTheDocument();
    expect(within(detailPanel).getByText(/no observed code changes, no path-level approval/i)).toBeInTheDocument();
    expect(within(detailPanel).queryByText("Applicable")).not.toBeInTheDocument();

    // Return via Escape -> focus returns to review row.
    await user.keyboard("{Escape}");
    expect(reviewRow).toHaveFocus();

    // 3. Inspect check-run record -> joined by receiptId, historical outcome separated from Unknown applicability.
    const checkRow = screen.getByRole("button", { name: /cr-check-fixture/i });
    await user.click(checkRow);
    detailPanel = document.getElementById("contribution-detail-panel")!;
    const historical = within(detailPanel).getByRole("region", { name: "Historical check outcome" });
    const applicability = within(detailPanel).getByRole("region", { name: "Current checkout applicability" });
    expect(within(historical).getByText("unit")).toBeInTheDocument();
    expect(within(historical).getByText("passed")).toBeInTheDocument();
    expect(within(historical).getByText("cccccccc-0000-4000-8000-ffffffffffff")).toBeInTheDocument();
    expect(within(applicability).getByText("Applicability Unknown")).toBeInTheDocument();
    expect(within(applicability).getByText(/Not included in a standalone contribution receipt/i)).toBeInTheDocument();
  });

  it("links an existing verify or reconciliation report for current applicability and recovers from a bad attachment", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.upload(getFileInput(), makeJsonFile(contributionReceiptRaw, "receipt.valid.json"));
    expect(await screen.findByRole("heading", { name: "Seat-policy correction (fixture)" })).toBeInTheDocument();

    const attachInput = screen.getByLabelText("Attach verifier report JSON file");

    // Bad attachment (another contribution receipt) leaves primary receipt intact.
    await user.upload(attachInput, makeJsonFile(contributionReceiptRaw, "wrong-kind.json"));
    expect(await screen.findByText("Expected a verify or reconciliation report")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Seat-policy correction (fixture)" })).toBeInTheDocument();

    // Attach matching verify report referencing the check receiptId.
    const verifyReport = JSON.parse(validReportRaw) as VerifyReport;
    verifyReport.checkpointId = "ckpt-fixture-01";
    verifyReport.results[1]!.supportingEvidenceIds = ["cccccccc-0000-4000-8000-ffffffffffff"];
    await user.upload(attachInput, makeJsonFile(JSON.stringify(verifyReport), "verify.json"));

    expect(await screen.findByText(/Matched checkpoint IDs: ckpt-fixture-01/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cr-check-fixture/i }));
    const applicability = within(document.getElementById("contribution-detail-panel")!).getByRole(
      "region",
      { name: "Current checkout applicability" },
    );
    expect(within(applicability).getByText("Needs Fresh Check")).toBeInTheDocument();
    expect(within(applicability).getByText("TEST_COMMIT_CHANGED")).toBeInTheDocument();
    expect(
      within(applicability).getByText(/Rerun the approved unit check on the receiving checkout/i),
    ).toBeInTheDocument();

    // Replace with a reconciliation report referencing the same receiptId in receivingAttempt.
    const reconReport = JSON.parse(reconciliationRaw) as ReconciliationReport;
    if (reconReport.receivingAttempt && "receipt" in reconReport.receivingAttempt) {
      reconReport.receivingAttempt.receipt.id = "cccccccc-0000-4000-8000-ffffffffffff";
    }
    await user.upload(attachInput, makeJsonFile(JSON.stringify(reconReport), "reconcile.json"));
    expect(await within(applicability).findByText(/TEST_PASS_MATCHED/i)).toBeInTheDocument();
    expect(within(applicability).getByText(/Warning: neither source checkpoint/i)).toBeInTheDocument();

    // Clear attachment returns applicability to Unknown.
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(within(applicability).getByText("Applicability Unknown")).toBeInTheDocument();
  });

  it("rejects invalid contribution references, recovers to all three formats, and renders Unknown/mismatch states", async () => {
    const user = userEvent.setup();
    render(<App />);

    // Invalid dangling receiptId rejected with clear diagnostic.
    const bad = JSON.parse(contributionReceiptRaw) as ContributionReceipt;
    bad.records = bad.records.map((record) =>
      record.role === "check-run" ? { ...record, receiptId: "dangling-receipt" } : record,
    );
    await user.upload(getFileInput(), makeJsonFile(JSON.stringify(bad), "bad-ref.json"));
    expect(await screen.findByRole("heading", { name: "Report failed v1 schema validation" })).toBeInTheDocument();
    expect(screen.getByText("records[2].receiptId")).toBeInTheDocument();

    // Recover to verify report.
    await user.upload(getFileInput(), makeJsonFile(validReportRaw, "verify.json"));
    expect(await screen.findByRole("heading", { name: "Resume the limit change" })).toBeInTheDocument();

    // Switch to AM-17 reconciliation report.
    await user.upload(getFileInput(), makeJsonFile(reconciliationRaw, "reconcile.json"));
    expect(await screen.findByRole("heading", { name: "Reconciliation review" })).toBeInTheDocument();

    // Switch to valid contribution receipt with path mismatch and Unknown attribution + spawn-error.
    const unknownReceipt = JSON.parse(contributionReceiptRaw) as ContributionReceipt;
    const edit = unknownReceipt.records[0]!;
    if (edit.role === "implement") {
      unknownReceipt.records[0] = {
        ...edit,
        singleWriterDeclared: false,
        attribution: "Unknown",
        repoPaths: ["src/declared-only.ts"],
        gitObservation: {
          ...edit.gitObservation,
          changedPaths: ["src/observed-only.ts"],
          reason: "PATH_SCOPE_MISMATCH",
        },
      };
    }
    unknownReceipt.checkReceipts[0] = {
      ...unknownReceipt.checkReceipts[0]!,
      outcome: { status: "spawn-error", exitCode: null },
      endCheckout: { head: null, worktreeState: "unknown" },
    };

    await user.upload(getFileInput(), makeJsonFile(JSON.stringify(unknownReceipt), "unknown.json"));
    expect(await screen.findByRole("heading", { name: "Seat-policy correction (fixture)" })).toBeInTheDocument();

    // Filter to Needs review / Unknown and inspect both records.
    const filterNav = screen.getByRole("navigation", { name: "Filter contributions by role" });
    await user.click(within(filterNav).getByRole("button", { name: /Needs review \/ Unknown\s*2/i }));
    expect(screen.queryByRole("button", { name: /cr-review-fixture/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /cr-edit-fixture/i }));
    let detailPanel = document.getElementById("contribution-detail-panel")!;
    const operatorDecl = within(detailPanel).getByRole("region", { name: "Operator declaration" });
    const gitObs = within(detailPanel).getByRole("region", { name: "Git observation" });
    expect(within(operatorDecl).getByText("src/declared-only.ts")).toBeInTheDocument();
    expect(within(gitObs).getByText("PATH_SCOPE_MISMATCH")).toBeInTheDocument();
    expect(within(gitObs).getByText("Declared only (not observed changed):")).toBeInTheDocument();
    expect(within(gitObs).getByText("src/declared-only.ts")).toBeInTheDocument();
    expect(within(gitObs).getByText("Observed only (not in declared scope):")).toBeInTheDocument();
    expect(within(gitObs).getAllByText("src/observed-only.ts").length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByRole("button", { name: /cr-check-fixture/i }));
    detailPanel = document.getElementById("contribution-detail-panel")!;
    expect(within(detailPanel).getByText("spawn-error")).toBeInTheDocument();
    expect(within(detailPanel).getByText("None (null)")).toBeInTheDocument();
    expect(within(detailPanel).getByText(/Attempted invocation/i)).toBeInTheDocument();
    expect(within(detailPanel).getByText("Unknown receiving checkout")).toBeInTheDocument();
  });

  it("renders hostile contribution receipt text strictly as plain text with zero injected elements", async () => {
    const user = userEvent.setup();
    render(<App />);

    const hostileText = `<script>alert("xss")</script> <img src=x onerror="alert(1)">`;
    const hostileReceipt = JSON.parse(contributionReceiptRaw) as ContributionReceipt;
    hostileReceipt.task.title = hostileText;
    hostileReceipt.records[0]!.tool = hostileText;

    await user.upload(getFileInput(), makeJsonFile(JSON.stringify(hostileReceipt), "hostile-receipt.json"));
    expect(await screen.findByRole("heading", { name: hostileText })).toBeInTheDocument();
    expect(document.querySelectorAll("script").length).toBe(0);
    expect(document.querySelectorAll("img").length).toBe(0);
  });
});
