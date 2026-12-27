#!/usr/bin/env node
import { lstatSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { check, formatDiagnostics, formatReportJson, run } from "./index.js";
import type { Diagnostic, SimulateOptions, SimulationReport } from "./index.js";

export interface CliIo {
  stdout(message: string): void;
  stderr(message: string): void;
  cwd?: string;
}

const defaultIo: CliIo = {
  stdout(message) { process.stdout.write(message); },
  stderr(message) { process.stderr.write(message); },
};

const help = `Balans — deterministic game economy simulation

Usage:
  balans check <file> [--json] [--pretty]
  balans run <file> [--json] [--pretty] [--timeline] [--max-budget <n>]
  balans init [file] [--force]
  balans --help | -h | help
  balans --version | -v

Commands:
  check    Parse and validate an economy without executing it.
  run      Simulate the economy and evaluate its assertions.
  init     Create a passing starter economy (default: economy.econ).

Options:
  --json             Emit machine-readable JSON.
  --pretty           Indent JSON output by two spaces.
  --timeline         Record up to 100 checkpoints (included in JSON).
  --max-budget <n>   Limit run-steps (positive integer; default 10000000).
  --force            Allow init to overwrite an existing regular file.

Exit codes: 0 success, 1 language/runtime error or failed assertion, 2 usage/file error.
`;

const starter = `# Balans starter economy
# Resources are mutable; params are fixed tuning knobs.
resource gold = 100 min 0
param daily_income = 25
param upkeep = 10

# Faucets add currency; sinks remove it.
faucet daily_sales: +(daily_income + rand(0, 5)) gold every 1 day
sink daily_rent: -upkeep gold every 1 day

# Fixed seed makes the same experiment reproducible.
simulate 30 days runs 100 seed 42

# Tests of the economy, not just its syntax.
assert gold.bankrupt_rate == 0
assert gold.avg >= 500
assert gold.p95 <= 2000
`;

type Command = "check" | "run" | "init";
interface Flags {
  file?: string;
  json: boolean;
  pretty: boolean;
  timeline: boolean;
  force: boolean;
  maxBudget?: number;
}

class UsageError extends Error {}

function usage(message: string): never {
  throw new UsageError(message);
}

function parseFlags(command: Command, args: string[]): Flags {
  const flags: Flags = { json: false, pretty: false, timeline: false, force: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;
    switch (arg) {
      case "--json":
        if (command === "init") usage('Unknown flag "--json" for init.');
        flags.json = true;
        break;
      case "--pretty":
        if (command === "init") usage('Unknown flag "--pretty" for init.');
        flags.pretty = true;
        break;
      case "--timeline":
        if (command !== "run") usage(`Unknown flag "--timeline" for ${command}.`);
        flags.timeline = true;
        break;
      case "--max-budget": {
        if (command !== "run") usage(`Unknown flag "--max-budget" for ${command}.`);
        const text = args[++i];
        const value = Number(text);
        if (text === undefined || !/^[0-9]+$/.test(text) || !Number.isSafeInteger(value) || value < 1) {
          usage("--max-budget requires a positive safe integer.");
        }
        flags.maxBudget = value;
        break;
      }
      case "--force":
        if (command !== "init") usage(`Unknown flag "--force" for ${command}.`);
        flags.force = true;
        break;
      default:
        if (arg.startsWith("-")) usage(`Unknown flag ${JSON.stringify(arg)}.`);
        if (!arg) usage("File path cannot be empty.");
        if (flags.file !== undefined) usage(`Unexpected argument ${JSON.stringify(arg)}; only one file path is allowed.`);
        flags.file = arg;
    }
  }
  if (command !== "init" && flags.file === undefined) usage(`Missing file path for balans ${command}.`);
  return flags;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") return error.code;
  return undefined;
}

function fileError(error: unknown): string {
  switch (errorCode(error)) {
    case "ENOENT": return "file or parent directory not found";
    case "EACCES":
    case "EPERM": return "permission denied";
    case "EISDIR": return "path is a directory";
    case "ENOTDIR": return "a parent path is not a directory";
    case "ENOSPC": return "not enough disk space";
    case "EROFS": return "file system is read-only";
    case "EEXIST": return "file already exists";
    default: return "file operation failed";
  }
}

function readSource(file: string, cwd: string): string {
  try {
    const target = resolve(cwd, file);
    if (!statSync(target).isFile()) usage(`Cannot read ${JSON.stringify(file)}: not a regular file.`);
    return readFileSync(target, "utf8");
  } catch (error) {
    if (error instanceof UsageError) throw error;
    return usage(`Cannot read ${JSON.stringify(file)}: ${fileError(error)}.`);
  }
}

function nextStepPath(file: string): string {
  // Quote paths containing spaces/metacharacters for common POSIX shells.
  const argument = file.startsWith("-") ? "./" + file : file;
  return /^[a-zA-Z0-9_./:-]+$/.test(argument) ? argument : "'" + argument.replace(/'/g, "'\\''") + "'";
}

function initFile(file: string, force: boolean, cwd: string, io: CliIo): number {
  const target = resolve(cwd, file);
  try {
    if (force) {
      try {
        if (!lstatSync(target).isFile()) usage(`Cannot overwrite ${JSON.stringify(file)}: not a regular file.`);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") throw error;
      }
    }
    writeFileSync(target, starter, { encoding: "utf8", flag: force ? "w" : "wx" });
  } catch (error) {
    if (error instanceof UsageError) throw error;
    if (errorCode(error) === "EEXIST" && !force) {
      return usage(`Refusing to overwrite ${JSON.stringify(file)}. Use --force to replace an existing file.`);
    }
    return usage(`Cannot write ${JSON.stringify(file)}: ${fileError(error)}.`);
  }
  io.stdout(`Created ${visiblePath(file)}.\nNext: balans run ${nextStepPath(file)}\n`);
  return 0;
}

function visiblePath(file: string): string {
  return file.replace(/[\x00-\x1f\x7f-\x9f]/g, char => JSON.stringify(char).slice(1, -1));
}

function formatNumber(value: number): string {
  const absolute = Math.abs(value);
  if (absolute >= 1e9 || (absolute > 0 && absolute < 0.001)) {
    return value.toExponential(3).replace(/\.?(0+)(e[+-]?\d+)$/, "$2");
  }
  return String(Number(value.toFixed(3)));
}

function table(rows: string[][]): string {
  const widths: number[] = [];
  for (const row of rows) {
    for (const [i, cell] of row.entries()) widths[i] = Math.max(widths[i] ?? 0, cell.length);
  }
  const render = (row: string[]) => row.map((cell, i) =>
    i === 0 ? cell.padEnd(widths[i] ?? 0) : cell.padStart(widths[i] ?? 0),
  ).join(" | ");
  const lines = [render(rows[0] ?? []), widths.map(width => "-".repeat(width)).join("-+-")];
  for (const row of rows.slice(1)) lines.push(render(row));
  return lines.join("\n");
}

function humanReport(file: string, report: SimulationReport, ok: boolean): string {
  const c = report.config;
  const lines = [
    `Balans run: ${visiblePath(file)} | ${c.duration} ${c.unit} | ${c.totalSteps} steps | ${c.runs} runs | seed ${c.seed}`,
    "",
    table([
      ["Resource", "Init", "Min", "p50", "Avg", "p95", "Max", "Bankrupt"],
      ...Object.entries(report.resources).map(([name, value]) => [
        name, formatNumber(value.initial), formatNumber(value.min), formatNumber(value.p50),
        formatNumber(value.avg), formatNumber(value.p95), formatNumber(value.max),
        formatNumber(value.bankruptRate * 100) + "%",
      ]),
    ]),
  ];
  if (report.timeline !== undefined) {
    const count = Object.values(report.timeline)[0]?.length ?? 0;
    lines.push("", `Timeline: ${count} checkpoints per resource (use --json to export).`);
  }
  if (report.assertions.length > 0) {
    lines.push("", "Assertions:");
    for (const a of report.assertions) {
      lines.push(`  ${a.passed ? "PASS" : "FAIL"}  ${a.resource}.${a.metric} ${a.operator} ${a.expected} (actual: ${a.actual})`);
    }
  }
  lines.push("", ok ? "PASS" : "FAIL");
  return lines.join("\n") + "\n";
}

function printDiagnostics(source: string, diagnostics: Diagnostic[], io: CliIo): void {
  if (diagnostics.length > 0) io.stderr(formatDiagnostics(source, diagnostics) + "\n");
}

function version(): string {
  try {
    const manifest: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    if (typeof manifest !== "object" || manifest === null || !("version" in manifest) || typeof manifest.version !== "string") {
      return usage("Cannot read Balans package version.");
    }
    return manifest.version;
  } catch {
    return usage("Cannot read Balans package version.");
  }
}

export function runCli(argv: string[], io: CliIo = defaultIo): number {
  try {
    const [command, ...args] = argv;
    if (command === "--help" || command === "-h" || command === "help") {
      if (args.length !== 0) usage("The help command takes no arguments.");
      io.stdout(help);
      return 0;
    }
    if (command === "--version" || command === "-v") {
      if (args.length !== 0) usage("The version command takes no arguments.");
      io.stdout(`balans ${version()}\n`);
      return 0;
    }
    if (command === undefined) usage("Missing command.");
    if (command !== "check" && command !== "run" && command !== "init") usage(`Unknown command ${JSON.stringify(command)}.`);

    const flags = parseFlags(command, args);
    const cwd = io.cwd ?? process.cwd();
    const file = flags.file ?? "economy.econ";
    if (command === "init") return initFile(file, flags.force, cwd, io);

    const source = readSource(file, cwd);
    if (command === "check") {
      const result = check(source);
      if (flags.json) {
        io.stdout(JSON.stringify({ ok: result.ok, file, diagnostics: result.diagnostics }, null, flags.pretty ? 2 : undefined) + "\n");
      } else {
        printDiagnostics(source, result.diagnostics, io);
        if (result.ok) {
          const symbols = result.symbols;
          const count = result.diagnostics.filter(d => d.severity === "warning").length;
          io.stdout(`OK: ${visiblePath(file)} (${symbols?.resources.size ?? 0} resources, ${symbols?.flows.size ?? 0} flows, ${symbols?.rules.size ?? 0} rules, ${count} warnings)\n`);
        }
      }
      return result.ok ? 0 : 1;
    }

    const options: SimulateOptions = {
      recordTimeline: flags.timeline,
      ...(flags.maxBudget === undefined ? {} : { maxWorkBudget: flags.maxBudget }),
    };
    const result = run(source, options);
    printDiagnostics(source, result.diagnostics, io);
    if (result.report !== null) {
      io.stdout(flags.json ? formatReportJson(result.report, flags.pretty) + "\n" : humanReport(file, result.report, result.ok));
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    io.stderr(error instanceof UsageError ? `Error: ${error.message}\nRun balans --help for usage.\n` : "Error: CLI could not complete the requested operation.\n");
    return 2;
  }
}

function isDirectExecution(): boolean {
  if (!process.argv[1]) return false;
  try {
    const moduleUrl = new URL(import.meta.url);
    let filePath = import.meta.filename ?? decodeURIComponent(moduleUrl.pathname);
    if (process.platform === "win32") {
      if (moduleUrl.hostname) filePath = "//" + moduleUrl.hostname + decodeURIComponent(moduleUrl.pathname);
      else filePath = filePath.replace(/^\/([a-zA-Z]:)/, "$1");
    }
    return realpathSync(process.argv[1]) === realpathSync(filePath);
  } catch {
    return false;
  }
}

if (isDirectExecution()) process.exitCode = runCli(process.argv.slice(2));
