import type { Diagnostic, SimulationReport } from "@balans/core";

export type WorkerCommand =
  | { type: "check"; source: string }
  | { type: "run"; source: string; maxWorkBudget: number };

export type WorkerRequest = WorkerCommand & { requestId: number };

interface ResponseBase {
  requestId: number;
  requestType: WorkerCommand["type"];
  ok: boolean;
  diagnostics: Diagnostic[];
  formattedDiagnostics: string;
  report: SimulationReport | null;
  json: string | null;
}

export interface WorkerResult extends ResponseBase { type: "result" }

export interface WorkerError extends ResponseBase {
  type: "error";
  ok: false;
  report: null;
  json: null;
  message: string;
}

export type WorkerResponse = WorkerResult | WorkerError;

export function transportError(request: WorkerRequest, message = "Simulation worker encountered an unexpected error. Try again."): WorkerError {
  return {
    type: "error", requestId: request.requestId, requestType: request.type,
    ok: false, report: null, json: null, diagnostics: [],
    formattedDiagnostics: "", message,
  };
}
