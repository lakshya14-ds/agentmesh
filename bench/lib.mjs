/** Pure helpers for the AM-11 paired benchmark. No credentials, no I/O. */
import { Buffer } from "node:buffer";

export function median(values) {
  if (!Array.isArray(values) || values.length === 0) throw new Error("median needs a non-empty array");
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function contextSize(text) {
  return { chars: [...text].length, utf8Bytes: Buffer.byteLength(text, "utf8") };
}

export function toCsv(rows, columns) {
  const cell = (value) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.join(","), ...rows.map((row) => columns.map((column) => cell(row[column])).join(","))].join("\n") + "\n";
}

export function withinPairDifference(baselineMs, agentmeshMs) {
  if (baselineMs === null || baselineMs === undefined || agentmeshMs === null || agentmeshMs === undefined) {
    return { differenceMs: null, favors: "unmeasured" };
  }
  const differenceMs = baselineMs - agentmeshMs;
  return { differenceMs, favors: differenceMs > 0 ? "agentmesh" : differenceMs < 0 ? "baseline" : "tie" };
}
