"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { writeFileSync } = require("node:fs");
const vscode = require("vscode");
async function waitFor(fn, label) {
  for (let i = 0; i < 40; i++) {
    if (await fn()) return;
    await new Promise(r => setTimeout(r, 100));
  }
  throw Error("Timed out: " + label);
}

async function run() {
  const extension = vscode.extensions.getExtension("core-dev-group.balans-language");
  assert.ok(extension);
  await extension.activate();
  const example = await vscode.workspace.openTextDocument(path.resolve(__dirname, "../../../examples/rpg_shop.econ"));
  assert.equal(example.languageId, "balans");
  await vscode.window.showTextDocument(example);
  assert.equal(await vscode.commands.executeCommand("balans.check"), true);
  console.log("HOST PASS: .econ detection and check command");
  const sim = await vscode.commands.executeCommand("balans.run");
  assert.equal(sim.kind, "result");
  assert.equal(sim.report.resources.gold.bankruptRate, 0.492);
  assert.equal(sim.ok, false);
  console.log("HOST PASS: Run command returns complete failing assertion report");

  const doc = await vscode.workspace.openTextDocument({language:"balans",content:"resource gold = 100 min 0\nrule upgrade when missing >= 1:\n    gold += 1\n"});
  const editor = await vscode.window.showTextDocument(doc);
  await waitFor(() => vscode.languages.getDiagnostics(doc.uri).some(d => d.code === "E302"), "live E302");
  const diag = vscode.languages.getDiagnostics(doc.uri).find(d => d.code === "E302");
  assert.ok(diag);
  assert.equal(diag.severity, vscode.DiagnosticSeverity.Error);
  assert.equal(diag.range.start.line, 1);
  console.log("HOST PASS: live static diagnostic with correct line");
  await editor.edit(builder => builder.replace(new vscode.Range(1,0,1,doc.lineAt(1).text.length), "rule upgrade when gold >= 1:"));
  await waitFor(() => vscode.languages.getDiagnostics(doc.uri).length === 0, "clear diagnostics after edit");
  console.log("HOST PASS: diagnostics clear after unsaved correction");

  const passing = await vscode.workspace.openTextDocument({language:"balans",content:"resource gold = 1 min 0\nfaucet add: +1 gold every 1 tick\nsimulate 2 ticks runs 2 seed 42\nassert gold.avg == 3\n"});
  await vscode.window.showTextDocument(passing);
  const result = await vscode.commands.executeCommand("balans.run");
  assert.equal(result.ok,true);
  assert.equal(result.report.resources.gold.avg,3);
  console.log("HOST PASS: unsaved active-buffer simulation");
  const commands = await vscode.commands.getCommands(true);
  assert.ok(commands.includes("balans.cancel"));
  console.log("HOST PASS: cancellation command registered");
  if (process.env.BALANS_HOST_TEST_RECEIPT) writeFileSync(process.env.BALANS_HOST_TEST_RECEIPT, "6 host checks passed\n");
}
module.exports = {run};
