"use strict";

function toRange(span, source) {
  const lines = source.split(/\r?\n/);
  function point(line, column) {
    const l = Math.max(0, Math.min(lines.length - 1, Math.trunc(line || 1) - 1));
    return [l, Math.max(0, Math.min(lines[l].length, Math.trunc(column || 1) - 1))];
  }
  const start = point(span.line, span.col);
  let end = point(span.endLine, span.endCol);
  if (end[0] < start[0] || (end[0] === start[0] && end[1] < start[1])) end = start;
  return { start, end };
}

function summarize(report) {
  const c = report.config;
  const rows = [
    "Balans simulation",
    c.duration + " " + c.unit + " | " + c.totalSteps + " steps | " + c.runs + " runs | seed " + c.seed,
    "",
    "Resource | Init | Min | p50 | Avg | p95 | Max | Bankrupt"
  ];
  const num = n => Number(n.toPrecision(8)).toString();
  for (const [name, r] of Object.entries(report.resources)) {
    rows.push([name, r.initial, r.min, r.p50, r.avg, r.p95, r.max].map((n, i) => i === 0 ? n : num(n)).join(" | ") + " | " + num(r.bankruptRate * 100) + "%");
  }
  rows.push("", "Assertions");
  for (const a of report.assertions) {
    rows.push((a.passed ? "PASS" : "FAIL") + " " + a.resource + "." + a.metric + " " + a.operator + " " + a.expected + " (actual: " + a.actual + ", line " + a.span.line + ")");
  }
  rows.push("", "Verdict: " + (report.assertionsPassed ? "PASS" : "FAIL"));
  return rows.join("\n");
}

module.exports = { toRange, summarize };
