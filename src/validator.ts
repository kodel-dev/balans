import type { ExprNode, ProgramNode, ResourceDecl, StatementNode } from "./ast.js";
import type { Diagnostic } from "./diagnostics.js";
import { parse } from "./parser.js";
import type { SourceSpan } from "./span.js";

export type ExpressionType = "number" | "boolean" | "unknown";
export type UnitFamily = "tick" | "calendar";

export interface ResourceSymbol {
  name: string;
  initial: number;
  min?: number;
  max?: number;
  span: SourceSpan;
}

export interface ParamSymbol {
  name: string;
  value: number;
  span: SourceSpan;
  used: boolean;
}

export interface FlowSymbol {
  name: string;
  kind: "faucet" | "sink";
  resource: string;
  interval: number;
  unit: string;
  baseInterval: number;
  unitFamily: UnitFamily;
  span: SourceSpan;
}

export interface RuleSymbol {
  name: string;
  span: SourceSpan;
}

export interface SimulationSymbol {
  duration: number;
  unit: string;
  baseDuration: number;
  unitFamily: UnitFamily;
  runs: number;
  seed: number;
  span: SourceSpan;
}

export interface SymbolTable {
  resources: Map<string, ResourceSymbol>;
  params: Map<string, ParamSymbol>;
  flows: Map<string, FlowSymbol>;
  rules: Map<string, RuleSymbol>;
  simulation: SimulationSymbol | null;
  unitFamily: UnitFamily | null;
}

export interface ValidationResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  symbols: SymbolTable;
}

export interface CheckResult {
  ok: boolean;
  ast: ProgramNode | null;
  symbols: SymbolTable | null;
  diagnostics: Diagnostic[];
}

type KnownType = Exclude<ExpressionType, "unknown">;
type SymbolKind = "resource" | "param" | "flow" | "rule";
type NamedDeclaration = Extract<StatementNode, { name: string }>;
interface Declaration {
  kind: SymbolKind;
  span: SourceSpan;
}

interface Builtin {
  arity: number;
  result: KnownType;
}
const builtins = new Map<string, Builtin>([
  ["rand", { arity: 2, result: "number" }],
  ["chance", { arity: 1, result: "boolean" }],
  ["min", { arity: 2, result: "number" }],
  ["max", { arity: 2, result: "number" }],
  ["floor", { arity: 1, result: "number" }],
  ["ceil", { arity: 1, result: "number" }],
]);

interface UnitDefinition {
  family: UnitFamily;
  multiplier: number;
}
const units = new Map<string, UnitDefinition>([
  ["tick", { family: "tick", multiplier: 1 }],
  ["ticks", { family: "tick", multiplier: 1 }],
  ["hour", { family: "calendar", multiplier: 1 }],
  ["hours", { family: "calendar", multiplier: 1 }],
  ["day", { family: "calendar", multiplier: 24 }],
  ["days", { family: "calendar", multiplier: 24 }],
  ["week", { family: "calendar", multiplier: 168 }],
  ["weeks", { family: "calendar", multiplier: 168 }],
]);

const metrics = new Set(["min", "max", "avg", "p50", "p95", "bankrupt_rate"]);
const comparisonOperators = new Set(["==", "!=", "<", "<=", ">", ">="]);

function createSymbols(): SymbolTable {
  return {
    resources: new Map(), params: new Map(), flows: new Map(), rules: new Map(),
    simulation: null, unitFamily: null,
  };
}

function literalValue(node: ExprNode | undefined): number | undefined {
  if (node?.type === "NumberLiteral") return node.value;
  if (node?.type === "UnaryExpr" && node.operator === "-" && node.operand.type === "NumberLiteral") {
    return -node.operand.value;
  }
  return undefined;
}

function positiveInteger(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

function kindOf(node: NamedDeclaration): SymbolKind {
  switch (node.type) {
    case "ResourceDecl": return "resource";
    case "ParamDecl": return "param";
    case "FlowDecl": return "flow";
    case "RuleDecl": return "rule";
  }
}

function childrenOf(node: ExprNode): readonly ExprNode[] {
  switch (node.type) {
    case "UnaryExpr": return [node.operand];
    case "BinaryExpr": return [node.left, node.right];
    case "CallExpr": return node.args;
    case "Identifier":
    case "NumberLiteral": return [];
  }
}

class Validator {
  readonly diagnostics: Diagnostic[] = [];
  readonly symbols = createSymbols();
  private readonly declarations = new Map<string, Declaration>();
  private readonly firstDeclarations = new Set<number>();

  private report(code: string, message: string, span: SourceSpan, hint?: string): void {
    this.diagnostics.push({
      code, severity: code.startsWith("W") ? "warning" : "error", message, span,
      ...(hint === undefined ? {} : { hint }),
    });
  }

  private collect(node: NamedDeclaration, index: number): void {
    const kind = kindOf(node);
    const earlier = this.declarations.get(node.name);
    if (earlier) {
      this.report("E301", `Duplicate declaration "${node.name}".`, node.span,
        `First declared as a ${earlier.kind} at ${earlier.span.line}:${earlier.span.col}.`);
      return;
    }

    if ((kind === "resource" || kind === "param") && builtins.has(node.name)) {
      this.report("E301", `"${node.name}" is a reserved built-in function name.`, node.span, "Choose a different resource or parameter name.");
    }
    this.declarations.set(node.name, { kind, span: node.span });
    this.firstDeclarations.add(index);

    switch (node.type) {
      case "ResourceDecl":
        this.symbols.resources.set(node.name, {
          name: node.name, initial: node.initial,
          ...(node.min === undefined ? {} : { min: node.min }),
          ...(node.max === undefined ? {} : { max: node.max }),
          span: node.span,
        });
        break;
      case "ParamDecl":
        this.symbols.params.set(node.name, { name: node.name, value: node.value, span: node.span, used: false });
        break;
      case "RuleDecl":
        this.symbols.rules.set(node.name, { name: node.name, span: node.span });
        break;
      case "FlowDecl":
        break;
    }
  }

  private resourceTarget(name: string, span: SourceSpan, context: string): void {
    const symbol = this.declarations.get(name);
    if (!symbol) {
      this.report("E302", `Undefined resource "${name}" in ${context}.`, span, "Declare the resource before simulating.");
    } else if (symbol.kind !== "resource") {
      this.report("E303", `${context} must target a resource; "${name}" is a ${symbol.kind}.`, span, "Choose a resource instead.");
    }
  }

  private bounds(node: ResourceDecl): void {
    if (node.min !== undefined && node.max !== undefined && node.min > node.max) {
      this.report("E304", `Resource "${node.name}" has min ${node.min} greater than max ${node.max}.`, node.span);
      return;
    }
    if (node.min !== undefined && node.initial < node.min) {
      this.report("E304", `Initial value of "${node.name}" (${node.initial}) is below min ${node.min}.`, node.span);
    }
    if (node.max !== undefined && node.initial > node.max) {
      this.report("E304", `Initial value of "${node.name}" (${node.initial}) exceeds max ${node.max}.`, node.span);
    }
  }

  private expectType(actual: ExpressionType, expected: KnownType, span: SourceSpan, context: string): boolean {
    if (actual === "unknown") return false;
    if (actual === expected) return true;
    this.report("E306", `${context} requires a ${expected}, found a ${actual}.`, span);
    return false;
  }

  private identifier(name: string, span: SourceSpan): ExpressionType {
    if (this.symbols.resources.has(name)) return "number";
    const param = this.symbols.params.get(name);
    if (param) {
      param.used = true;
      return "number";
    }
    this.report("E302", `Undefined identifier "${name}".`, span, "Expressions can reference resources and parameters.");
    return "unknown";
  }

  private call(node: Extract<ExprNode, { type: "CallExpr" }>, getType: (expr: ExprNode) => ExpressionType): ExpressionType {
    const builtin = builtins.get(node.callee);
    if (!builtin) {
      this.report("E305", `Unknown built-in function "${node.callee}".`, node.span);
      return "unknown";
    }
    if (node.args.length !== builtin.arity) {
      this.report("E305", `Function "${node.callee}" expects ${builtin.arity} argument(s), received ${node.args.length}.`, node.span);
      return "unknown";
    }

    let valid = true;
    for (const [index, arg] of node.args.entries()) {
      if (!this.expectType(getType(arg), "number", arg.span, `Argument ${index + 1} of "${node.callee}"`)) valid = false;
    }
    const a = node.args[0];
    const b = node.args[1];
    const min = literalValue(a);
    const max = literalValue(b);
    if (node.callee === "chance" && a !== undefined && min !== undefined && (min < 0 || min > 1)) {
      this.report("E308", `chance probability must be between 0 and 1, received ${min}.`, a.span);
      valid = false;
    }
    if (node.callee === "rand" && min !== undefined && max !== undefined && min > max) {
      this.report("E308", `rand minimum (${min}) must not exceed maximum (${max}).`, node.span);
      valid = false;
    }
    return valid ? builtin.result : "unknown";
  }

  private infer(node: ExprNode, getType: (expr: ExprNode) => ExpressionType): ExpressionType {
    switch (node.type) {
      case "NumberLiteral": return "number";
      case "Identifier": return this.identifier(node.name, node.span);
      case "UnaryExpr": {
        const expected = node.operator === "not" ? "boolean" : "number";
        return this.expectType(getType(node.operand), expected, node.operand.span, `Unary "${node.operator}"`) ? expected : "unknown";
      }
      case "BinaryExpr": {
        const logical = node.operator === "and" || node.operator === "or";
        const expected = logical ? "boolean" : "number";
        const result = logical || comparisonOperators.has(node.operator) ? "boolean" : "number";
        const left = this.expectType(getType(node.left), expected, node.left.span, `Left operand of "${node.operator}"`);
        const right = this.expectType(getType(node.right), expected, node.right.span, `Right operand of "${node.operator}"`);
        const divisionByZero = node.operator === "/" && literalValue(node.right) === 0;
        if (divisionByZero) this.report("E308", "Division by a literal zero is not allowed.", node.right.span);
        return left && right && !divisionByZero ? result : "unknown";
      }
      case "CallExpr": return this.call(node, getType);
    }
  }

  private expression(root: ExprNode): ExpressionType {
    // The parser accepts long left-associated and unary chains. Traverse them without recursion.
    const types = new Map<ExprNode, ExpressionType>();
    const active = new Set<ExprNode>();
    const stack: Array<{ node: ExprNode; expanded: boolean }> = [{ node: root, expanded: false }];
    const getType = (node: ExprNode): ExpressionType => types.get(node) ?? "unknown";
    while (stack.length > 0) {
      const frame = stack.pop();
      if (!frame) break;
      const { node, expanded } = frame;
      if (types.has(node)) continue;
      if (expanded) {
        active.delete(node);
        types.set(node, this.infer(node, getType));
      } else if (active.has(node)) {
        this.report("E306", "Cyclic expression cannot be statically typed.", node.span);
        types.set(node, "unknown");
      } else {
        active.add(node);
        stack.push({ node, expanded: true });
        const children = childrenOf(node);
        for (let i = children.length - 1; i >= 0; i--) {
          const child = children[i];
          if (child) stack.push({ node: child, expanded: false });
        }
      }
    }
    return getType(root);
  }

  private context(expr: ExprNode, type: KnownType, context: string): void {
    this.expectType(this.expression(expr), type, expr.span, context);
  }

  private normalizedTime(value: number, unit: string, span: SourceSpan, label: string): { base: number; family: UnitFamily } | null {
    const valid = positiveInteger(value);
    if (!valid) {
      this.report("E308", `${label} must be a positive integer, received ${value}.`, span);
    }
    const definition = units.get(unit);
    if (!definition) {
      this.report("E309", `Unsupported time unit "${unit}".`, span, "Use tick(s), hour(s), day(s), or week(s).");
      return null;
    }

    if (this.symbols.unitFamily === null) {
      this.symbols.unitFamily = definition.family;
    } else if (this.symbols.unitFamily !== definition.family) {
      this.report("E309", `Cannot mix ${definition.family} and ${this.symbols.unitFamily} time units.`, span,
        "Use one unit family throughout the program.");
    }

    if (!valid) return null;
    const base = value * definition.multiplier;
    if (!positiveInteger(base)) {
      this.report("E308", `${label} exceeds the finite normalized time range.`, span);
      return null;
    }
    return { base, family: definition.family };
  }

  validate(ast: ProgramNode): ValidationResult {
    // Register declarations first, allowing references to names declared later in the file.
    for (const [index, node] of ast.body.entries()) {
      if ("name" in node) this.collect(node, index);
    }

    let simulations = 0;
    const assertions: SourceSpan[] = [];

    for (const [index, node] of ast.body.entries()) {
      switch (node.type) {
        case "ResourceDecl":
          this.bounds(node);
          break;
        case "ParamDecl":
          break;
        case "FlowDecl": {
          this.resourceTarget(node.resource, node.span, `${node.kind} "${node.name}"`);
          const time = this.normalizedTime(node.interval, node.unit, node.span, "Flow interval");
          if (time && this.firstDeclarations.has(index)) {
            this.symbols.flows.set(node.name, {
              name: node.name, kind: node.kind, resource: node.resource, interval: node.interval, unit: node.unit,
              baseInterval: time.base, unitFamily: time.family, span: node.span,
            });
          }
          this.context(node.amount, "number", `${node.kind} amount`);
          if (node.condition) this.context(node.condition, "boolean", `${node.kind} condition`);
          break;
        }
        case "RuleDecl":
          if (node.condition) this.context(node.condition, "boolean", "Rule condition");
          for (const action of node.actions) {
            this.resourceTarget(action.target, action.span, "Rule action");
            this.context(action.value, "number", "Rule action value");
            if (action.operator === "/=" && literalValue(action.value) === 0) {
              this.report("E308", "Division assignment by a literal zero is not allowed.", action.value.span);
            }
          }
          break;
        case "SimulateStmt": {
          simulations++;
          if (simulations > 1) this.report("E310", "Only one simulate statement is allowed per program.", node.span);
          const time = this.normalizedTime(node.duration, node.unit, node.span, "Simulation duration");
          const runs = node.runs ?? 1;
          const seed = node.seed ?? 1;
          const validRuns = positiveInteger(runs) && runs <= 100_000;
          const validSeed = Number.isSafeInteger(seed) && seed >= 0;
          if (!validRuns) this.report("E308", `Simulation runs must be an integer in 1..100000, received ${runs}.`, node.span);
          if (!validSeed) this.report("E308", `Simulation seed must be a non-negative safe integer, received ${seed}.`, node.span);
          if (simulations === 1 && time && validRuns && validSeed) {
            this.symbols.simulation = {
              duration: node.duration, unit: node.unit, baseDuration: time.base, unitFamily: time.family,
              runs, seed, span: node.span,
            };
          }
          break;
        }
        case "AssertStmt":
          assertions.push(node.span);
          this.resourceTarget(node.resource, node.span, "Assertion");
          if (!metrics.has(node.metric)) this.report("E307", `Unknown assertion metric "${node.metric}".`, node.span,
            "Use min, max, avg, p50, p95, or bankrupt_rate.");
          if (node.metric === "bankrupt_rate" && (node.value < 0 || node.value > 1)) {
            this.report("E308", `bankrupt_rate assertion threshold must be between 0 and 1, received ${node.value}.`, node.span);
          }
          break;
      }
    }

    if (simulations === 0) {
      for (const span of assertions) this.report("E310", "An assertion requires a simulate statement.", span);
    }

    for (const param of this.symbols.params.values()) {
      if (!param.used) this.report("W301", `Parameter "${param.name}" is never referenced in an expression.`, param.span);
    }
    const simulation = this.symbols.simulation;
    if (simulation) {
      for (const flow of this.symbols.flows.values()) {
        if (flow.unitFamily === simulation.unitFamily && flow.baseInterval > simulation.baseDuration) {
          this.report("W302", `Flow "${flow.name}" cannot fire within the simulation duration.`, flow.span,
            `Normalized interval ${flow.baseInterval} exceeds duration ${simulation.baseDuration}.`);
        }
      }
    }

    this.diagnostics.sort((a, b) => a.span.line - b.span.line || a.span.col - b.span.col || a.code.localeCompare(b.code));
    return { ok: !this.diagnostics.some(d => d.severity === "error"), diagnostics: this.diagnostics, symbols: this.symbols };
  }
}

export function validate(ast: ProgramNode): ValidationResult {
  return new Validator().validate(ast);
}

export function check(source: string): CheckResult {
  const parsed = parse(source);
  if (!parsed.ast || parsed.diagnostics.some(d => d.severity === "error")) {
    return { ok: false, ast: parsed.ast, symbols: null, diagnostics: parsed.diagnostics };
  }
  const checked = validate(parsed.ast);
  return { ok: checked.ok, ast: parsed.ast, symbols: checked.symbols, diagnostics: [...parsed.diagnostics, ...checked.diagnostics] };
}
