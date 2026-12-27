"use strict";
import { parentPort, workerData } from "node:worker_threads";
import { run, formatDiagnostics } from "@core-dev-group/balans";

try {
  const { source, maxWorkBudget } = workerData;
  const result = run(source, { maxWorkBudget, recordTimeline: false });
  parentPort.postMessage({
    kind: "result", ok: result.ok, report: result.report,
    diagnostics: result.diagnostics, diagnosticText: formatDiagnostics(source, result.diagnostics)
  });
} catch {
  parentPort.postMessage({ kind: "error", message: "The local simulation could not finish." });
}
