import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  CLAIM_STATUS_LABELS,
  type ClaimStatus,
  type ContributionReceipt,
  type ReconciliationReport,
  type VerifyReport,
} from "@agentmesh/contracts";
import {
  CLAIM_STATUS_ORDER,
  filterClaims,
  formatUtcTimestamp,
  getFilterLabel,
  getStatusCounts,
  loadBundledSample,
  readReportFile,
  type ClaimFilter,
  type LoadedReport,
  type ReportLoadError,
  type ReportOrigin,
} from "./report-loader";
import { CheckoutCard } from "./components/CheckoutCard";
import { ClaimDetail } from "./components/ClaimDetail";
import { ContributionReceiptView } from "./components/ContributionReceiptView";
import { AlertIcon, SampleIcon, UploadIcon } from "./components/Icons";
import { STATUS_STYLES, StatusBadge } from "./components/StatusBadge";

import { ReconciliationView } from "./components/ReconciliationView";

type ViewerState =
  | { status: "contribution"; report: ContributionReceipt; origin: ReportOrigin }
  | { status: "reconciled"; report: ReconciliationReport; origin: ReportOrigin }
  | { status: "idle" }
  | { status: "loading"; fileName: string }
  | { status: "error"; error: ReportLoadError }
  | { status: "loaded"; report: VerifyReport; origin: ReportOrigin };

export function App() {
  const [viewerState, setViewerState] = useState<ViewerState>({ status: "idle" });
  const [activeFilter, setActiveFilter] = useState<ClaimFilter>("all");
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [politeAnnouncement, setPoliteAnnouncement] = useState("");
  const [alertAnnouncement, setAlertAnnouncement] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detailHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const rowButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocusRef = useRef<{ target: "detail" } | { target: "row"; claimId: string } | null>(
    null,
  );
  const selectionSeqRef = useRef(0);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    if (pending.target === "detail") {
      detailHeadingRef.current?.focus();
    } else {
      rowButtonRefs.current.get(pending.claimId)?.focus();
    }
  }, [selectedClaimId]);

  const report = viewerState.status === "loaded" ? viewerState.report : null;

  const statusCounts = useMemo(
    () => (report ? getStatusCounts(report.results) : null),
    [report],
  );

  const filteredResults = useMemo(
    () => (report ? filterClaims(report.results, activeFilter) : []),
    [report, activeFilter],
  );

  const selectedClaim = useMemo(() => {
    if (!report || !selectedClaimId) return null;
    return filteredResults.find((item) => item.claimId === selectedClaimId) ?? null;
  }, [report, filteredResults, selectedClaimId]);

  function openFilePicker() {
    fileInputRef.current?.click();
  }

  function clearClaimFragment() {
    if (window.location.hash.startsWith("#claim-")) {
      const { pathname, search } = window.location;
      window.history.replaceState(window.history.state, "", pathname + search);
    }
  }

  function applyLoadedResult(
    nextReport: LoadedReport,
    origin: ReportOrigin,
    announcement: string,
  ) {
    clearClaimFragment();
    if ("kind" in nextReport) {
      if (nextReport.kind === "contribution-receipt") {
        setViewerState({ status: "contribution", report: nextReport, origin });
      } else {
        setViewerState({ status: "reconciled", report: nextReport, origin });
      }
    } else {
      setViewerState({ status: "loaded", report: nextReport, origin });
    }
    setActiveFilter("all");
    setSelectedClaimId(null);
    setAlertAnnouncement("");
    setPoliteAnnouncement(announcement);
  }

  function applyErrorResult(error: ReportLoadError) {
    clearClaimFragment();
    setViewerState({ status: "error", error });
    setActiveFilter("all");
    setSelectedClaimId(null);
    setPoliteAnnouncement("");
    setAlertAnnouncement(`${error.title}. ${error.message}`);
  }

  function handleLoadSample() {
    selectionSeqRef.current += 1;
    const result = loadBundledSample();
    if (result.ok && "results" in result.report) {
      applyLoadedResult(
        result.report,
        result.origin,
        `Loaded bundled sample report with ${result.report.results.length} claim results.`,
      );
    } else if (!result.ok) {
      applyErrorResult(result.error);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    // Clear the input value so selecting the same path again fires onChange.
    event.currentTarget.value = "";
    if (!file) return;

    const requestId = ++selectionSeqRef.current;
    setAlertAnnouncement("");
    setPoliteAnnouncement(`Reading ${file.name}.`);
    setViewerState({ status: "loading", fileName: file.name });

    const result = await readReportFile(file);
    // Ignore stale reads superseded by a newer file selection or sample load.
    if (requestId !== selectionSeqRef.current) return;

    if (result.ok) {
      const announcement =
        "kind" in result.report
          ? result.report.kind === "contribution-receipt"
            ? `Imported contribution receipt ${file.name} with ${result.report.records.length} records.`
            : `Imported reconciliation report ${file.name}.`
          : `Imported ${file.name} with ${result.report.results.length} claim results.`;
      applyLoadedResult(result.report, result.origin, announcement);
    } else if (!result.ok) {
      applyErrorResult(result.error);
    }
  }

  function handleFilterChange(nextFilter: ClaimFilter) {
    setActiveFilter(nextFilter);
    if (report) {
      const nextList = filterClaims(report.results, nextFilter);
      if (selectedClaimId && !nextList.some((item) => item.claimId === selectedClaimId)) {
        setSelectedClaimId(null);
      }
      const label = getFilterLabel(nextFilter);
      setPoliteAnnouncement(
        `Showing ${nextList.length} of ${report.results.length} claims for filter ${label}.`,
      );
    }
  }

  function handleSelectClaim(claimId: string) {
    pendingFocusRef.current = { target: "detail" };
    if (selectedClaimId === claimId) {
      pendingFocusRef.current = null;
      detailHeadingRef.current?.focus();
      return;
    }
    setSelectedClaimId(claimId);
  }

  function handleBackToResults() {
    const previousId = selectedClaimId;
    if (previousId) {
      pendingFocusRef.current = { target: "row", claimId: previousId };
    }
    setSelectedClaimId(null);
  }

  function setRowRef(claimId: string, element: HTMLButtonElement | null) {
    if (element) {
      rowButtonRefs.current.set(claimId, element);
    } else {
      rowButtonRefs.current.delete(claimId);
    }
  }

  const filterButtons: Array<{ value: ClaimFilter; label: string; count: number }> =
    report && statusCounts
      ? [
          { value: "all", label: "All", count: report.results.length },
          ...CLAIM_STATUS_ORDER.map((status: ClaimStatus) => ({
            value: status,
            label: CLAIM_STATUS_LABELS[status],
            count: statusCounts[status],
          })),
        ]
      : [];

  return (
    <div className="min-h-screen bg-canvas text-text-primary">
      {/* Live regions for assistive technology */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {politeAnnouncement}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {alertAnnouncement}
      </div>

      {/* Top navigation & import bar */}
      <header className="border-b border-ink/20 bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="text-lg font-bold tracking-tight text-white">AgentMesh</h1>
              <span className="text-xs font-medium tracking-wide text-white/75 uppercase">
                Report Viewer
              </span>
            </div>
            <p className="mt-0.5 text-xs text-white/75">
              Local verification, reconciliation, and contribution receipts · max 2 MB · no network requests
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              id="report-file-input"
              type="file"
              accept=".json,application/json"
              aria-label="Import local JSON report file"
              className="hidden"
              onChange={(event) => {
                void handleFileChange(event);
              }}
            />
            <button
              type="button"
              onClick={openFilePicker}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-ink shadow-xs transition-colors hover:bg-surface-muted focus-visible:outline-white"
            >
              <UploadIcon className="h-3.5 w-3.5" />
              <span>Import JSON</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-white"
            >
              <SampleIcon className="h-3.5 w-3.5" />
              <span>Load bundled sample</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
        {viewerState.status === "idle" && (
          <section
            aria-labelledby="initial-state-heading"
            className="mx-auto max-w-2xl rounded-xl border border-border-subtle bg-surface p-6 shadow-xs sm:p-8"
          >
            <p className="text-xs font-semibold tracking-wider text-text-muted uppercase">
              Ready to inspect
            </p>
            <h2
              id="initial-state-heading"
              className="mt-1.5 text-xl font-bold tracking-tight text-ink"
            >
              Open a verified AgentMesh JSON report
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">
              Import <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-xs text-ink">.agentmesh/report.json</code>{" "}
              from <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-xs text-ink">agentmesh verify</code> or a JSON file exported with{" "}
              <code className="whitespace-nowrap rounded bg-surface-muted px-1 py-0.5 font-mono text-xs text-ink">resume --report-out</code>.
              Files stay in browser memory and are validated against the shared v1 contract.
            </p>
            <p className="mt-2 text-xs text-text-muted">
              Note: Markdown resume packets are separate handoff artifacts. Import verification, reconciliation, or contribution receipt JSON from the CLI.
            </p>

            <div className="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={openFilePicker}
                className="inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-ink/90"
              >
                <UploadIcon className="h-4 w-4" />
                <span>Import JSON report</span>
              </button>
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-2 rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-surface-muted"
              >
                <SampleIcon className="h-4 w-4" />
                <span>Load bundled sample</span>
              </button>
            </div>
          </section>
        )}

        {viewerState.status === "loading" && (
          <section
            aria-label="Loading report"
            className="mx-auto max-w-2xl rounded-xl border border-border-subtle bg-surface p-6 text-center shadow-xs"
          >
            <p className="text-sm font-medium text-ink">
              Validating <span className="font-mono">{viewerState.fileName}</span>…
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Checking file size and v1 schema locally in browser memory.
            </p>
          </section>
        )}

        {viewerState.status === "error" && (
          <section
            aria-labelledby="error-state-heading"
            className="mx-auto max-w-3xl rounded-xl border border-danger-border bg-danger-bg p-5 shadow-xs sm:p-6"
          >
            <div className="flex items-start gap-3">
              <AlertIcon className="mt-0.5 h-5 w-5 shrink-0 text-danger-fg" />
              <div className="min-w-0 flex-1 space-y-2">
                <h2
                  id="error-state-heading"
                  className="text-base font-bold text-danger-fg"
                >
                  {viewerState.error.title}
                </h2>
                <p className="text-sm text-ink wrap-anywhere">{viewerState.error.message}</p>
                {viewerState.error.fileName && (
                  <p className="text-xs text-text-secondary wrap-anywhere">
                    File: <span className="font-mono font-medium">{viewerState.error.fileName}</span>
                  </p>
                )}
                <p className="text-xs leading-relaxed text-text-secondary">
                  {viewerState.error.guidance}
                </p>

                {viewerState.error.issues.length > 0 && (
                  <div className="mt-3 rounded-lg border border-danger-border bg-surface p-3">
                    <h3 className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
                      Validation diagnostics
                    </h3>
                    <ul className="mt-2 space-y-1.5">
                      {viewerState.error.issues.slice(0, 8).map((issue, index) => (
                        <li
                          key={`${issue.path}-${index}`}
                          className="text-xs leading-snug text-ink wrap-anywhere"
                        >
                          <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-danger-fg">
                            {issue.path}
                          </code>{" "}
                          <span>{issue.message}</span>
                        </li>
                      ))}
                    </ul>
                    {viewerState.error.issues.length > 8 && (
                      <p className="mt-2 text-[11px] text-text-muted">
                        Showing first 8 of {viewerState.error.issues.length} validation issues.
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={openFilePicker}
                    className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-ink/90"
                  >
                    <UploadIcon className="h-3.5 w-3.5" />
                    <span>Choose another JSON file</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted"
                  >
                    <SampleIcon className="h-3.5 w-3.5" />
                    <span>Load bundled sample</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {viewerState.status === "contribution" && (
          <div className="space-y-4">
            {viewerState.origin.kind === "file" && (
              <div
                role="note"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-xs text-text-secondary"
              >
                <p className="min-w-0 wrap-anywhere">
                  Imported local file:{" "}
                  <span className="font-mono font-semibold text-ink">
                    {viewerState.origin.fileName}
                  </span>
                </p>
                <span className="text-[11px] text-text-muted">Kept in browser memory</span>
              </div>
            )}
            <ContributionReceiptView
              key={`${viewerState.origin.kind === "file" ? viewerState.origin.fileName : viewerState.origin.label}:${viewerState.report.sessionId}:${viewerState.report.exportedAt}`}
              receipt={viewerState.report}
              onAnnounce={setPoliteAnnouncement}
            />
          </div>
        )}
        {viewerState.status === "reconciled" && (
          <div className="space-y-4">
            {viewerState.origin.kind === "file" && (
              <div
                role="note"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-xs text-text-secondary"
              >
                <p className="min-w-0 wrap-anywhere">
                  Imported local file:{" "}
                  <span className="font-mono font-semibold text-ink">
                    {viewerState.origin.fileName}
                  </span>
                </p>
                <span className="text-[11px] text-text-muted">Kept in browser memory</span>
              </div>
            )}
            <ReconciliationView report={viewerState.report} />
          </div>
        )}
        {viewerState.status === "loaded" && statusCounts && (
          <div className="space-y-4">
            {/* Origin banner */}
            {viewerState.origin.kind === "sample" ? (
              <div
                role="note"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-fresh-border bg-fresh-bg px-3.5 py-2 text-xs text-fresh-fg"
              >
                <p className="font-semibold">
                  Bundled sample loaded — synthetic fixture data from{" "}
                  <code className="font-mono">report.valid.json</code>
                </p>
                <button
                  type="button"
                  onClick={openFilePicker}
                  className="font-semibold underline underline-offset-2 hover:text-ink"
                >
                  Import a real report
                </button>
              </div>
            ) : (
              <div
                role="note"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-xs text-text-secondary"
              >
                <p className="min-w-0 wrap-anywhere">
                  Imported local file:{" "}
                  <span className="font-mono font-semibold text-ink">
                    {viewerState.origin.fileName}
                  </span>
                </p>
                <span className="text-[11px] text-text-muted">Kept in browser memory</span>
              </div>
            )}

            {/* Report context header */}
            <section
              aria-labelledby="report-task-title"
              className="rounded-xl border border-border-subtle bg-surface p-4 shadow-xs sm:p-5"
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold tracking-wider text-text-muted uppercase">
                    Task handoff report
                  </p>
                  <h2
                    id="report-task-title"
                    className="mt-1 text-lg font-bold tracking-tight text-ink wrap-anywhere sm:text-xl"
                  >
                    {viewerState.report.task.title}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-text-secondary wrap-anywhere">
                    {viewerState.report.task.goal}
                  </p>
                </div>

                <dl className="grid shrink-0 grid-cols-1 gap-x-5 gap-y-2 rounded-lg border border-border-subtle bg-surface-muted/50 px-3.5 py-2.5 text-xs sm:grid-cols-2 lg:max-w-sm">
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                      Checkpoint ID
                    </dt>
                    <dd className="mt-0.5 font-mono font-semibold text-ink wrap-anywhere">
                      {viewerState.report.checkpointId}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                      Generated
                    </dt>
                    <dd className="mt-0.5 font-mono text-ink wrap-anywhere">
                      {formatUtcTimestamp(viewerState.report.generatedAt)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                      Schema / Verifier
                    </dt>
                    <dd className="mt-0.5 font-mono text-ink wrap-anywhere">
                      v{viewerState.report.schemaVersion} · {viewerState.report.verifierVersion}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold tracking-wider text-text-muted uppercase">
                      Provider mode
                    </dt>
                    <dd className="mt-0.5 font-mono text-ink">
                      {viewerState.report.providerMode}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                <CheckoutCard
                  label="Source checkout"
                  checkout={viewerState.report.sourceCheckout}
                />
                <CheckoutCard
                  label="Receiving checkout"
                  checkout={viewerState.report.targetCheckout}
                />
              </div>
            </section>

            {/* Quick attention summary when unverified or stale claims exist */}
            {(statusCounts.unverified > 0 || statusCounts["needs-fresh-check"] > 0) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border-subtle bg-surface px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-ink">Review focus:</span>
                {statusCounts["needs-fresh-check"] > 0 && (
                  <button
                    type="button"
                    onClick={() => handleFilterChange("needs-fresh-check")}
                    className="inline-flex items-center gap-1.5 font-medium text-fresh-fg underline underline-offset-2 hover:text-ink"
                  >
                    <span className={`h-2 w-2 rounded-full ${STATUS_STYLES["needs-fresh-check"].dot}`} aria-hidden="true" />
                    <span>
                      {statusCounts["needs-fresh-check"]}{" "}
                      {CLAIM_STATUS_LABELS["needs-fresh-check"]}
                    </span>
                  </button>
                )}
                {statusCounts.unverified > 0 && (
                  <button
                    type="button"
                    onClick={() => handleFilterChange("unverified")}
                    className="inline-flex items-center gap-1.5 font-medium text-unverified-fg underline underline-offset-2 hover:text-ink"
                  >
                    <span className={`h-2 w-2 rounded-full ${STATUS_STYLES.unverified.dot}`} aria-hidden="true" />
                    <span>
                      {statusCounts.unverified} {CLAIM_STATUS_LABELS.unverified}
                    </span>
                  </button>
                )}
                <span className="text-[11px] text-text-muted">
                  Click any claim row or press Enter to inspect its explanation, evidence ID, and next action.
                </span>
              </div>
            )}

            {/* Status filters */}
            <nav aria-label="Filter claims by status" className="flex flex-wrap gap-2">
              {filterButtons.map((button) => {
                const isActive = activeFilter === button.value;
                const activeClasses =
                  button.value === "all"
                    ? "bg-ink text-white border-ink"
                    : STATUS_STYLES[button.value].activeFilter;
                return (
                  <button
                    key={button.value}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleFilterChange(button.value)}
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      isActive
                        ? activeClasses
                        : "border-border-subtle bg-surface text-text-secondary hover:border-border-strong hover:text-ink"
                    }`}
                  >
                    {button.value !== "all" && (
                      <span
                        className={`h-2 w-2 rounded-full ${STATUS_STYLES[button.value].dot}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{button.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none ${
                        isActive && button.value === "all"
                          ? "bg-white/20 text-white"
                          : "bg-surface-muted text-ink"
                      }`}
                    >
                      {button.count}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Results list & claim detail */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.95fr)] lg:items-start">
              <section
                aria-labelledby="results-list-heading"
                className="min-w-0 rounded-xl border border-border-subtle bg-surface p-3.5 shadow-xs sm:p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
                  <h2
                    id="results-list-heading"
                    className="text-sm font-semibold text-ink"
                  >
                    Claim results
                  </h2>
                  <p className="text-xs text-text-muted">
                    Showing {filteredResults.length} of {viewerState.report.results.length}
                    {activeFilter !== "all" ? ` · ${getFilterLabel(activeFilter)}` : ""}
                  </p>
                </div>

                {viewerState.report.results.length === 0 ? (
                  <div className="py-8 text-center">
                    <p className="text-sm font-semibold text-ink">
                      This valid report has no claim results.
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      The checkpoint produced zero claims to evaluate on the receiving checkout.
                    </p>
                  </div>
                ) : filteredResults.length === 0 ? (
                  <div className="py-8 text-center">
                    <p className="text-sm font-semibold text-ink">
                      No claims match the &ldquo;{getFilterLabel(activeFilter)}&rdquo; filter.
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      The report contains {viewerState.report.results.length} total{" "}
                      {viewerState.report.results.length === 1 ? "claim" : "claims"}.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleFilterChange("all")}
                      className="mt-3 rounded-md border border-border-strong bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas"
                    >
                      Show all {viewerState.report.results.length} claims
                    </button>
                  </div>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {filteredResults.map((claim) => {
                      const isSelected = selectedClaim?.claimId === claim.claimId;
                      const styles = STATUS_STYLES[claim.status];
                      return (
                        <li key={claim.claimId} className="min-w-0">
                          <button
                            type="button"
                            ref={(el) => setRowRef(claim.claimId, el)}
                            aria-pressed={isSelected}
                            aria-controls="claim-detail-panel"
                            onClick={() => handleSelectClaim(claim.claimId)}
                            className={`w-full min-w-0 rounded-lg border border-l-4 px-3.5 py-3 text-left transition-colors ${styles.borderAccent} ${
                              isSelected
                                ? "border-ink bg-surface-muted/85 shadow-xs"
                                : "border-border-subtle bg-surface hover:border-border-strong hover:bg-canvas/70"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <StatusBadge status={claim.status} compact />
                              <span className="font-mono text-[11px] font-semibold text-text-secondary wrap-anywhere">
                                {claim.reasonCode}
                              </span>
                            </div>

                            <p className="mt-2 text-sm font-medium leading-snug text-ink wrap-anywhere">
                              {claim.text}
                            </p>

                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted">
                              <span className="font-mono wrap-anywhere">{claim.claimId}</span>
                              <span className="font-mono">{claim.kind}</span>
                              <span>
                                {claim.supportingEvidenceIds.length > 0
                                  ? `${claim.supportingEvidenceIds.length} evidence ${claim.supportingEvidenceIds.length === 1 ? "ID" : "IDs"}`
                                  : "No evidence"}
                              </span>
                              {claim.nextAction && (
                                <span className="font-medium text-text-secondary">
                                  Has next action
                                </span>
                              )}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <div className="min-w-0 lg:sticky lg:top-4">
                {selectedClaim ? (
                  <ClaimDetail
                    claim={selectedClaim}
                    sourceCheckout={viewerState.report.sourceCheckout}
                    targetCheckout={viewerState.report.targetCheckout}
                    headingRef={detailHeadingRef}
                    onBackToResults={handleBackToResults}
                  />
                ) : (
                  <aside
                    id="claim-detail-panel"
                    aria-label="Claim detail placeholder"
                    className="rounded-xl border border-dashed border-border-strong bg-surface/60 p-5 text-center"
                  >
                    <p className="text-sm font-semibold text-ink">
                      {viewerState.report.results.length === 0
                        ? "No claims to inspect"
                        : "Select a claim to inspect its evidence"}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-text-muted">
                      {viewerState.report.results.length === 0
                        ? "This report contains zero evaluated claims."
                        : "Choose any row with click, tap, or keyboard (Enter / Space) to view its full claim ID, reason codes, evidence IDs, and recommended next action."}
                    </p>
                  </aside>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
export default App;
