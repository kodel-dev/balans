"use strict";
import * as vscode from "vscode";
import path from "node:path";
import { check } from "@core-dev-group/balans";
import presentation from "./presentation.cjs";
const { toRange, summarize } = presentation;
import client from "./worker-client.cjs";
const { startSimulation } = client;

const MAX_SOURCE_LENGTH = 256 * 1024;
let cleanup = () => {};

function activate(context) {
  const diagnostics = vscode.languages.createDiagnosticCollection("balans");
  const output = vscode.window.createOutputChannel("Balans");
  const timers = new Map();
  let active = null;
  let disposed = false;

  const isBalans = doc => doc && doc.languageId === "balans";
  const cfg = doc => vscode.workspace.getConfiguration("balans", doc.uri);

  function mapDiagnostic(d, source, doc) {
    const { start, end } = toRange(d.span, source);
    const range = new vscode.Range(start[0], start[1], end[0], end[1]);
    const diagnostic = new vscode.Diagnostic(range, d.message + (d.hint ? "\nHint: " + d.hint : ""),
      d.severity === "warning" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error);
    diagnostic.source = "Balans";
    diagnostic.code = d.code;
    return diagnostic;
  }

  function clearTimer(uri) {
    const k = uri.toString();
    if (timers.has(k)) clearTimeout(timers.get(k));
    timers.delete(k);
  }

  function validate(doc, forced = false) {
    clearTimer(doc.uri);
    if (disposed || !isBalans(doc) || (!forced && !cfg(doc).get("diagnostics.enabled", true))) {
      diagnostics.delete(doc.uri);
      return;
    }
    const source = doc.getText();
    if (source.length > MAX_SOURCE_LENGTH) {
      const warning = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 0),
        "This document exceeds the editor's 256 KiB character limit for live checking.", vscode.DiagnosticSeverity.Warning);
      warning.source = "Balans editor";
      warning.code = "EDITOR_LIMIT";
      diagnostics.set(doc.uri, [warning]);
      return;
    }
    try {
      const result = check(source);
      diagnostics.set(doc.uri, result.diagnostics.map(d => mapDiagnostic(d, source, doc)));
      return result;
    } catch {
      const warning = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 0),
        "The editor could not validate this document.", vscode.DiagnosticSeverity.Warning);
      warning.source = "Balans editor";
      diagnostics.set(doc.uri, [warning]);
    }
  }

  function schedule(doc) {
    if (!isBalans(doc)) return;
    clearTimer(doc.uri);
    const key = doc.uri.toString();
    const version = doc.version;
    timers.set(key, setTimeout(() => {
      timers.delete(key);
      if (!disposed && !doc.isClosed && doc.version === version) validate(doc);
    }, 250));
  }

  function currentDoc() {
    const doc = vscode.window.activeTextEditor?.document;
    if (!isBalans(doc)) {
      void vscode.window.showInformationMessage("Open a Balans (.econ) document first.");
      return null;
    }
    return doc;
  }

  function cancel() {
    if (active) active.job.cancel();
  }

  async function runActive() {
    const doc = currentDoc();
    if (!doc || disposed) return;
    const source = doc.getText();
    if (source.length > MAX_SOURCE_LENGTH) {
      void vscode.window.showWarningMessage("This document exceeds the Balans editor simulation size limit.");
      return;
    }
    cancel();
    const version = doc.version;
    const budget = cfg(doc).get("simulation.maxWorkBudget", 10000000);
    const maxWorkBudget = Number.isSafeInteger(budget) && budget >= 1 && budget <= 10000000 ? budget : 10000000;
    const job = startSimulation(path.join(__dirname, "sim-worker.cjs"), source, maxWorkBudget);
    const task = { job, uri: doc.uri.toString() };
    active = task;
    void vscode.commands.executeCommand("setContext", "balans.running", true);
    try {
      const result = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: "Balans simulation", cancellable: true
      }, async (_progress, token) => {
        const listener = token.onCancellationRequested(() => job.cancel());
        try { return await job.promise; } finally { listener.dispose(); }
      });
      if (active !== task || disposed) return;
      output.clear();
      output.appendLine("File: " + doc.uri.toString() + " (editor version " + version + ")");
      if (result.kind === "cancelled") {
        output.appendLine("Simulation cancelled.");
      } else if (result.kind === "error") {
        output.appendLine(result.message);
      } else {
        if (doc.version !== version) output.appendLine("Source changed during simulation; this is the captured earlier version.");
        if (result.diagnosticText) output.appendLine(result.diagnosticText + "\n");
        if (result.report) output.appendLine(summarize(result.report));
        else output.appendLine("No report: simulation stopped on a language/runtime error.");
        if (!doc.isClosed && doc.version === version) diagnostics.set(doc.uri, result.diagnostics.map(d => mapDiagnostic(d, source, doc)));
      }
      output.show(true);
      return result;
    } finally {
      if (active === task) {
        active = null;
        void vscode.commands.executeCommand("setContext", "balans.running", false);
      }
    }
  }

  context.subscriptions.push(diagnostics, output,
    vscode.workspace.onDidOpenTextDocument(schedule),
    vscode.workspace.onDidChangeTextDocument(event => schedule(event.document)),
    vscode.workspace.onDidCloseTextDocument(doc => {
      clearTimer(doc.uri);
      diagnostics.delete(doc.uri);
      if (active?.uri === doc.uri.toString()) cancel();
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration("balans.diagnostics")) vscode.workspace.textDocuments.forEach(doc => {
        if (isBalans(doc)) validate(doc);
      });
    }),
    vscode.commands.registerCommand("balans.check", () => {
      const doc = currentDoc();
      if (!doc) return;
      const result = validate(doc, true);
      if (result?.ok) void vscode.window.showInformationMessage("Balans check passed (" + result.diagnostics.length + " warnings).");
      else if (result) void vscode.window.showWarningMessage("Balans check failed. See the Problems panel.");
      return result?.ok;
    }),
    vscode.commands.registerCommand("balans.run", runActive),
    vscode.commands.registerCommand("balans.cancel", cancel)
  );
  vscode.workspace.textDocuments.forEach(schedule);
  cleanup = () => {
    disposed = true;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    cancel();
    active = null;
  };
}

function deactivate() { cleanup(); }

export { activate, deactivate };
