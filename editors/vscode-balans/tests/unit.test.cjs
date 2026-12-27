"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { toRange, summarize } = require("../src/presentation.cjs");
const { startSimulation } = require("../src/worker-client.cjs");
const root = path.resolve(__dirname, "..");
const worker = path.join(root, "dist/sim-worker.cjs");
const readExample = name => fs.readFileSync(path.join(root, "../../examples", name), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const snippets = JSON.parse(fs.readFileSync(path.join(root, "snippets/balans.json"), "utf8"));

test("registers the .econ language and commands", () => {
  assert.deepEqual(pkg.contributes.languages[0].extensions, [".econ"]);
  assert.deepEqual(pkg.contributes.commands.map(c => c.command), ["balans.check", "balans.run", "balans.cancel"]);
  assert.equal(pkg.devDependencies["@core-dev-group/balans"], "0.1.2");
  assert.equal(pkg.dependencies, undefined);
});
test("language uses four spaces and disables indentation detection", () => {
  const c = pkg.contributes.configurationDefaults["[balans]"];
  assert.equal(c["editor.tabSize"], 4);
  assert.equal(c["editor.insertSpaces"], true);
  assert.equal(c["editor.detectIndentation"], false);
});
test("seven snippet triggers preserve valid indentation", () => {
  assert.deepEqual(Object.values(snippets).map(s => s.prefix), ["res", "param", "faucet", "sink", "rule", "sim", "assert"]);
  assert.match(snippets.Rule.body[1], /^ {4}/);
  assert.equal(snippets.Assert.body.includes("p99"), false);
});

for (const [name, example, span, want] of [
  ["normal 1-indexed range", "abc\nxyz", {line:2,col:2,endLine:2,endCol:4}, {start:[1,1],end:[1,3]}],
  ["CRLF range", "a\r\nbc", {line:2,col:1,endLine:2,endCol:3}, {start:[1,0],end:[1,2]}],
  ["multiline span", "abc\nxyz", {line:1,col:2,endLine:2,endCol:2}, {start:[0,1],end:[1,1]}],
  ["clamps EOF range", "a", {line:10,col:20,endLine:50,endCol:99}, {start:[0,1],end:[0,1]}],
  ["UTF-16 columns match VS Code", "#é😀", {line:1,col:3,endLine:1,endCol:5}, {start:[0,2],end:[0,4]}],
  ["empty document", "", {line:1,col:1,endLine:1,endCol:1}, {start:[0,0],end:[0,0]}]
]) test(name, () => assert.deepEqual(toRange(span, example), want));

let grammar;
async function loadGrammar() {
  const textmate = require("vscode-textmate");
  const onig = require("vscode-oniguruma");
  const wasm = fs.readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm"));
  await onig.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({createOnigScanner: patterns => new onig.OnigScanner(patterns), createOnigString: s => new onig.OnigString(s)}),
    loadGrammar: async scope => scope === "source.balans" ? textmate.parseRawGrammar(fs.readFileSync(path.join(root, "syntaxes/balans.tmLanguage.json"), "utf8"), "balans.tmLanguage.json") : null
  });
  return registry.loadGrammar("source.balans");
}
async function scopes(line, word) {
  grammar ||= await loadGrammar();
  const start = line.indexOf(word);
  assert.notEqual(start, -1);
  return grammar.tokenizeLine(line).tokens.find(t => t.startIndex <= start && t.endIndex > start).scopes;
}
for (const [name, line, word, scope] of [
  ["declaration", "resource gold = 100 min 0", "resource", "keyword.declaration.balans"],
  ["declared name", "resource gold = 0", "gold", "entity.name.variable.balans"],
  ["bound keyword", "resource gold = 0 min 0", "min", "keyword.control.balans"],
  ["call", "faucet sale: +min(10, 20) gold every 1 day", "min", "support.function.builtin.balans"],
  ["metric", "assert gold.p95 <= 8", "p95", "support.constant.metric.balans"],
  ["max metric", "assert gold.max <= 8", "max", "support.constant.metric.balans"],
  ["time unit", "simulate 60 days runs 500", "days", "support.constant.unit.balans"],
  ["numeric literal", "param income = 1.25", "1.25", "constant.numeric.balans"],
  ["operator", "    gold += 5", "+=", "keyword.operator.balans"],
  ["comment shields keywords", "# resource gold = 1", "resource", "comment.line.number-sign.balans"],
  ["v0.2 built-ins not falsely highlighted", "faucet f: +rand_int(1, 2) gold every 1 day", "rand_int", "variable.other.balans"],
  ["v0.2 step is not a reserved variable", "resource step = 1", "step", "entity.name.variable.balans"]
]) test("grammar " + name, async () => assert.ok((await scopes(line, word)).includes(scope)));

test("worker reports real RPG Shop assertion failure, including report", async () => {
  const result = await startSimulation(worker, readExample("rpg_shop.econ"), 10000000).promise;
  assert.equal(result.kind, "result");
  assert.equal(result.ok, false);
  assert.equal(result.report.resources.gold.bankruptRate, 0.492);
  assert.match(summarize(result.report), /49\.2%/);
  assert.match(summarize(result.report), /FAIL gold\.bankrupt_rate <= 0\.05 \(actual: 0\.492/);
});
for (const name of ["idle_tycoon.econ", "gacha_pity.econ"]) test("passing real example " + name, async () => {
  const result = await startSimulation(worker, readExample(name), 10000000).promise;
  assert.equal(result.ok, true);
  assert.match(summarize(result.report), /Verdict: PASS/);
});
test("work budget abort is a structured diagnostic", async () => {
  const result = await startSimulation(worker, readExample("rpg_shop.econ"), 10).promise;
  assert.equal(result.ok, false);
  assert.equal(result.report, null);
  assert.ok(result.diagnostics.some(d => d.code === "E402"));
});
test("syntax failure never crashes worker", async () => {
  const result = await startSimulation(worker, "resource x =", 100).promise;
  assert.equal(result.ok, false);
  assert.equal(result.report, null);
  assert.ok(result.diagnostics.some(d => d.code.startsWith("E2")));
});
test("worker cancellation resolves immediately", async () => {
  const job = startSimulation(worker, readExample("rpg_shop.econ"), 10000000);
  job.cancel();
  job.cancel();
  assert.deepEqual(await job.promise, {kind:"cancelled"});
});
test("worker startup error is structured", async () => {
  const job = startSimulation(path.join(root, "does-not-exist.cjs"), "", 1000);
  assert.equal((await job.promise).kind, "error");
});
