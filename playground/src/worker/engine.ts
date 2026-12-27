import { check, run, formatDiagnostics, formatReportJson } from "@balans/core";
import { transportError } from "./protocol.js";
import type { WorkerRequest, WorkerResponse } from "./protocol.js";

export function executeWorkerRequest(request: WorkerRequest): WorkerResponse {
  try {
    if (request.type === "check") {
      const result = check(request.source);
      return {
        type: "result", requestId: request.requestId, requestType: "check",
        ok: result.ok, diagnostics: result.diagnostics,
        formattedDiagnostics: formatDiagnostics(request.source, result.diagnostics),
        report: null, json: null,
      };
    }

    const result = run(request.source, { recordTimeline: true, maxWorkBudget: request.maxWorkBudget });
    const formattedDiagnostics = formatDiagnostics(request.source, result.diagnostics);
    if (result.report === null) {
      return {
        type: "error", requestId: request.requestId, requestType: "run",
        ok: false, diagnostics: result.diagnostics, formattedDiagnostics,
        report: null, json: null,
        message: result.diagnostics.find(d => d.severity === "error")?.message ?? "The simulation could not complete.",
      };
    }

    return {
      type: "result", requestId: request.requestId, requestType: "run",
      ok: result.ok, diagnostics: result.diagnostics, formattedDiagnostics,
      report: result.report, json: formatReportJson(result.report, true),
    };
  } catch {
    return transportError(request);
  }
}
