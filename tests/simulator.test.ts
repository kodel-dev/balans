import { readFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { check, createPrng, deriveRunSeed, formatDiagnostics, formatReportJson, parse, run, simulate, span } from "../src/index.js";
import type { ProgramNode, RunResult, SimulateOptions, SimulationReport } from "../src/index.js";

const shop = readFileSync(new URL("../examples/rpg_shop.econ", import.meta.url), "utf8");
const gold = "resource gold = 100 min 0\n";
const errors = (result: RunResult | ReturnType<typeof simulate>) => result.diagnostics.filter(d => d.severity === "error").map(d => d.code);
const warnings = (result: RunResult | ReturnType<typeof simulate>) => result.diagnostics.filter(d => d.severity === "warning").map(d => d.code);

function report(source: string, options?: SimulateOptions): SimulationReport {
  const result = run(source, options);
  expect(errors(result)).toEqual([]);
  if (!result.report) throw new Error("Expected a simulation report");
  return result.report;
}

function summary(source: string, resource = "gold") {
  const value = report(source).resources[resource];
  if (!value) throw new Error("Missing resource summary");
  return value;
}

function astOf(source: string): ProgramNode {
  const parsed = parse(source);
  expect(parsed.diagnostics).toEqual([]);
  if (!parsed.ast) throw new Error("Invalid fixture");
  return parsed.ast;
}

describe("PRNG", () => {
  test("Mulberry32 seed 1 matches the fixed reference vector", () => {
    const rng = createPrng(1);
    expect(Array.from({ length: 5 }, () => rng.next())).toEqual([
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522, 0.9810509674716741, 0.9683778982143849,
    ]);
  });

  test("SplitMix32 seed mixer matches locked vectors, including high bits", () => {
    expect([
      deriveRunSeed(42, 0), deriveRunSeed(42, 1), deriveRunSeed(0x10000002a, 0),
      deriveRunSeed(Number.MAX_SAFE_INTEGER, 0), deriveRunSeed(0, 0),
    ]).toEqual([2337700619, 1809864659, 4172635988, 2633322365, 354805152]);
  });

  test("same seed produces the same stream and two PRNGs are independent", () => {
    const a = createPrng(42), b = createPrng(42), other = createPrng(43);
    for (let i = 0; i < 1000; i++) {
      const next = a.next();
      expect(next).toBe(b.next());
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(1);
      expect(Number.isInteger(next * 0x100000000)).toBe(true);
    }
    expect(other.next()).not.toBe(createPrng(42).next());
  });

  test("each run gets a distinct unsigned 32-bit seed and seed wrap is deterministic", () => {
    const seeds = Array.from({ length: 1000 }, (_, index) => deriveRunSeed(2 ** 40 + 7, index));
    expect(new Set(seeds).size).toBe(1000);
    expect(seeds.every(value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff)).toBe(true);
    expect(createPrng(0x100000001).next()).toBe(createPrng(1).next());
    expect(deriveRunSeed(42, 0x100000000)).toBe(deriveRunSeed(42, 0));
  });
});

describe("safety gate, configuration and work budget", () => {
  test("parse errors return null symbols/report without validation or runtime diagnostics", () => {
    const result = run("resource gold = @\nsimulate 1 day");
    expect(result).toMatchObject({ ok: false, ast: null, symbols: null, report: null });
    expect(errors(result).some(code => code === "E101")).toBe(true);
    expect(result.diagnostics.every(item => /^E[12]/.test(item.code))).toBe(true);
  });

  test.each([
    gold + "rule r:\n  gold += missing\nsimulate 1 tick",
    gold + "rule r:\n  gold /= 0\nsimulate 1 tick",
    gold + "rule r when chance(2):\n  gold += 1\nsimulate 1 tick",
    gold + "simulate 0 tick",
    "resource gold = 10 min 20\nsimulate 1 tick",
    gold + "assert gold.avg > 0",
  ])("rejects semantic invalidity before executing any ticks", source => {
    const result = run(source);
    const validated = check(source);
    expect(result.ok).toBe(false);
    expect(result.report).toBeNull();
    expect(result.symbols).toEqual(validated.symbols);
    expect(result.diagnostics).toEqual(validated.diagnostics);
    expect(result.diagnostics.every(d => !d.code.startsWith("E4"))).toBe(true);
  });

  test("simulate directly invokes validator", () => {
    const ast = astOf(gold + "rule r:\n  gold += missing\nsimulate 1 tick");
    const result = simulate(ast);
    expect(result.ok).toBe(false);
    expect(errors(result)).toEqual(["E302"]);
    expect(result.report).toBeNull();
    expect(result.symbols.resources.get("gold")?.initial).toBe(100);
  });

  test("missing simulation emits E401 and preserves warnings", () => {
    const ast = astOf("resource gold = 1\nparam unused = 0");
    const result = simulate(ast);
    expect(result.report).toBeNull();
    expect(result.ok).toBe(false);
    expect(errors(result)).toEqual(["E401"]);
    expect(warnings(result)).toEqual(["W301"]);
    expect(result.diagnostics.find(d => d.code === "E401")?.span).toEqual(ast.span);
    expect(result.symbols.simulation).toBeNull();
  });

  test("default run count/seed and an empty economy are valid", () => {
    const value = report("simulate 2 ticks");
    expect(value.config).toEqual({ duration: 2, unit: "ticks", unitFamily: "tick", baseDuration: 2, stepSize: 1, totalSteps: 2, runs: 1, seed: 1 });
    expect(value.resources).toEqual({});
    expect(value.assertions).toEqual([]);
    expect(value.assertionsPassed).toBe(true);
    expect(report("simulate 1 day", { recordTimeline: true }).timeline).toEqual({});
  });

  test.each([0, -1, 1.5, NaN, Infinity])("rejects invalid maxWorkBudget %s", maxWorkBudget => {
    const result = run(gold + "simulate 1 tick", { maxWorkBudget });
    expect(errors(result)).toEqual(["E402"]);
    expect(result.report).toBeNull();
  });

  test("default 10,000,000 run-step budget rejects excessive work", () => {
    const result = run(gold + "simulate 101 ticks runs 100000");
    expect(errors(result)).toEqual(["E402"]);
    expect(result.diagnostics[0]?.span).toEqual(result.symbols?.simulation?.span);
  });

  test("budget is run-steps rather than base hours, equality accepted", () => {
    const source = gold + "faucet f: +1 gold every 1 day\nsimulate 2 days runs 3";
    expect(errors(run(source, { maxWorkBudget: 5 }))).toEqual(["E402"]);
    expect(report(source, { maxWorkBudget: 6 }).config.totalSteps).toBe(2);
  });

  test("budget rejection precedes potential runtime domain errors", () => {
    const source = gold + "param zero = 0\nrule r:\n  gold /= zero\nsimulate 5 ticks runs 2";
    expect(errors(run(source, { maxWorkBudget: 9 }))).toEqual(["E402"]);
    expect(errors(run(source, { maxWorkBudget: 10 }))).toEqual(["E403"]);
  });

  test("unsafe normalized duration and sample-storage limit are rejected before execution", () => {
    expect(errors(run(gold + "simulate 9007199254740992 ticks", { maxWorkBudget: Number.MAX_VALUE }))).toEqual(["E402"]);
    const source = "resource a = 0\nresource b = 0\nresource c = 0\nresource d = 0\nsimulate 100 ticks runs 100000";
    const result = run(source, { recordTimeline: true });
    expect(errors(result)).toEqual(["E402"]);
    expect(result.diagnostics[0]?.message).toContain("sample storage limit");
    expect(result.report).toBeNull();
  });

  test("defensive API calls with malformed external input return diagnostics", () => {
    expect(run(null as unknown as string)).toMatchObject({ ok: false, ast: null, symbols: null, report: null });
    const result = simulate(null as unknown as ProgramNode);
    expect(result.ok).toBe(false);
    expect(result.report).toBeNull();
    expect(errors(result)).toEqual(["E306"]);
  });

  test("AST and options are not mutated across simulations", () => {
    const ast = astOf(shop);
    const before = structuredClone(ast);
    const options = { recordTimeline: true, maxWorkBudget: 100000 };
    const first = simulate(ast, options);
    const second = simulate(ast, options);
    expect(first).toEqual(second);
    expect(ast).toEqual(before);
    expect(options).toEqual({ recordTimeline: true, maxWorkBudget: 100000 });
  });
});

describe("time resolution and step ordering", () => {
  test("tick family always uses one step per tick", () => {
    const value = report("resource gold = 0\nfaucet f: +2 gold every 3 ticks\nrule r:\n  gold += 1\nsimulate 7 ticks");
    expect(value.config).toMatchObject({ stepSize: 1, totalSteps: 7, baseDuration: 7 });
    expect(value.resources.gold?.avg).toBe(11);
  });

  test.each([
    ["hours", 1], ["days", 24], ["weeks", 168],
  ] as const)("calendar without a flow uses the original %s multiplier", (unit, multiplier) => {
    const value = report(`resource gold = 0\nrule r:\n  gold += 1\nsimulate 2 ${unit}`);
    expect(value.config).toMatchObject({ stepSize: multiplier, totalSteps: 2, baseDuration: multiplier * 2 });
    expect(value.resources.gold?.avg).toBe(2);
  });

  test("GCD uses every normalized interval and simulation unit multiplier", () => {
    const value = report("resource gold = 0\nfaucet halfday: +10 gold every 12 hours\nsink daily: -2 gold every 1 day\nrule r:\n  gold += 1\nsimulate 2 days");
    expect(value.config).toMatchObject({ baseDuration: 48, stepSize: 12, totalSteps: 4 });
    expect(value.resources.gold?.avg).toBe(40);
  });

  test("unreachable intervals still participate in GCD", () => {
    const source = "resource gold = 0\nfaucet f: +1 gold every 100 hours\nrule r:\n  gold += 1\nsimulate 1 day";
    const result = run(source);
    expect(result.ok).toBe(true);
    expect(warnings(result)).toEqual(["W302"]);
    expect(result.report?.config).toMatchObject({ stepSize: 4, totalSteps: 6, baseDuration: 24 });
    expect(result.report?.resources.gold?.avg).toBe(6);
  });

  test("week simulation with non-dividing interval uses GCD rather than minimum", () => {
    const value = report("resource gold = 0\nfaucet f: +1 gold every 10 hours\nrule r:\n  gold += 1\nsimulate 1 week");
    expect(value.config).toMatchObject({ stepSize: 2, totalSteps: 84, baseDuration: 168 });
    expect(value.resources.gold?.avg).toBe(100);
  });

  test("no step-zero firing; schedule equals normalized elapsed time", () => {
    const value = report("resource gold = 0\nfaucet f: +3 gold every 2 ticks\nsimulate 5 ticks", { recordTimeline: true });
    expect(value.timeline?.gold?.map(p => [p.step, p.avg])).toEqual([[1,0],[2,3],[3,3],[4,6],[5,6]]);
  });

  test("faucets always before sinks, regardless of declaration interleaving", () => {
    const source = "resource gold = 5 min 0 max 10\nsink s: -7 gold every 1 tick\nfaucet f: +10 gold every 1 tick\nsimulate 1 tick";
    expect(summary(source).avg).toBe(3);
  });

  test("flow and rule source order; subsequent expressions see mutations", () => {
    const source = "resource gold = 1\nfaucet a: +gold gold every 1 tick\nsink s1: -(gold / 2) gold every 1 tick\nfaucet b: +gold gold every 1 tick\nsink s2: -1 gold every 1 tick\nrule r:\n  gold += 2\nrule r2:\n  gold *= 3\nsimulate 1 tick";
    expect(summary(source).avg).toBe(9);
  });

  test("conditions observe prior faucets/sinks/rules", () => {
    const source = "resource gold = 0\nfaucet a: +3 gold every 1 tick\nfaucet b: +2 gold every 1 tick when gold == 3\nsink s: -1 gold every 1 tick when gold == 5\nrule r when gold == 4:\n  gold += 3\nrule r2 when gold == 7:\n  gold += 1\nsimulate 1 tick";
    expect(summary(source).avg).toBe(8);
  });

  test("each rule condition evaluated once per step and all actions executed sequentially", () => {
    const source = "resource gold = 0\nrule r when gold < 1:\n  gold += 1\n  gold += 2\nsimulate 3 ticks";
    expect(summary(source).avg).toBe(3);
  });

  test("immediate min/max clamp after every flow and action", () => {
    const source = "resource gold = 9 min 0 max 10\nfaucet f: +9 gold every 1 tick\nsink s: -5 gold every 1 tick\nrule r:\n  gold += 20\n  gold -= 2\n  gold *= 2\n  gold /= 2\nsimulate 1 tick";
    expect(summary(source).avg).toBe(5);
    expect(summary("resource gold = 1 min 0\nsink s: -100 gold every 1 tick\nrule r:\n  gold += 2\nsimulate 1 tick").avg).toBe(2);
  });

  test("flows may use negative amounts; only declared bounds clamp", () => {
    const source = "resource gold = 1\nfaucet f: +(-3) gold every 1 tick\nsink s: -(-1) gold every 1 tick\nsimulate 1 tick";
    expect(summary(source).avg).toBe(-1);
  });

  test("every assignment operator and cross-resource evaluation", () => {
    const value = report("resource gold = 0\nresource other = 1\nrule r:\n  gold = 10\n  gold += 2\n  gold -= 3\n  gold *= 4\n  gold /= 2\n  other = gold + 1\nsimulate 1 tick");
    expect(value.resources.gold?.avg).toBe(18);
    expect(value.resources.other?.avg).toBe(19);
  });
});

describe("expression execution and short-circuiting", () => {
  test("numeric built-ins, unary minus and math", () => {
    const source = gold + "rule r:\n  gold = min(10, 3) + max(3, 4) * floor(2.9) - ceil(1.2) + -1\nsimulate 1 tick";
    expect(summary(source).avg).toBe(8);
  });

  test("every comparison and boolean operator follows exact typed semantics", () => {
    const source = gold + "rule r when (1 == 1 and 1 != 2) and (1 < 2 and 1 <= 1) and (2 > 1 and 2 >= 2) and not (1 > 2 or 1 == 2):\n  gold += 5\nsimulate 1 tick";
    expect(summary(source).avg).toBe(105);
  });

  test.each([
    ["1 == 2 and 1 / zero > 0", 100],
    ["1 == 1 or 1 / zero > 0", 101],
    ["not (1 == 1 or 1 / zero > 0)", 100],
    ["(1 == 2 and chance(prob)) or 1 == 1", 101],
  ] as const)("short-circuits unsafe RHS: %s", (condition, expected) => {
    const result = report(gold + `param zero = 0\nparam prob = 2\nrule r when ${condition}:\n  gold += 1\nsimulate 1 tick`);
    expect(result.resources.gold?.avg).toBe(expected);
  });

  test.each(["1 == 1 and 1 / zero > 0", "1 == 2 or 1 / zero > 0"])("evaluates RHS when necessary: %s", condition => {
    expect(errors(run(gold + `param zero = 0\nrule r when ${condition}:\n  gold += 1\nsimulate 1 tick`))).toEqual(["E403"]);
  });

  test("skipped flow schedules/conditions and rule conditions never evaluate the amount or actions", () => {
    const source = gold + "param zero = 0\nfaucet a: +(1 / zero) gold every 2 ticks\nfaucet b: +(1 / zero) gold every 1 tick when 1 == 2\nsink s: -(1 / zero) gold every 1 tick when 1 == 2\nrule r when 1 == 2:\n  gold /= zero\nsimulate 1 tick";
    expect(summary(source).avg).toBe(100);
  });

  test("skipped RHS does not consume stochastic draws", () => {
    const source = gold + "rule r when chance(0) and chance(0.5):\n  gold += 1\nrule sampled:\n  gold = rand(0, 1)\nsimulate 1 tick seed 9";
    const rng = createPrng(deriveRunSeed(9, 0));
    rng.next();
    expect(summary(source).avg).toBe(rng.next());
  });

  test("equal rand bounds and deterministic chance endpoints still consume draws", () => {
    const source = gold + "rule r:\n  gold = rand(1, 1)\nrule yes when chance(1):\n  gold += 1\nrule no when chance(0):\n  gold += 1\nrule sampled:\n  gold = rand(0, 1)\nsimulate 1 tick seed 9";
    const rng = createPrng(deriveRunSeed(9, 0));
    rng.next(); rng.next(); rng.next();
    expect(summary(source).avg).toBe(rng.next());
  });

  test("left-to-right function arguments and operands consume draws in source order", () => {
    const source = gold + "rule r:\n  gold = rand(rand(0, 1), rand(1, 2)) + rand(0, 1)\nsimulate 1 tick seed 123";
    const rng = createPrng(deriveRunSeed(123, 0));
    const a = rng.next(), b = 1 + rng.next(), c = a + rng.next() * (b - a), d = rng.next();
    expect(summary(source).avg).toBe(c + d);
  });

  test("engine never uses Math.random", () => {
    const mocked = vi.spyOn(Math, "random").mockImplementation(() => { throw new Error("Non-deterministic RNG"); });
    try { expect(run(shop).report).not.toBeNull(); }
    finally { mocked.mockRestore(); }
  });
});

describe("E403–E405 runtime diagnostics", () => {
  test.each([
    gold + "param zero = 0\nrule r:\n  gold = 1 / zero\nsimulate 1 tick",
    gold + "param zero = -0\nrule r:\n  gold /= zero\nsimulate 1 tick",
    gold + "rule r:\n  gold = 1 / (2 - 2)\nsimulate 1 tick",
    gold + "param zero = 0\nfaucet f: +(1 / zero) gold every 1 tick\nsimulate 1 tick",
  ])("reports runtime division by zero", source => {
    const result = run(source);
    expect(errors(result)).toEqual(["E403"]);
    expect(result.ok).toBe(false);
    expect(result.report).toBeNull();
  });

  test("runtime code identifies the exact divisor span and formats it", () => {
    const source = gold + "param zero = 0\nrule r:\n  gold /= zero\nsimulate 1 tick";
    const result = run(source);
    const d = result.diagnostics[0];
    expect(d?.span).toEqual({ line: 4, col: 11, endLine: 4, endCol: 15 });
    expect(formatDiagnostics(source, result.diagnostics)).toContain("4 |   gold /= zero\n  |           ^^^^");
  });

  test.each([
    gold + "param p = 2\nrule r when chance(p):\n  gold += 1\nsimulate 1 tick",
    gold + "param p = -0.1\nrule r when chance(p):\n  gold += 1\nsimulate 1 tick",
    gold + "param low = 10\nparam high = 5\nrule r:\n  gold += rand(low, high)\nsimulate 1 tick",
    gold + "rule r when chance(1 + 1):\n  gold += 1\nsimulate 1 tick",
  ])("reports dynamic built-in domain errors", source => {
    const result = run(source);
    expect(errors(result)).toEqual(["E404"]);
    expect(result.report).toBeNull();
  });

  const huge = "1" + "0".repeat(308);
  test.each([
    `resource gold = 1\nparam huge = ${huge}\nrule r:\n  gold = huge * 10\nsimulate 1 tick`,
    `resource gold = 1 min 0 max 10\nparam huge = ${huge}\nrule r:\n  gold = huge\nsimulate 1 tick\nrule overflow:\n  gold *= huge`,
    `resource gold = ${huge}\nfaucet f: +${huge} gold every 1 tick\nsimulate 1 tick`,
    `resource gold = 1\nparam low = -${huge}\nparam high = ${huge}\nrule r:\n  gold = rand(low, high)\nsimulate 1 tick`,
    `resource gold = ${huge}\nsimulate 1 tick runs 2`,
  ])("refuses non-finite expressions, mutations and aggregates", source => {
    const result = run(source);
    expect(errors(result)).toEqual(["E405"]);
    expect(result.report).toBeNull();
  });

  test("non-finite initial value in externally supplied AST is rejected", () => {
    const ast = astOf("resource gold = 1\nsimulate 1 tick");
    const node = ast.body[0];
    if (node?.type !== "ResourceDecl") throw new Error("Invalid fixture");
    node.initial = Infinity;
    expect(errors(simulate(ast))).toEqual(["E405"]);
  });

  test("warnings are retained on runtime failure", () => {
    const result = run(gold + "param unused = 0\nparam zero = 0\nrule r:\n  gold /= zero\nsimulate 1 tick");
    expect(errors(result)).toEqual(["E403"]);
    expect(warnings(result)).toEqual(["W301"]);
    expect(result.report).toBeNull();
  });

  test("deep unary chain and flat arithmetic do not overflow the JavaScript stack", () => {
    const source = gold + "rule r:\n  gold = " + "-".repeat(12000) + "1 + " + Array(12000).fill("1").join(" + ") + "\nsimulate 1 tick";
    expect(summary(source).avg).toBe(12001);
  });

  test("cyclic AST is rejected by static validation before execution", () => {
    const ast = astOf(gold + "rule r:\n  gold = -1\nsimulate 1 tick");
    const node = ast.body[1];
    if (node?.type !== "RuleDecl" || node.actions[0]?.value.type !== "UnaryExpr") throw new Error("Invalid fixture");
    node.actions[0].value.operand = node.actions[0].value;
    expect(errors(simulate(ast))).toEqual(["E306"]);
  });
});

describe("metrics, bankruptcy and assertions", () => {
  test("single run terminal metrics equal its terminal value", () => {
    expect(summary(gold + "rule r:\n  gold += 3\nsimulate 2 ticks")).toEqual({
      initial: 100, min: 106, max: 106, avg: 106, p50: 106, p95: 106, bankruptRate: 0,
    });
  });

  test("R-7 metrics use sorted terminal samples, not temporal averages", () => {
    const source = gold + "rule r:\n  gold = floor(rand(0, 100))\nsimulate 2 ticks runs 4 seed 42";
    const numbers = Array.from({ length: 4 }, (_, index) => {
      const rng = createPrng(deriveRunSeed(42, index)); rng.next(); return Math.floor(rng.next() * 100);
    }).sort((a,b) => a-b);
    const [a,b,c,d] = numbers;
    if (a === undefined || b === undefined || c === undefined || d === undefined) throw new Error("Invalid fixture");
    const value = summary(source);
    expect(value).toMatchObject({ min: a, max: d, avg: (a+b+c+d)/4, p50: b + 0.5 * (c-b), p95: c + (0.95*3-2)*(d-c) });
  });

  test("two-sample percentile interpolation", () => {
    const source = gold + "rule r:\n  gold = rand(1, 2)\nsimulate 1 tick runs 2 seed 42";
    const numbers = [0, 1].map(index => 1 + createPrng(deriveRunSeed(42,index)).next()).sort((a,b)=>a-b);
    const lo = numbers[0] ?? 0, hi = numbers[1] ?? 0;
    expect(summary(source)).toMatchObject({ min: lo, max: hi, p50: lo + .5*(hi-lo), p95: lo + .95*(hi-lo) });
  });

  test("bankruptcy is at end-of-step only, not at initialization or transient mutations", () => {
    expect(summary("resource gold = 0 min 0\nfaucet f: +1 gold every 1 tick\nsimulate 1 tick").bankruptRate).toBe(0);
    expect(summary("resource gold = 1 min 0\nsink s: -5 gold every 1 tick\nrule r:\n  gold += 1\nsimulate 1 tick").bankruptRate).toBe(0);
    expect(summary("resource gold = 1 min 1\nsink s: -10 gold every 1 tick\nsimulate 1 tick").bankruptRate).toBe(0);
    expect(summary("resource gold = 1\nsink s: -2 gold every 1 tick\nsimulate 1 tick").bankruptRate).toBe(1);
  });

  test("recovery does not erase earlier bankruptcy", () => {
    const source = "resource gold = 1 min 0\nresource stepper = 0\nrule r:\n  stepper += 1\nrule first when stepper == 1:\n  gold = 0\nrule later when stepper == 2:\n  gold = 10\nsimulate 2 ticks";
    expect(summary(source)).toMatchObject({ min: 10, max: 10, bankruptRate: 1 });
  });

  test("bankruptRate counts runs, never number of bankrupt steps", () => {
    const n = 40;
    const source = gold + `rule r when chance(0.25):\n  gold = 0\nsimulate 3 ticks runs ${n} seed 31`;
    let bankrupt = 0;
    for (let index = 0; index < n; index++) {
      const rng = createPrng(deriveRunSeed(31, index));
      let hit = false;
      for (let step = 0; step < 3; step++) if (rng.next() < .25) hit = true;
      if (hit) bankrupt++;
    }
    const value = summary(source);
    expect(value.bankruptRate).toBe(bankrupt/n);
    expect(value.bankruptRate).toBeGreaterThan(0);
    expect(value.bankruptRate).toBeLessThan(1);
  });

  test("negative zero is normalized in all resource, timeline and assertion values", () => {
    const value = report("resource gold = -0\nrule r:\n  gold = -0\nsimulate 1 tick\nassert gold.min == -0",{recordTimeline:true});
    expect(Object.values(value.resources.gold ?? {}).every(n => !Object.is(n, -0))).toBe(true);
    expect(value.timeline?.gold?.[0]?.avg).toBe(0);
    expect(value.assertions[0]?.expected).toBe(0);
    expect(value.assertions[0]?.actual).toBe(0);
    expect(value.resources.gold?.bankruptRate).toBe(1);
  });

  test("all six comparisons and all metric names, in assertion source order", () => {
    const source = gold + "simulate 1 tick\nassert gold.min == 100\nassert gold.max != 101\nassert gold.avg < 101\nassert gold.p50 <= 100\nassert gold.p95 > 99\nassert gold.p95 >= 100\nassert gold.bankrupt_rate == 0";
    const result = run(source);
    expect(result.ok).toBe(true);
    expect(result.report?.assertionsPassed).toBe(true);
    expect(result.report?.assertions.map(a => [a.metric, a.operator, a.passed])).toEqual([
      ["min","==",true],["max","!=",true],["avg","<",true],["p50","<=",true],["p95",">",true],["p95",">=",true],["bankrupt_rate","==",true],
    ]);
    expect(result.report?.assertions[0]?.span).toEqual(astOf(source).body[2]?.span);
  });

  test("failed assertion keeps completed report but ok=false without a runtime diagnostic", () => {
    const result = run(gold + "simulate 1 tick\nassert gold.avg >= 200\nassert gold.min == 100");
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toEqual([]);
    expect(result.report?.assertionsPassed).toBe(false);
    expect(result.report?.assertions).toMatchObject([
      { resource:"gold",metric:"avg",operator:">=",expected:200,actual:100,passed:false },
      { resource:"gold",metric:"min",operator:"==",expected:100,actual:100,passed:true },
    ]);
  });

  test("warning-only result is successful with or without assertions", () => {
    const result = run(gold + "param unused = 1\nfaucet f: +1 gold every 2 ticks\nsimulate 1 tick\nassert gold.avg == 100");
    expect(result.ok).toBe(true);
    expect(result.report?.assertionsPassed).toBe(true);
    expect(warnings(result)).toEqual(["W301","W302"]);
    expect(errors(result)).toEqual([]);
  });
});

describe("timeline, JSON reporter and reproducibility", () => {
  test("timeline omitted by default and when false", () => {
    const source = gold + "simulate 2 ticks";
    expect(report(source)).not.toHaveProperty("timeline");
    expect(report(source, { recordTimeline: false })).not.toHaveProperty("timeline");
  });

  test("timeline aggregates across runs at every checkpoint and has elapsed base units", () => {
    const source = gold + "faucet f: +rand(0,1) gold every 12 hours\nsimulate 1 day runs 2 seed 2";
    const value = report(source, {recordTimeline:true});
    const first = [0,1].map(index => createPrng(deriveRunSeed(2,index)));
    const sampled = first.map(rng => 100 + rng.next());
    const sorted = sampled.slice().sort((a,b) => a-b);
    const lo = sorted[0] ?? 0, hi = sorted[1] ?? 0;
    expect(value.timeline?.gold?.[0]).toEqual({step:1,elapsed:12,avg:(lo+hi)/2,p50:lo+.5*(hi-lo),p95:lo+.95*(hi-lo)});
    expect(value.timeline?.gold?.[1]).toMatchObject({step:2,elapsed:24,avg:value.resources.gold?.avg,p50:value.resources.gold?.p50,p95:value.resources.gold?.p95});
  });

  test("timeline is capped at 100 evenly distributed points including final", () => {
    const value = report("resource gold = 0\nrule r:\n  gold += 1\nsimulate 205 ticks", {recordTimeline:true});
    const points = value.timeline?.gold ?? [];
    expect(points).toHaveLength(100);
    expect(points.map(p => p.step)).toEqual(Array.from({length:100},(_, i) => Math.ceil((i+1)*205/100)));
    expect(points.at(-1)).toEqual({step:205,elapsed:205,avg:205,p50:205,p95:205});
  });

  test("timeline does not affect RNG, terminal summaries or assertions", () => {
    const plain = report(shop);
    const sampled = report(shop, {recordTimeline:true});
    const {timeline,...rest} = sampled;
    expect(rest).toEqual(plain);
    expect(timeline?.gold).toHaveLength(60);
    expect(timeline?.gold?.at(-1)?.avg).toBe(plain.resources.gold?.avg);
  });

  test("different runs reset every resource; seed changes report", () => {
    const source = gold + "resource other = 4\nrule r:\n  gold += rand(0,1)\n  other += 1\nsimulate 1 tick runs 1000 seed ";
    const a = report(source+"42"), b = report(source+"42"), c = report(source+"43");
    expect(a).toEqual(b);
    expect(a.resources.other).toMatchObject({min:5,max:5,avg:5});
    expect(a.resources.gold?.min).toBeGreaterThanOrEqual(100);
    expect(a.resources.gold?.max).toBeLessThan(101);
    expect(a.resources.gold).not.toEqual(c.resources.gold);
  });

  test("different high bits of a 53-bit seed change the report", () => {
    const source = gold + "rule r:\n  gold += rand(0,1)\nsimulate 1 tick runs 3 seed ";
    expect(report(source+"42").resources.gold).not.toEqual(report(source+"4294967338").resources.gold);
  });

  test("source declaration order, safe record keys and exact JSON schema", () => {
    const source = "resource z = 1\nresource __proto__ = 2\nresource constructor = 3\nresource a = 4\nsimulate 1 tick\nassert a.avg == 4";
    const value = report(source, {recordTimeline:true});
    expect(Object.keys(value)).toEqual(["schemaVersion","config","resources","assertions","assertionsPassed","timeline"]);
    expect(Object.keys(value.resources)).toEqual(["z","__proto__","constructor","a"]);
    expect(Object.keys(value.timeline ?? {})).toEqual(["z","__proto__","constructor","a"]);
    expect(value.resources["__proto__"]?.avg).toBe(2);
    expect(Object.getPrototypeOf(value.resources)).toBe(Object.prototype);
    expect(Object.keys(value.resources.a ?? {})).toEqual(["initial","min","max","avg","p50","p95","bankruptRate"]);
    expect(value.schemaVersion).toBe("0.1.0");
    const json = formatReportJson(value);
    expect(json).toBe(JSON.stringify(value));
    expect(json.endsWith("\n")).toBe(false);
    expect(JSON.parse(json)).toEqual(value);
    expect(formatReportJson(value,true)).toBe(JSON.stringify(value,null,2));
    expect(formatReportJson(value,false)).toBe(json);
  });

  test("full RPG Shop example is deterministic and detects actual bankruptcy", () => {
    const first = run(shop, {recordTimeline:true});
    const second = run(shop, {recordTimeline:true});
    expect(first.diagnostics).toEqual([]);
    expect(first.report).not.toBeNull();
    expect(first.ok).toBe(false);
    if (!first.report || !second.report) throw new Error("Missing example report");
    expect(first.report.config).toEqual({ duration:60,unit:"days",unitFamily:"calendar",baseDuration:1440,stepSize:24,totalSteps:60,runs:500,seed:42 });
    expect(first.report.resources.gold).toEqual({
      initial:100,min:0,max:748.0131196882576,avg:441.28404242659917,p50:456.96582447970286,p95:675.8734254760202,bankruptRate:.492,
    });
    expect(first.report.resources.shop_level).toEqual({initial:1,min:4,max:6,avg:5.028,p50:5,p95:5,bankruptRate:0});
    expect(first.report.assertions.map(a => a.passed)).toEqual([false,true,true]);
    expect(formatReportJson(first.report)).toBe(formatReportJson(second.report));
  });
});
