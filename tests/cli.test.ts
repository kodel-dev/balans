import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { runCli } from "../src/cli.js";
import type { CliIo } from "../src/cli.js";
import { check, run } from "../src/index.js";
import type { SimulationReport } from "../src/index.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const bin = resolve(root, "dist/cli.js");
const rpg = "examples/rpg_shop.econ";
const idle = "examples/idle_tycoon.econ";
const gacha = "examples/gacha_pity.econ";
const version = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version;
let temp: string;

beforeEach(() => { temp = mkdtempSync(join(tmpdir(), "balans-cli-")); });
afterEach(() => { rmSync(temp, { recursive: true, force: true }); });

interface Captured {
  code: number;
  stdout: string;
  stderr: string;
}

function invoke(argv: string[], cwd = root): Captured {
  let stdout = "";
  let stderr = "";
  const io: CliIo = { stdout: text => { stdout += text; }, stderr: text => { stderr += text; }, cwd };
  const code = runCli(argv, io);
  return { code, stdout, stderr };
}

function fixture(name: string, source: string): string {
  const path = join(temp, name);
  writeFileSync(path, source, "utf8");
  return path;
}

function subprocess(args: string[], cwd = root): Captured {
  const result = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8", timeout: 20_000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  return { code: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

function expectUsage(value: Captured, message: string): void {
  expect(value.code).toBe(2);
  expect(value.stdout).toBe("");
  expect(value.stderr).toContain(message);
  expect(value.stderr).not.toMatch(/Error:.*\n\s+at /);
}

function parseReport(value: Captured): SimulationReport {
  expect(value.stdout.endsWith("\n")).toBe(true);
  return JSON.parse(value.stdout) as SimulationReport;
}

const simple = "resource gold = 10 min 0\nfaucet f: +2 gold every 1 tick\nsimulate 2 ticks\nassert gold.avg == 14";
const warning = "resource gold = 10\nparam unused = 1\nsimulate 1 tick";
const runtimeError = "resource gold = 1\nparam zero = 0\nrule bad:\n  gold /= zero\nsimulate 1 tick";

describe("CLI usage and flags", () => {
  test.each(["--help", "-h", "help"])("%s prints usage and exits zero", flag => {
    const result = invoke([flag]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("balans check <file>");
    expect(result.stdout).toContain("balans run <file>");
    expect(result.stdout).toContain("balans init [file]");
  });

  test.each(["--version", "-v"])("%s matches package version", flag => {
    expect(invoke([flag])).toEqual({ code: 0, stdout: `balans ${version}\n`, stderr: "" });
  });

  test.each([
    [[], "Missing command"],
    [["unknown"], "Unknown command"],
    [["--wat"], "Unknown command"],
    [["check"], "Missing file path"],
    [["run"], "Missing file path"],
    [["check", "--json"], "Missing file path"],
    [["run", "--pretty"], "Missing file path"],
    [["check", rpg, "--nope"], "Unknown flag"],
    [["check", rpg, "--timeline"], "Unknown flag"],
    [["check", rpg, "--max-budget", "5"], "Unknown flag"],
    [["run", rpg, "--force"], "Unknown flag"],
    [["init", "--json"], "Unknown flag"],
    [["init", "--pretty"], "Unknown flag"],
    [["init", "--timeline"], "Unknown flag"],
    [["check", rpg, idle], "Unexpected argument"],
    [["run", rpg, gacha], "Unexpected argument"],
    [["init", "one.econ", "two.econ"], "Unexpected argument"],
    [["--version", "extra"], "takes no arguments"],
    [["help", "extra"], "takes no arguments"],
    [["check", ""], "File path cannot be empty"],
  ] as const)("rejects invalid invocation %#", (argv, message) => {
    expectUsage(invoke([...argv], temp), message);
  });

  test.each(["abc", "0", "-1", "2.5", "NaN", "Infinity", "9007199254740992", "3e4", "--json"])("rejects invalid budget value %s", budget => {
    expectUsage(invoke(["run", rpg, "--max-budget", budget]), "--max-budget requires a positive safe integer");
  });

  test("missing budget value is usage error", () => {
    expectUsage(invoke(["run", rpg, "--max-budget"]), "--max-budget requires");
  });

  test.each(["check","run"])("missing or unreadable file is usage error for %s, including JSON mode", command => {
    expectUsage(invoke([command, "missing.econ", "--json"], temp), "file or parent directory not found");
    expectUsage(invoke([command, temp, "--json"], temp), "not a regular file");
  });

  test("relative paths resolve against injected cwd, even when containing spaces", () => {
    fixture("my economy.econ", simple);
    const result = invoke(["check", "--json", "my economy.econ"], temp);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ ok: true, file: "my economy.econ", diagnostics: [] });
  });
});

describe("balans check", () => {
  test("RPG shop checks successfully with exact counts, even though a simulation assertion fails", () => {
    expect(invoke(["check", rpg])).toEqual({
      code: 0, stdout: "OK: examples/rpg_shop.econ (2 resources, 2 flows, 2 rules, 0 warnings)\n", stderr: "",
    });
  });

  test("warnings-only returns zero and prints diagnostics to stderr", () => {
    const result = invoke(["check", fixture("warning.econ", warning)]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("1 warnings");
    expect(result.stderr).toContain("warning[W301]");
  });

  test.each([
    ["resource gold = @", "E101"],
    ["resource gold = 1 min 2", "E304"],
    ["resource gold = 1\nrule r:\n  gold += absent", "E302"],
  ])("syntax/semantic error prints diagnostic and returns one", (source, code) => {
    const result = invoke(["check", fixture("bad.econ", source)]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(`error[${code}]`);
    expect(result.stderr).not.toMatch(/\n\s+at /);
  });

  test.each([false, true])("JSON check has exact schema and pure stdout (pretty=%s)", pretty => {
    const file = fixture("warning.econ", warning);
    const result = invoke(["check", file, "--json", ...(pretty ? ["--pretty"] : [])]);
    const expected = { ok: true, file, diagnostics: check(warning).diagnostics };
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe(JSON.stringify(expected, null, pretty ? 2 : undefined) + "\n");
  });

  test("JSON check errors retain diagnostics in stdout and use exit one", () => {
    const source = "resource gold = 1 min 2";
    const file = fixture("bad.econ", source);
    const result = invoke(["check", file, "--json"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("");
    const parsed = JSON.parse(result.stdout);
    expect(parsed).toEqual({ ok: false, file, diagnostics: check(source).diagnostics });
    expect(parsed.diagnostics[0].code).toBe("E304");
  });
});

describe("balans run", () => {
  test("RPG bankruptcy assertion failure prints complete aligned human report", () => {
    const result = invoke(["run", rpg]);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("Balans run: examples/rpg_shop.econ | 60 days | 60 steps | 500 runs | seed 42");
    expect(result.stdout).toMatch(/Resource\s+\|\s+Init\s+\|\s+Min\s+\|\s+p50\s+\|\s+Avg\s+\|\s+p95\s+\|\s+Max\s+\|\s+Bankrupt/);
    expect(result.stdout).toMatch(/gold\s+\|\s+100.*49\.2%/);
    expect(result.stdout).toContain("shop_level");
    expect(result.stdout).toContain("FAIL  gold.bankrupt_rate <= 0.05 (actual: 0.492)");
    expect(result.stdout).toContain("PASS  gold.p95 <= 10000");
    expect(result.stdout).toContain("PASS  shop_level.avg >= 3");
    expect(result.stdout.endsWith("\nFAIL\n")).toBe(true);
    const rows = result.stdout.split("\n").filter(line => line.includes("|") && line.split("|").length === 8);
    expect(new Set(rows.map(line => line.length)).size).toBe(1);
  });

  test.each([false, true])("failed assertion retains full JSON report, pretty=%s", pretty => {
    const result = invoke(["run", rpg, "--json", ...(pretty ? ["--pretty"] : [])]);
    const expected = run(readFileSync(join(root,rpg), "utf8")).report;
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("");
    expect(parseReport(result)).toEqual(expected);
    expect(parseReport(result).assertionsPassed).toBe(false);
    expect(result.stdout).toBe(JSON.stringify(expected, null, pretty ? 2 : undefined) + "\n");
  });

  test.each([idle,gacha])("passing example %s has clean check and successful run", file => {
    const checked = invoke(["check",file,"--json"]);
    expect(checked.code).toBe(0);
    expect(JSON.parse(checked.stdout)).toEqual({ok:true,file,diagnostics:[]});
    expect(checked.stderr).toBe("");
    const result = invoke(["run",file,"--json"]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    const value = parseReport(result);
    expect(value.assertionsPassed).toBe(true);
    expect(value.assertions.every(a => a.passed)).toBe(true);
    expect(value.config.runs).toBe(500);
  });

  test("Idle Tycoon progress and reserve targets pass", () => {
    const result = parseReport(invoke(["run", idle, "--json"]));
    expect(result.resources.gold?.bankruptRate).toBe(0);
    expect(result.resources.gold?.p95).toBeLessThanOrEqual(600);
    expect(result.resources.shop_level?.avg).toBe(10);
  });

  test("Gacha pity example guarantees at least nine rare items from ninety pulls", () => {
    const result = parseReport(invoke(["run", gacha, "--json"]));
    expect(result.resources.pulls?.min).toBe(90);
    expect(result.resources.rare_items?.min).toBe(9);
    expect(result.resources.rare_items?.avg).toBe(12.438);
    expect(result.resources.gems?.bankruptRate).toBe(0);
    expect(result.resources.pity?.max).toBe(9);
  });

  test("warnings-only run stays successful and stderr is the only warning destination in JSON mode", () => {
    const file = fixture("warning.econ", warning);
    const human = invoke(["run", file]);
    expect(human.code).toBe(0);
    expect(human.stderr).toContain("warning[W301]");
    expect(human.stdout.endsWith("\nPASS\n")).toBe(true);
    const json = invoke(["run", file, "--json"]);
    expect(json.code).toBe(0);
    expect(json.stderr).toContain("warning[W301]");
    expect(json.stdout).not.toContain("W301");
    expect(parseReport(json).assertionsPassed).toBe(true);
  });

  test.each([
    ["resource gold = @", "E101"],
    ["resource gold = 1 min 2", "E304"],
    ["resource gold = 1", "E401"],
    [runtimeError, "E403"],
  ])("aborted run has no stdout in either mode and code one", (source, code) => {
    const file = fixture("bad.econ", source);
    for (const flags of [[],["--json"]]) {
      const result = invoke(["run",file,...flags]);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(`error[${code}]`);
      expect(result.stderr).not.toMatch(/\n\s+at /);
    }
  });

  test("run --max-budget 10 aborts cleanly with E402, not CLI usage error", () => {
    const result = invoke(["run",rpg,"--json","--max-budget","10"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("error[E402]");
  });

  test("valid budget at exact work limit passes", () => {
    const result = invoke(["run",fixture("simple.econ",simple),"--max-budget","2","--json"]);
    expect(result.code).toBe(0);
    expect(parseReport(result).resources.gold?.avg).toBe(14);
  });

  test("timeline option adds checkpoints; pretty emits indented JSON", () => {
    const file=fixture("simple.econ",simple);
    const plain = invoke(["run",file,"--json"]);
    expect(parseReport(plain)).not.toHaveProperty("timeline");
    const timeline=invoke(["run",file,"--json","--pretty","--timeline"]);
    expect(timeline.code).toBe(0);
    const value=parseReport(timeline);
    expect(timeline.stdout).toBe(JSON.stringify(value,null,2)+"\n");
    expect(value.timeline?.gold).toEqual([
      {step:1,elapsed:1,avg:12,p50:12,p95:12},
      {step:2,elapsed:2,avg:14,p50:14,p95:14},
    ]);
    expect(invoke(["run",file,"--timeline"]).stdout).toContain("Timeline: 2 checkpoints");
  });

  test("human table also supports an economy with no resources", () => {
    const result = invoke(["run",fixture("empty.econ","simulate 1 tick")]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Resource");
    expect(result.stdout.endsWith("\nPASS\n")).toBe(true);
  });
});

describe("balans init", () => {
  test("creates default economy, with helpful confirmation and passing check/run", () => {
    const result = invoke(["init"],temp);
    expect(result).toEqual({code:0,stdout:"Created economy.econ.\nNext: balans run economy.econ\n",stderr:""});
    const source = readFileSync(join(temp,"economy.econ"),"utf8");
    expect(source).toContain("# Balans starter economy");
    expect(check(source).diagnostics).toEqual([]);
    expect(run(source).ok).toBe(true);
    expect(invoke(["check","economy.econ"],temp).code).toBe(0);
    expect(invoke(["run","economy.econ"],temp).code).toBe(0);
  });

  test("refuses overwrite without force, leaves original bytes intact", () => {
    const file=fixture("economy.econ","original contents\n");
    const result=invoke(["init"],temp);
    expectUsage(result,"Refusing to overwrite");
    expect(result.stderr).toContain("--force");
    expect(readFileSync(file,"utf8")).toBe("original contents\n");
  });

  test("force overwrites existing regular file and generated economy passes", () => {
    const file=fixture("custom.econ","original");
    const result=invoke(["init","custom.econ","--force"],temp);
    expect(result.code).toBe(0);
    expect(readFileSync(file,"utf8")).not.toBe("original");
    expect(invoke(["run","custom.econ","--json"],temp).code).toBe(0);
  });

  test("custom filename with spaces is quoted for the next command", () => {
    const result=invoke(["init","my economy.econ"],temp);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Next: balans run 'my economy.econ'");
    expect(existsSync(join(temp,"my economy.econ"))).toBe(true);
  });

  test("force may also create a missing file", () => {
    expect(invoke(["init","new.econ","--force"],temp).code).toBe(0);
    expect(existsSync(join(temp,"new.econ"))).toBe(true);
  });

  test("missing parent or directory target returns two without creating extra paths", () => {
    expectUsage(invoke(["init","absent/child.econ"],temp),"file or parent directory not found");
    expect(existsSync(join(temp,"absent"))).toBe(false);
    expectUsage(invoke(["init",temp,"--force"],temp),"not a regular file");
  });

  test.skipIf(process.platform === "win32")("force refuses symlink target rather than overwriting unrelated file", () => {
    const target = fixture("real.econ","untouched");
    const alias = join(temp,"link.econ");
    symlinkSync(target,alias);
    expectUsage(invoke(["init","link.econ","--force"],temp),"not a regular file");
    expect(readFileSync(target,"utf8")).toBe("untouched");
  });
});

describe("built CLI subprocess", () => {
  beforeAll(() => {
    // Build from current sources, including when npm test runs in a fresh checkout.
    const npm = process.env.npm_execpath;
    if (npm) {
      execFileSync(process.execPath,[npm,"run","build"],{cwd:root,encoding:"utf8",timeout:30_000});
    } else {
      execFileSync(process.execPath,[resolve(root,"node_modules/typescript/bin/tsc"),"-p","tsconfig.build.json"],{cwd:root,encoding:"utf8",timeout:30_000});
      chmodSync(bin,0o755);
    }
  },40_000);

  test("built bin contains shebang, and manifest points to it", () => {
    expect(readFileSync(bin,"utf8").split("\n")[0]).toBe("#!/usr/bin/env node");
    const manifest=JSON.parse(readFileSync(join(root,"package.json"),"utf8"));
    expect(manifest.bin.balans).toBe("./dist/cli.js");
    expect(manifest.engines.node).toBe(">=20");
    expect(manifest.private).not.toBe(true);
    expect(Object.keys(manifest.dependencies ?? {})).toHaveLength(0);
    expect(manifest.scripts.prepublishOnly).toBe("npm run typecheck && npm test && npm run build");
    expect(subprocess(["--version"])).toEqual({code:0,stdout:`balans ${version}\n`,stderr:""});
  });

  test("importing compiled runCli never invokes the executable", () => {
    const importer=fixture("importer.mjs",`import { runCli } from ${JSON.stringify(new URL("dist/cli.js",new URL("../",import.meta.url)).href)}; console.log(typeof runCli);`);
    const result=spawnSync(process.execPath,[importer,"--version"],{cwd:temp,encoding:"utf8",timeout:10_000});
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("function\n");
    expect(result.stderr).toBe("");
  });

  test.skipIf(process.platform === "win32")("real executable and npm-style symlink both honor the direct execution guard", () => {
    const direct=spawnSync(bin,["--version"],{cwd:root,encoding:"utf8",timeout:10_000});
    expect(direct.status).toBe(0);
    expect(direct.stdout).toBe(`balans ${version}\n`);
    const alias=join(temp,"balans");
    symlinkSync(bin,alias);
    const result=spawnSync(alias,["--version"],{cwd:temp,encoding:"utf8",timeout:10_000});
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`balans ${version}\n`);
    expect(result.stderr).toBe("");
  });

  test("built check and run return actual subprocess status, preserving assertion report", () => {
    expect(subprocess(["check",rpg]).code).toBe(0);
    const result=subprocess(["run",rpg]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("FAIL  gold.bankrupt_rate <= 0.05 (actual: 0.492)");
    expect(result.stdout.endsWith("\nFAIL\n")).toBe(true);
    expect(result.stderr).toBe("");
    const json=subprocess(["run",rpg,"--json"]);
    expect(json.code).toBe(1);
    expect(parseReport(json).assertionsPassed).toBe(false);
  });

  test("built passing examples output clean text and pure JSON", () => {
    const human=subprocess(["run",idle]);
    expect(human.code).toBe(0);
    expect(human.stdout.endsWith("\nPASS\n")).toBe(true);
    expect(human.stderr).toBe("");
    const json=subprocess(["run",gacha,"--json","--pretty","--timeline"]);
    expect(json.code).toBe(0);
    expect(json.stderr).toBe("");
    expect(parseReport(json).assertionsPassed).toBe(true);
    expect(parseReport(json).timeline?.gems).toHaveLength(90);
  });

  test("built usage error and language/runtime errors have distinct statuses", () => {
    expectUsage(subprocess(["run","missing.econ"],temp),"file or parent directory not found");
    const result=subprocess(["run",rpg,"--max-budget","10","--json"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("error[E402]");
  });

  test("built init works in unrelated cwd, preserves existing files and runs passing starter", () => {
    expect(subprocess(["init"],temp).code).toBe(0);
    const file=join(temp,"economy.econ");
    const previous=readFileSync(file,"utf8");
    expectUsage(subprocess(["init"],temp),"Refusing to overwrite");
    expect(readFileSync(file,"utf8")).toBe(previous);
    expect(subprocess(["init","--force"],temp).code).toBe(0);
    const result=subprocess(["run","economy.econ","--json"],temp);
    expect(result.code).toBe(0);
    expect(parseReport(result).assertionsPassed).toBe(true);
  });
});
