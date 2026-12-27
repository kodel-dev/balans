import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "../src/index.js";
import type { ExprNode, ProgramNode, StatementNode } from "../src/index.js";

function program(source: string): ProgramNode {
  const result = parse(source);
  expect(result.diagnostics).toEqual([]);
  if (!result.ast) throw new Error("Expected a successful parse");
  return result.ast;
}

function statement(source: string): StatementNode {
  const first = program(source).body[0];
  if (!first) throw new Error("Expected one statement");
  return first;
}

function expression(source: string): ExprNode {
  const node = statement("rule r:\n  x = " + source);
  if (node.type !== "RuleDecl" || !node.actions[0]) throw new Error("Expected a rule action");
  return node.actions[0].value;
}

const withoutSpans = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutSpans);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([k]) => k !== "span").map(([k, v]) => [k, withoutSpans(v)]));
  }
  return value;
};

const num = (value: number) => ({ type: "NumberLiteral", value });
const id = (name: string) => ({ type: "Identifier", name });
const bin = (operator: string, left: unknown, right: unknown) => ({ type: "BinaryExpr", operator, left, right });
const call = (callee: string, ...args: unknown[]) => ({ type: "CallExpr", callee, args });
const unary = (operator: string, operand: unknown) => ({ type: "UnaryExpr", operator, operand });

describe("declarations", () => {
  test.each([
    ["resource gold = 100", { type: "ResourceDecl", name: "gold", initial: 100 }],
    ["resource gold = -2 min -10", { type: "ResourceDecl", name: "gold", initial: -2, min: -10 }],
    ["resource gold = 2 max 10", { type: "ResourceDecl", name: "gold", initial: 2, max: 10 }],
    ["resource gold = 2 min 0 max 10", { type: "ResourceDecl", name: "gold", initial: 2, min: 0, max: 10 }],
    ["param income = -3.5", { type: "ParamDecl", name: "income", value: -3.5 }],
    ["simulate 60 days", { type: "SimulateStmt", duration: 60, unit: "days" }],
    ["simulate 60 days runs 500", { type: "SimulateStmt", duration: 60, unit: "days", runs: 500 }],
    ["simulate 60 days seed 42", { type: "SimulateStmt", duration: 60, unit: "days", seed: 42 }],
    ["simulate 60 days runs 500 seed 42", { type: "SimulateStmt", duration: 60, unit: "days", runs: 500, seed: 42 }],
    ["assert gold.bankrupt_rate <= 0.05", { type: "AssertStmt", resource: "gold", metric: "bankrupt_rate", operator: "<=", value: .05 }],
    ["assert gold.min >= -1", { type: "AssertStmt", resource: "gold", metric: "min", operator: ">=", value: -1 }],
    ["assert gold.max < 10000", { type: "AssertStmt", resource: "gold", metric: "max", operator: "<", value: 10000 }],
  ] as const)("parses %s", (source, expected) => {
    expect(withoutSpans(statement(source))).toEqual(expected);
  });

  test("faucet amount expression and optional condition", () => {
    expect(withoutSpans(statement("faucet wages: +(base * 2 + rand(0, 20)) gold every 1 day when level >= 2"))).toEqual({
      type: "FlowDecl", kind: "faucet", name: "wages",
      amount: bin("+", bin("*", id("base"), num(2)), call("rand", num(0), num(20))),
      resource: "gold", interval: 1, unit: "day", condition: bin(">=", id("level"), num(2)),
    });
  });

  test("sink sign remains separate from amount expression", () => {
    expect(withoutSpans(statement("sink rent: -(upkeep + 10) gold every 2 days"))).toEqual({
      type: "FlowDecl", kind: "sink", name: "rent", amount: bin("+", id("upkeep"), num(10)),
      resource: "gold", interval: 2, unit: "days",
    });
  });

  test("rule without a condition, every assignment operator", () => {
    const node = statement("rule update:\n  x = 1\n  x += 2\n  x -= 3\n  x *= 4\n  x /= 5");
    expect(node).toMatchObject({ type: "RuleDecl", name: "update", actions: ["=", "+=", "-=", "*=", "/="].map(operator => ({ type: "Action", target: "x", operator })) });
    expect(node).not.toHaveProperty("condition");
  });

  test("rule with when and comment/blank lines", () => {
    const node = statement("rule upgrade when gold >= 100:\n  # pay first\n\n  gold -= 100\n  level += 1\n");
    expect(node).toMatchObject({ type: "RuleDecl", condition: bin(">=", id("gold"), num(100)), actions: [{ target: "gold" }, { target: "level" }] });
  });

  test("full RPG shop example", () => {
    const source = readFileSync(new URL("../examples/rpg_shop.econ", import.meta.url), "utf8");
    const node = program(source);
    expect(node.body.map(s => s.type)).toEqual(["ResourceDecl", "ResourceDecl", "ParamDecl", "ParamDecl",
      "FlowDecl", "FlowDecl", "RuleDecl", "RuleDecl", "SimulateStmt", "AssertStmt", "AssertStmt", "AssertStmt"]);
    expect(node.body[8]).toMatchObject({ duration: 60, runs: 500, seed: 42 });
  });

  test("accepts blank program and CRLF", () => {
    expect(program("# comment\n\n").body).toEqual([]);
    expect(program("param a = 2\r\nresource gold = 0\r\n")).toEqual(program("param a = 2\nresource gold = 0\n"));
  });

  test("syntax only: unknown symbols, metrics and functions, duplicates and bad bounds are phase 2", () => {
    const result = program("resource g = 1 min 10 max 0\nresource g = 2\nrule r when unknown(never_defined):\n  other += 1\nassert g.some_metric > 10");
    expect(result.body).toHaveLength(4);
  });
});

describe("expression precedence and associativity", () => {
  test.each([
    ["1 + 2 * 3", bin("+", num(1), bin("*", num(2), num(3)))],
    ["10 - 3 - 2", bin("-", bin("-", num(10), num(3)), num(2))],
    ["12 / 3 * 2", bin("*", bin("/", num(12), num(3)), num(2))],
    ["a or b and c", bin("or", id("a"), bin("and", id("b"), id("c")))],
    ["not a and b", bin("and", unary("not", id("a")), id("b"))],
    ["-1 * -2", bin("*", unary("-", num(1)), unary("-", num(2)))],
    ["1 < 2 + 3 and 4 >= 3", bin("and", bin("<", num(1), bin("+", num(2), num(3))), bin(">=", num(4), num(3)))],
    ["(1 + 2) * 3", bin("*", bin("+", num(1), num(2)), num(3))],
    ["rand(0, max(10, 20))", call("rand", num(0), call("max", num(10), num(20)))],
    ["min(floor(1.5), ceil(1.2))", call("min", call("floor", num(1.5)), call("ceil", num(1.2)))],
    ["f()", call("f")],
    ["not - -a", unary("not", unary("-", unary("-", id("a"))))],
    ["a > b or c < d and e != f", bin("or", bin(">", id("a"), id("b")), bin("and", bin("<", id("c"), id("d")), bin("!=", id("e"), id("f"))))],
  ])("parses %s", (source, expected) => {
    expect(withoutSpans(expression(source))).toEqual(expected);
  });

  test("multiline nested calls", () => {
    const node = expression("rand(\n    0,\nmax(10, 20)\n  )");
    expect(withoutSpans(node)).toEqual(call("rand", num(0), call("max", num(10), num(20))));
    expect(node.span).toEqual({ line: 2, col: 7, endLine: 5, endCol: 4 });
  });

  test("grouping spans include the parentheses, children retain their own spans", () => {
    const node = expression("(1 + 2) * 3");
    expect(node.span).toEqual({ line: 2, col: 7, endLine: 2, endCol: 18 });
    expect(node).toMatchObject({ left: { span: { line: 2, col: 7, endCol: 14 }, left: { span: { col: 8, endCol: 9 } } } });
  });
});

describe("syntax diagnostics and recovery", () => {
  test.each([
    ["param a 1", "E201", 1, 9],
    ["rule r:\nx += 1", "E202", 2, 1],
    ["rule r:", "E203", 1, 7],
    ["rule r:\n  # nothing\n", "E203", 1, 7],
    ["rule r:\n  x += ", "E201", 2, 8],
    ["assert gold.avg = 1", "E201", 1, 17],
    ["faucet f: -1 gold every 1 day", "E201", 1, 11],
    ["sink s: +1 gold every 1 day", "E201", 1, 9],
    ["rule r:\n  x = 1 < 2 < 3", "E201", 2, 13],
    ["resource a = 1 max 10 min 0", "E201", 1, 23],
    ["rule r:\n  x = rand(0,)", "E201", 2, 14],
    ["rule r:\n  x = min", "E201", 2, 7],
    ["simulate 1 day seed 2 runs 3", "E201", 1, 23],
    ["  param a = 1", "E201", 1, 1],
  ] as const)("diagnoses %s", (source, code, line, col) => {
    const result = parse(source);
    expect(result.ast).toBeNull();
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code, span: expect.objectContaining({ line, col }) }));
  });

  test("recovers at following top-level declarations after broken rule and param", () => {
    const result = parse("param a 1\nrule r:\n  x + 2\n  x += 3\nparam ok = 10\nassert gold.avg = 3");
    expect(result.ast).toBeNull();
    expect(result.diagnostics.map(d => [d.code, d.span.line])).toEqual([["E201", 1], ["E201", 3], ["E201", 6]]);
  });

  test("syntax and lexer errors are returned together in source order", () => {
    const result = parse("param a = @\nparam b 2\nparam c = 1.2.3");
    expect(result.ast).toBeNull();
    expect(result.diagnostics.map(d => d.code)).toEqual(expect.arrayContaining(["E101", "E104", "E201"]));
    expect(result.diagnostics.map(d => d.span.line)).toEqual([...result.diagnostics.map(d => d.span.line)].sort((a,b) => a-b));
  });

  test("long nesting fails with diagnostics instead of a stack overflow", () => {
    const source = "rule r:\n  x = " + "(".repeat(10000) + "1" + ")".repeat(10000);
    const result = parse(source);
    expect(result.ast).toBeNull();
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "E201", message: expect.stringContaining("nesting") }));
  });

  test("missing closing parenthesis never crashes", () => {
    expect(parse("rule r:\n  x = f(1, 2").diagnostics.some(d => d.code === "E201")).toBe(true);
  });

  test("deterministic malformed-input fuzz safety", () => {
    const alphabet = "abc012+=-*/!<>()#.,:\n\t @";
    let state = 913;
    for (let iteration = 0; iteration < 750; iteration++) {
      let input = "";
      for (let i = 0; i < iteration % 96; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        input += alphabet[state % alphabet.length] ?? "";
      }
      const result = parse(input);
      expect(Array.isArray(result.diagnostics)).toBe(true);
      for (const d of result.diagnostics) {
        expect(d.span.line).toBeGreaterThanOrEqual(1);
        expect(d.span.col).toBeGreaterThanOrEqual(1);
      }
    }
  });

  test("all AST nodes contain source locations, optional properties are absent", () => {
    const node = program("resource x = 1\nrule r:\n  x += rand(1, 2)");
    expect(node.span).toEqual({ line: 1, col: 1, endLine: 3, endCol: 18 });
    expect(node.body[0]).not.toHaveProperty("min");
    expect(node.body[0]).not.toHaveProperty("max");
    const walk = (object: unknown): void => {
      if (Array.isArray(object)) { for (const child of object) walk(child); return; }
      if (object === null || typeof object !== "object") return;
      if ("type" in object) expect(object).toHaveProperty("span");
      for (const value of Object.values(object)) walk(value);
    };
    walk(node);
  });
});
