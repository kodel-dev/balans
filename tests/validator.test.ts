import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { check, formatDiagnostics, parse, span, validate } from "../src/index.js";
import type { CheckResult, ExprNode, ProgramNode, SimulateStmt, FlowDecl, ResourceDecl } from "../src/index.js";

const base = "resource gold = 100 min 0\n";
const rule = (action: string, when = "") => base + "rule r" + when + ":\n    " + action;
const errorCodes = (result: CheckResult | ReturnType<typeof validate>) =>
  result.diagnostics.filter(item => item.severity === "error").map(item => item.code);
const warningCodes = (result: CheckResult | ReturnType<typeof validate>) =>
  result.diagnostics.filter(item => item.severity === "warning").map(item => item.code);

function astOf(source: string): ProgramNode {
  const result = parse(source);
  expect(result.diagnostics).toEqual([]);
  if (result.ast === null) throw new Error("Expected syntactically valid fixture");
  return result.ast;
}

describe("check and symbol table", () => {
  test("RPG shop passes without warnings or errors", () => {
    const result = check(readFileSync(new URL("../examples/rpg_shop.econ", import.meta.url), "utf8"));
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.ast?.body).toHaveLength(12);
    expect(result.symbols?.simulation).toMatchObject({ duration: 60, unit: "days", baseDuration: 1440, unitFamily: "calendar", runs: 500, seed: 42 });
    expect(result.symbols?.resources.get("gold")).toMatchObject({ name: "gold", initial: 100, min: 0 });
    expect(result.symbols?.resources.get("shop_level")).toMatchObject({ initial: 1, min: 1, max: 10 });
    expect(result.symbols?.params.get("upkeep")?.used).toBe(true);
    expect(result.symbols?.params.get("base_income")?.used).toBe(true);
    expect(result.symbols?.flows.get("daily_rent")).toMatchObject({ kind: "sink", resource: "gold", interval: 1, unit: "day", baseInterval: 24, unitFamily: "calendar" });
    expect(result.symbols?.rules.get("upgrade_shop")).toMatchObject({ name: "upgrade_shop" });
    expect(result.symbols?.unitFamily).toBe("calendar");
  });

  test("empty program and program without any simulation are valid", () => {
    expect(check("")).toMatchObject({ ok: true, diagnostics: [], symbols: { simulation: null, unitFamily: null } });
    expect(check(base + "rule r:\n  gold += 1").ok).toBe(true);
  });

  test("defaults, tick normalization and map shape", () => {
    const source = base + "param p = 1\nfaucet f: +p gold every 2 ticks\nrule r:\n  gold += p\nsimulate 2 tick";
    const result = check(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.symbols?.resources).toBeInstanceOf(Map);
    expect(result.symbols?.params).toBeInstanceOf(Map);
    expect(result.symbols?.flows).toBeInstanceOf(Map);
    expect(result.symbols?.rules).toBeInstanceOf(Map);
    expect(result.symbols?.unitFamily).toBe("tick");
    expect(result.symbols?.simulation).toMatchObject({ baseDuration: 2, unitFamily: "tick", runs: 1, seed: 1 });
    expect(result.symbols?.params.get("p")).toMatchObject({ name: "p", value: 1, used: true, span: { line: 2, col: 1 } });
    expect(result.symbols?.flows.get("f")).toMatchObject({ name: "f", kind: "faucet", resource: "gold", baseInterval: 2 });
    expect(result.symbols?.resources.get("gold")).not.toHaveProperty("max");
  });

  test("forward references resolve without reordering statements", () => {
    const source = "faucet f: +income gold every 1 day\nrule add when gold < 500:\n  gold += income\nassert gold.avg >= 0\nparam income = 1\nresource gold = 0\nsimulate 2 days";
    const result = check(source);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.ast?.body[0]?.type).toBe("FlowDecl");
  });

  test("check skips semantic validation after any parse error", () => {
    const result = check("param unused = 1\nresource gold = @");
    expect(result.ok).toBe(false);
    expect(result.ast).toBeNull();
    expect(result.symbols).toBeNull();
    expect(result.diagnostics.some(d => d.code === "E101")).toBe(true);
    expect(result.diagnostics.every(d => /^E[12]/.test(d.code))).toBe(true);
  });

  test("validate does not mutate AST or share maps across invocations", () => {
    const ast = astOf(base + "param a = 1\nrule r:\n  gold += a");
    const before = structuredClone(ast);
    const first = validate(ast);
    const second = validate(ast);
    expect(ast).toEqual(before);
    expect(first.symbols.params).not.toBe(second.symbols.params);
    expect(first).toEqual(second);
  });

  test("invalid normalized flows omitted but names reserved for target checks", () => {
    const result = check(base + "faucet f: +1 gold every 1 month\nrule r:\n  f += 1\nsimulate 1 day");
    expect(errorCodes(result)).toEqual(["E309", "E303"]);
    expect(result.symbols?.flows.has("f")).toBe(false);
  });

  test("first declaration retained; repeated calls produce deterministic diagnostics", () => {
    const source = "resource g = 1\nresource g = 2\nrule r:\n  g += missing";
    const a = check(source);
    const b = check(source);
    expect(a).toEqual(b);
    expect(a.symbols?.resources.get("g")?.initial).toBe(1);
  });
});

describe("E301 — namespace", () => {
  test.each([
    "resource gold = 1\nresource gold = 2",
    "resource gold = 1\nparam gold = 2",
    base + "param p = 1\nparam p = 2",
    base + "faucet f: +1 gold every 1 tick\nsink f: -1 gold every 1 tick",
    base + "faucet f: +1 gold every 1 tick\nrule f:\n  gold += 1",
    base + "rule r:\n  gold += 1\nrule r:\n  gold -= 1",
    base + "rule gold:\n  gold += 1",
    base + "faucet gold: +1 gold every 1 tick",
  ])("rejects overlapping declaration names", source => {
    const result = check(source);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toEqual(["E301"]);
    expect(result.diagnostics.find(d => d.code === "E301")?.hint).toContain("First declared");
  });

  test.each(["rand", "chance", "floor", "ceil"])("reserves built-in %s for resources", name => {
    expect(errorCodes(check(`resource ${name} = 0`))).toEqual(["E301"]);
  });

  test.each(["rand", "chance", "floor", "ceil"])("reserves built-in %s for parameters", name => {
    expect(errorCodes(check(`param ${name} = 0`))).toEqual(["E301"]);
  });

  test.each(["min", "max"])("reserves contextual keyword %s in direct AST", name => {
    const ast = astOf("resource a = 1\nparam b = 2");
    const resource = ast.body[0];
    const param = ast.body[1];
    if (resource?.type !== "ResourceDecl" || param?.type !== "ParamDecl") throw new Error("Invalid fixture");
    resource.name = name;
    param.name = name === "min" ? "max" : "min";
    expect(errorCodes(validate(ast))).toEqual(["E301", "E301"]);
  });

  test("built-in names are allowed for flow and rule names only", () => {
    const result = check(base + "faucet rand: +rand(1, 2) gold every 1 tick\nrule chance when chance(0.5):\n  gold += 1");
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
  });

  test("names are case sensitive", () => {
    expect(check("resource Gold = 1\nresource gold = 2\nparam Chance = 3\nrule r:\n  Gold += Chance").ok).toBe(true);
  });
});

describe("E302 and E303 — references and target kind", () => {
  test.each([
    rule("gold += missing"),
    rule("gold += 1", " when missing > 1"),
    base + "faucet f: +unknown gold every 1 day",
    base + "sink s: -1 gold every 1 day when missing > 1",
    base + "faucet f: +1 missing every 1 day",
    base + "sink s: -1 missing every 1 day",
    rule("missing += 1"),
    "simulate 1 day\nassert absent.avg > 1",
    base + "rule r:\n  gold += r",
    base + "faucet f: +1 gold every 1 day\nrule r:\n  gold += f",
  ])("reports undefined references in every context", source => {
    const result = check(source);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toEqual(["E302"]);
  });

  test.each([
    base + "param p = 1\nfaucet f: +1 p every 1 day",
    base + "param p = 1\nsink s: -1 p every 1 day",
    base + "param p = 1\nrule r:\n  p += 1",
    base + "param p = 1\nrule r:\n  p = 1",
    base + "param p = 1\nsimulate 1 day\nassert p.avg > 1",
    base + "faucet f: +1 gold every 1 day\nrule r:\n  f *= 1",
    base + "rule r:\n  gold += 1\nfaucet f: +1 r every 1 day",
    base + "rule r:\n  gold += 1\nsink s: -1 r every 1 day",
    base + "rule r:\n  r /= 1",
    base + "faucet f: +1 gold every 1 day\nsimulate 1 day\nassert f.min >= 0",
    base + "rule r:\n  gold += 1\nsimulate 1 day\nassert r.avg >= 0",
  ])("rejects a known non-resource target", source => {
    const result = check(source);
    expect(errorCodes(result)).toEqual(["E303"]);
  });

  test("unknown propagates through nested operators, call and statement context", () => {
    const result = check(rule("gold += floor((missing + 1) * 2)", " when not (lost > 0)"));
    expect(errorCodes(result)).toEqual(["E302", "E302"]);
    expect(result.diagnostics.some(d => d.code === "E306")).toBe(false);
  });

  test("independent undefined identifiers are each reported once", () => {
    const result = check(rule("gold += a + b + c"));
    expect(errorCodes(result)).toEqual(["E302", "E302", "E302"]);
    expect(result.diagnostics.map(d => d.span.col)).toEqual([13, 17, 21]);
  });

  test("operand errors do not hide independent sibling errors", () => {
    const result = check(rule("gold += missing + chance(0.5)"));
    expect(errorCodes(result)).toEqual(["E302", "E306"]);
  });
});

describe("E304 — bounds", () => {
  test.each([
    "resource gold = 2 min 10 max 1",
    "resource gold = 1 min 2",
    "resource gold = 10 max 9",
    "resource gold = -5 min -4",
    "resource gold = -1 max -2",
  ])("rejects invalid bounds and initial values", source => {
    expect(errorCodes(check(source))).toEqual(["E304"]);
  });

  test.each([
    "resource gold = 5 min 5 max 5",
    "resource gold = -5 min -5 max -1",
    "resource gold = -3",
    "resource gold = 0 min 0",
    "resource gold = 0 max 0",
  ])("permits valid bounds, equal limits and negative unconstrained initial values", source => {
    expect(check(source).ok).toBe(true);
  });
});

describe("E305 and E306 — expression types", () => {
  test.each([
    "unknown(1)",
    "rand(1)", "rand(1, 2, 3)",
    "chance()", "chance(0.1, 0.2)",
    "min(1)", "max(1, 2, 3)",
    "floor()", "ceil(1, 2)",
    "Rand(1, 2)",
  ])("validates call name and arity: %s", expression => {
    expect(errorCodes(check(rule("gold += " + expression)))).toEqual(["E305"]);
  });

  test.each([
    "rand(chance(0.5), 2)", "rand(1, chance(0.5))",
    "chance(chance(0.5))", "min(chance(0.5), 3)", "max(3, chance(0.5))",
    "floor(chance(0.5))", "ceil(chance(0.5))",
    "-chance(0.5)", "not 1",
    "1 + chance(0.5)", "chance(0.5) - 1",
    "1 * chance(0.5)", "chance(0.5) / 1",
    "chance(0.5) == 1", "1 != chance(0.5)",
    "chance(0.5) < 1", "1 <= chance(0.5)",
    "1 > chance(0.5)", "chance(0.5) >= 1",
    "1 and chance(0.5)", "chance(0.5) or 1",
  ])("rejects invalid argument or operand type: %s", expression => {
    expect(errorCodes(check(rule("gold += " + expression)))).toEqual(["E306"]);
  });

  test.each([
    base + "faucet f: +chance(0.5) gold every 1 tick",
    base + "sink s: -(gold > 10) gold every 1 tick",
    base + "faucet f: +1 gold every 1 tick when gold + 1",
    base + "sink s: -1 gold every 1 tick when 1",
    rule("gold += 1", " when gold + 1"),
    rule("gold += chance(0.5)"),
    rule("gold = gold > 1"),
  ])("rejects a wrong statement expression type", source => {
    expect(errorCodes(check(source))).toEqual(["E306"]);
  });

  test("accepts numeric expressions, all built-ins, boolean comparisons and logical operators", () => {
    const source = base + "faucet f: +(rand(0, 10) + min(1, 2) * max(3, 4) / floor(2.9) - ceil(1.1)) gold every 1 tick when chance(0.5) and not (gold == 0)\n" +
      "sink s: -1 gold every 1 tick when gold != 0 and gold < 10 or gold <= 2\n" +
      "rule r when gold > 1 and gold >= 0:\n  gold -= -1\n  gold *= 1\n  gold /= 2";
    expect(check(source).diagnostics).toEqual([]);
  });

  test("known incorrect arg count suppresses parent mismatch, still checks child references", () => {
    const result = check(rule("gold += chance(unknown, 1)"));
    expect(errorCodes(result)).toEqual(["E305", "E302"]);
  });

  test("does not conflate built-in call with an identifier", () => {
    expect(errorCodes(check(rule("gold += rand")))).toEqual(["E302"]);
    expect(errorCodes(check(base + "param p = 1\nrule r:\n  gold += p()"))).toEqual(["E305"]);
  });
});

describe("E307 — assertion metrics", () => {
  test.each(["min", "max", "avg", "p50", "p95", "bankrupt_rate"])("accepts %s", metric => {
    expect(check(base + `simulate 1 tick\nassert gold.${metric} >= 0`).diagnostics).toEqual([]);
  });
  test.each(["p99", "mean", "median", "Avg", "bankruptRate"])("rejects %s", metric => {
    expect(errorCodes(check(base + `simulate 1 tick\nassert gold.${metric} >= 0`))).toEqual(["E307"]);
  });
});

describe("E308 — numeric domains", () => {
  test.each([
    base + "faucet f: +1 gold every 0 tick",
    base + "faucet f: +1 gold every 1.5 days",
    base + "sink s: -1 gold every 0 hour",
    base + "sink s: -1 gold every 2.5 hours",
    "simulate 0 tick", "simulate 0.5 day",
    "simulate 1 tick runs 0", "simulate 1 tick runs 2.5", "simulate 1 tick runs 100001",
    "simulate 1 tick seed 0.5", "simulate 1 tick seed 9007199254740992",
    rule("gold += 1", " when chance(1.5)"),
    rule("gold += 1", " when chance(-0.1)"),
    rule("gold += rand(10, 5)"),
    rule("gold += rand(-1, -5)"),
    rule("gold += 5 / 0"),
    rule("gold += 5 / -0"),
    rule("gold += 5 / (0)"),
    rule("gold /= 0"),
    rule("gold /= -0"),
    base + "simulate 1 tick\nassert gold.bankrupt_rate > 1.2",
    base + "simulate 1 tick\nassert gold.bankrupt_rate < -0.1",
  ])("rejects invalid domain %s", source => {
    const result = check(source);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toEqual(["E308"]);
  });

  test.each(["duration", "runs", "seed"] as const)("rejects negative %s in directly supplied AST", key => {
    const ast = astOf("simulate 1 tick runs 1 seed 0");
    const node = ast.body[0] as SimulateStmt;
    node[key] = -1;
    expect(errorCodes(validate(ast))).toEqual(["E308"]);
  });

  test("negative interval in directly supplied AST", () => {
    const ast = astOf(base + "faucet f: +1 gold every 1 tick");
    (ast.body[1] as FlowDecl).interval = -1;
    expect(errorCodes(validate(ast))).toEqual(["E308"]);
  });

  test("normalization overflow is reported", () => {
    const ast = astOf("simulate 1 week");
    (ast.body[0] as SimulateStmt).duration = Number.MAX_VALUE;
    expect(errorCodes(validate(ast))).toEqual(["E308"]);
  });

  test.each([
    "simulate 1 tick runs 1 seed 0",
    "simulate 1 tick runs 100000 seed 9007199254740991",
    rule("gold += 1", " when chance(0)"),
    rule("gold += 1", " when chance(1)"),
    rule("gold += rand(5, 5)"),
    rule("gold += rand(-5, -1)"),
    rule("gold += 1 / -2"),
    rule("gold /= 1"),
    base + "simulate 1 tick\nassert gold.bankrupt_rate <= 1",
    base + "simulate 1 tick\nassert gold.bankrupt_rate >= 0",
    base + "simulate 1 tick\nassert gold.avg > 1.2",
  ])("allows domain boundaries: %s", source => {
    expect(check(source).diagnostics).toEqual([]);
  });

  test("does not evaluate dynamic values or constant-fold expressions", () => {
    const source = base + "param p = 2\nrule r when chance(p) and chance(1 + 1):\n  gold += rand(p, 0)\n  gold += 1 / (2 - 2)\n  gold /= -(-0)";
    expect(check(source).diagnostics).toEqual([]);
  });
});

describe("E309 — time units and normalization", () => {
  test.each([
    ["tick", "tick", 1], ["ticks", "tick", 1],
    ["hour", "calendar", 1], ["hours", "calendar", 1],
    ["day", "calendar", 24], ["days", "calendar", 24],
    ["week", "calendar", 168], ["weeks", "calendar", 168],
  ] as const)("normalizes %s", (unit, family, multiplier) => {
    const result = check(base + `faucet f: +1 gold every 2 ${unit}\nsimulate 3 ${unit}`);
    expect(result.diagnostics).toEqual([]);
    expect(result.symbols?.unitFamily).toBe(family);
    expect(result.symbols?.flows.get("f")?.baseInterval).toBe(2 * multiplier);
    expect(result.symbols?.simulation?.baseDuration).toBe(3 * multiplier);
  });

  test("calendar conversion combines hours, days and weeks", () => {
    const result = check(base + "faucet f: +1 gold every 12 hours\nsink rent: -1 gold every 1 day\nsimulate 2 days");
    expect(result.diagnostics).toEqual([]);
    expect(result.symbols?.flows.get("f")?.baseInterval).toBe(12);
    expect(result.symbols?.flows.get("rent")?.baseInterval).toBe(24);
    expect(result.symbols?.simulation?.baseDuration).toBe(48);
    expect(check(base + "faucet f: +1 gold every 1 week\nsimulate 168 hours").diagnostics).toEqual([]);
  });

  test.each([
    base + "faucet f: +1 gold every 1 month",
    base + "sink s: -1 gold every 1 minute",
    "simulate 1 second", "simulate 1 Day",
  ])("rejects unsupported case-sensitive units", source => {
    expect(errorCodes(check(source))).toEqual(["E309"]);
  });

  test.each([
    base + "faucet f: +1 gold every 1 tick\nsimulate 1 day",
    base + "faucet f: +1 gold every 1 day\nsimulate 1 tick",
    base + "faucet f: +1 gold every 1 tick\nsink s: -1 gold every 1 hour",
    base + "simulate 1 day\nfaucet f: +1 gold every 1 tick",
  ])("rejects mixed unit families independently of declaration order", source => {
    const result = check(source);
    expect(errorCodes(result)).toEqual(["E309"]);
    expect(warningCodes(result)).toEqual([]);
  });

  test("preserves first recognized unit family when preceding unit was unsupported", () => {
    const result = check(base + "faucet f: +1 gold every 1 foo\nsimulate 1 day");
    expect(result.symbols?.unitFamily).toBe("calendar");
    expect(result.symbols?.simulation?.baseDuration).toBe(24);
  });
});

describe("E310 — simulation and assertions", () => {
  test("duplicate simulate is reported; first retained", () => {
    const result = check("simulate 2 days\nsimulate 1 day runs 5");
    expect(errorCodes(result)).toEqual(["E310"]);
    expect(result.symbols?.simulation).toMatchObject({ duration: 2, runs: 1 });
  });

  test("each extra simulation is rejected", () => {
    expect(errorCodes(check("simulate 1 tick\nsimulate 2 ticks\nsimulate 3 ticks"))).toEqual(["E310", "E310"]);
  });

  test("assertion without simulation", () => {
    const result = check(base + "assert gold.avg > 1\nassert gold.min >= 0");
    expect(errorCodes(result)).toEqual(["E310", "E310"]);
    expect(result.symbols?.simulation).toBeNull();
  });

  test("assertion may precede simulate", () => {
    expect(check(base + "assert gold.avg > 1\nsimulate 1 tick").diagnostics).toEqual([]);
  });

  test("invalid first simulation does not get replaced by later valid simulation", () => {
    const result = check("simulate 0 tick\nsimulate 1 tick");
    expect(errorCodes(result)).toEqual(["E308", "E310"]);
    expect(result.symbols?.simulation).toBeNull();
  });
});

describe("W301 and W302 — warnings", () => {
  test("unused param warning does not fail check", () => {
    const result = check("param unused = 1");
    expect(result.ok).toBe(true);
    expect(warningCodes(result)).toEqual(["W301"]);
    expect(result.symbols?.params.get("unused")?.used).toBe(false);
    expect(result.diagnostics[0]?.severity).toBe("warning");
  });

  test("references in flow conditions, amounts, rule conditions and actions all count", () => {
    const source = base + "param a = 1\nparam b = 2\nparam c = 3\nparam d = 4\nfaucet f: +a gold every 1 tick when gold > b\nrule r when gold > c:\n  gold += d";
    const result = check(source);
    expect(result.diagnostics).toEqual([]);
    expect([...result.symbols?.params.values() ?? []].every(param => param.used)).toBe(true);
  });

  test("use in invalid call still counts as a reference", () => {
    const result = check(base + "param p = 1\nrule r:\n  gold += bad(p)");
    expect(warningCodes(result)).toEqual([]);
    expect(errorCodes(result)).toEqual(["E305"]);
  });

  test("a parameter name referenced only as a call or target is unused", () => {
    const result = check(base + "param p = 1\nrule r:\n  p += 1\n  gold += p()");
    expect(warningCodes(result)).toEqual(["W301"]);
    expect(errorCodes(result)).toEqual(["E303", "E305"]);
  });

  test("warns in tick family and succeeds", () => {
    const result = check(base + "faucet f: +1 gold every 5 ticks\nsimulate 4 tick");
    expect(result.ok).toBe(true);
    expect(warningCodes(result)).toEqual(["W302"]);
  });

  test("calendar unreachable warning uses normalized values and covers sinks", () => {
    const result = check(base + "param p = 2\nsink rent: -1 gold every 2 days\nsimulate 12 hours");
    expect(result.ok).toBe(true);
    expect(warningCodes(result)).toEqual(["W301", "W302"]);
    expect(result.diagnostics.find(d => d.code === "W302")?.hint).toContain("48 exceeds duration 12");
  });

  test("exact duration is reachable, no simulation means no unreachable warning", () => {
    expect(check(base + "sink s: -1 gold every 1 day\nsimulate 24 hours").diagnostics).toEqual([]);
    expect(check(base + "sink s: -1 gold every 1 day").diagnostics).toEqual([]);
  });

  test("warnings coexist with errors without granting success", () => {
    const result = check(base + "param p = 0\nrule r:\n  gold += unknown");
    expect(result.ok).toBe(false);
    expect(warningCodes(result)).toEqual(["W301"]);
    expect(errorCodes(result)).toEqual(["E302"]);
  });
});

describe("diagnostic spans and robustness", () => {
  test("identifier span and pretty formatter are exact", () => {
    const source = rule("gold += missing + 2");
    const result = check(source);
    expect(result.diagnostics).toEqual([{
      code: "E302", severity: "error", message: 'Undefined identifier "missing".',
      span: { line: 3, col: 13, endLine: 3, endCol: 20 },
      hint: "Expressions can reference resources and parameters.",
    }]);
    expect(formatDiagnostics(source, result.diagnostics)).toBe([
      'error[E302] 3:13: Undefined identifier "missing".',
      "  |", "3 |     gold += missing + 2", "  |             ^^^^^^^",
      "hint: Expressions can reference resources and parameters.",
    ].join("\n"));
  });

  test("type mismatch uses expression span", () => {
    const result = check(rule("gold += chance(0.5)"));
    expect(result.diagnostics[0]?.span).toEqual({ line: 3, col: 13, endLine: 3, endCol: 24 });
  });

  test("invalid scalar resource target and bounds use AST owning spans", () => {
    const source = "resource x = 0 min 1\nparam p = 1\nrule r:\n  p -= 1";
    const ast = astOf(source);
    const result = validate(ast);
    expect(result.diagnostics.find(d => d.code === "E304")?.span).toEqual(ast.body[0]?.span);
    const node = ast.body[2];
    if (node?.type !== "RuleDecl") throw new Error("Invalid fixture");
    expect(result.diagnostics.find(d => d.code === "E303")?.span).toEqual(node.actions[0]?.span);
  });

  test("domain diagnostics identify literal divisor and probability precisely", () => {
    const result = check(base + "rule r when chance(2):\n  gold /= -0");
    expect(result.diagnostics.map(d => d.span)).toEqual([
      { line: 2, col: 20, endLine: 2, endCol: 21 },
      { line: 3, col: 11, endLine: 3, endCol: 13 },
    ]);
  });

  test("long unary chain and long flat binary expression do not overflow validator stack", () => {
    const source = rule("gold += " + "-".repeat(12000) + "1") + "\nrule r2:\n  gold += " + Array(12000).fill("1").join(" + ");
    const result = check(source);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
  });

  test("cyclic manually constructed expression produces diagnostic without hanging", () => {
    const location = span(1, 1);
    const operand: ExprNode = { type: "NumberLiteral", value: 1, span: location };
    const cycle: ExprNode = { type: "UnaryExpr", operator: "-", operand, span: location };
    cycle.operand = cycle;
    const resource: ResourceDecl = { type: "ResourceDecl", name: "gold", initial: 0, span: location };
    const ast: ProgramNode = {
      type: "Program", span: location,
      body: [resource, { type: "RuleDecl", name: "r", span: location, actions: [{ type: "Action", target: "gold", operator: "+=", value: cycle, span: location }] }],
    };
    expect(errorCodes(validate(ast))).toEqual(["E306"]);
  });

  test("reused expression nodes within a DAG are typed consistently", () => {
    const ast = astOf(base + "param p = 1\nrule r:\n  gold += p + p");
    const node = ast.body[2];
    if (node?.type !== "RuleDecl" || node.actions[0]?.value.type !== "BinaryExpr") throw new Error("Invalid fixture");
    node.actions[0].value.right = node.actions[0].value.left;
    expect(validate(ast).diagnostics).toEqual([]);
  });
});
