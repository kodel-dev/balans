import type {
  AssignmentOperator, AssertStmt, BinaryOperator, ComparisonOperator, ExprNode,
  FlowDecl, ProgramNode, UnaryOperator,
} from "./ast.js";
import type { Diagnostic } from "./diagnostics.js";
import { parse } from "./parser.js";
import { createPrng, deriveRunSeed } from "./prng.js";
import type { Prng } from "./prng.js";
import { buildReport } from "./reporter.js";
import type { AssertionResult, ResourceSummary, SimulationConfig, SimulationReport, TimelinePoint } from "./reporter.js";
import { span } from "./span.js";
import type { SourceSpan } from "./span.js";
import { validate } from "./validator.js";
import type { ResourceSymbol, SimulationSymbol, SymbolTable } from "./validator.js";

export interface SimulateOptions {
  maxWorkBudget?: number;
  recordTimeline?: boolean;
}

export interface SimulationResult {
  ok: boolean;
  report: SimulationReport | null;
  diagnostics: Diagnostic[];
  symbols: SymbolTable;
}

export interface RunResult {
  ok: boolean;
  ast: ProgramNode | null;
  report: SimulationReport | null;
  diagnostics: Diagnostic[];
  symbols: SymbolTable | null;
}

const DEFAULT_WORK_BUDGET = 10_000_000;
const MAX_TIMELINE_POINTS = 100;
// Bound numeric sample storage to avoid unrecoverable allocation failures.
const MAX_SAMPLES = 32_000_000;

type RuntimeCode = "E401" | "E402" | "E403" | "E404" | "E405";
class RuntimeFault extends Error {
  constructor(readonly code: RuntimeCode, message: string, readonly span: SourceSpan) {
    super(message);
  }
}

function fail(code: RuntimeCode, message: string, location: SourceSpan): never {
  throw new RuntimeFault(code, message, location);
}

function finite(value: unknown, location: SourceSpan): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fail("E405", "Non-finite numeric value during simulation.", location);
  }
  return value;
}

function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
}

function boolean(value: unknown, location: SourceSpan): boolean {
  if (typeof value !== "boolean") return fail("E405", "Invalid runtime expression value.", location);
  return value;
}

function compare(operator: ComparisonOperator, a: number, b: number): boolean {
  switch (operator) {
    case "==": return a === b;
    case "!=": return a !== b;
    case "<": return a < b;
    case "<=": return a <= b;
    case ">": return a > b;
    case ">=": return a >= b;
  }
}

function gcd(a: number, b: number): number {
  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

function configFor(simulation: SimulationSymbol, symbols: SymbolTable, options: SimulateOptions): SimulationConfig {
  const limit = options.maxWorkBudget ?? DEFAULT_WORK_BUDGET;
  if (!Number.isInteger(limit) || limit < 1) {
    fail("E402", "maxWorkBudget must be a positive integer.", simulation.span);
  }
  if (!Number.isSafeInteger(simulation.baseDuration)) {
    fail("E402", "Normalized simulation duration exceeds the safe integer time range.", simulation.span);
  }
  let stepSize = 1;
  if (simulation.unitFamily === "calendar") {
    // Recover the unit multiplier from the validator's normalized duration.
    stepSize = simulation.baseDuration / simulation.duration;
    for (const flow of symbols.flows.values()) stepSize = gcd(stepSize, flow.baseInterval);
  }
  const totalSteps = simulation.baseDuration / stepSize;
  const work = totalSteps * simulation.runs;
  if (!Number.isSafeInteger(totalSteps) || totalSteps < 1 || !Number.isSafeInteger(work) || work > limit) {
    fail("E402", `Simulation requires ${work} run-steps, exceeding the work budget (${limit}) or safe integer range.`, simulation.span);
  }
  return {
    duration: simulation.duration, unit: simulation.unit, unitFamily: simulation.unitFamily,
    baseDuration: simulation.baseDuration, stepSize, totalSteps, runs: simulation.runs, seed: simulation.seed,
  };
}

function checkpoints(totalSteps: number): number[] {
  const count = Math.min(totalSteps, MAX_TIMELINE_POINTS);
  const quotient = Math.floor(totalSteps / count);
  const remainder = totalSteps % count;
  return Array.from({ length: count }, (_, index) => {
    const k = index + 1;
    return quotient * k + Math.ceil(remainder * k / count);
  });
}

type Value = number | boolean;
type Instruction =
  | { type: "constant"; value: number; span: SourceSpan }
  | { type: "resource"; index: number; span: SourceSpan }
  | { type: "unary"; operator: UnaryOperator; span: SourceSpan }
  | { type: "binary"; operator: BinaryOperator; span: SourceSpan; rightSpan: SourceSpan }
  | { type: "call"; callee: string; arity: number; span: SourceSpan; argumentSpan: SourceSpan }
  | { type: "branch"; when: boolean; target: number; span: SourceSpan };
type BranchInstruction = Extract<Instruction, { type: "branch" }>;
type CompileTask =
  | { type: "visit"; node: ExprNode }
  | { type: "emit"; instruction: Instruction }
  | { type: "branch"; node: Extract<ExprNode, { type: "BinaryExpr" }> }
  | { type: "patch"; instruction: BranchInstruction };

function compile(root: ExprNode, resources: ReadonlyMap<string, number>, symbols: SymbolTable): Instruction[] {
  const instructions: Instruction[] = [];
  const tasks: CompileTask[] = [{ type: "visit", node: root }];
  // Iterative compilation handles deep unary/left-associated trees without recursion.
  while (tasks.length > 0) {
    const task = tasks.pop();
    if (!task) break;
    switch (task.type) {
      case "emit":
        instructions.push(task.instruction);
        break;
      case "patch":
        task.instruction.target = instructions.length;
        break;
      case "branch": {
        const instruction: BranchInstruction = { type: "branch", when: task.node.operator === "or", target: 0, span: task.node.left.span };
        instructions.push(instruction);
        tasks.push({ type: "patch", instruction }, { type: "visit", node: task.node.right });
        break;
      }
      case "visit": {
        const node = task.node;
        switch (node.type) {
          case "NumberLiteral":
            instructions.push({ type: "constant", value: node.value, span: node.span });
            break;
          case "Identifier": {
            const index = resources.get(node.name);
            const param = symbols.params.get(node.name);
            if (index !== undefined) instructions.push({ type: "resource", index, span: node.span });
            else if (param) instructions.push({ type: "constant", value: param.value, span: node.span });
            else fail("E405", "Invalid runtime identifier.", node.span);
            break;
          }
          case "UnaryExpr":
            tasks.push({ type: "emit", instruction: { type: "unary", operator: node.operator, span: node.span } }, { type: "visit", node: node.operand });
            break;
          case "BinaryExpr":
            if (node.operator === "and" || node.operator === "or") {
              tasks.push({ type: "branch", node }, { type: "visit", node: node.left });
            } else {
              tasks.push(
                { type: "emit", instruction: { type: "binary", operator: node.operator, span: node.span, rightSpan: node.right.span } },
                { type: "visit", node: node.right }, { type: "visit", node: node.left },
              );
            }
            break;
          case "CallExpr":
            tasks.push({ type: "emit", instruction: {
              type: "call", callee: node.callee, arity: node.args.length, span: node.span, argumentSpan: node.args[0]?.span ?? node.span,
            } });
            for (let i = node.args.length - 1; i >= 0; i--) {
              const arg = node.args[i];
              if (arg) tasks.push({ type: "visit", node: arg });
            }
            break;
        }
        break;
      }
    }
  }
  return instructions;
}

function arithmetic(operator: "+" | "-" | "*" | "/", a: number, b: number, location: SourceSpan, divisorSpan: SourceSpan): number {
  let value: number;
  switch (operator) {
    case "+": value = a + b; break;
    case "-": value = a - b; break;
    case "*": value = a * b; break;
    case "/":
      if (b === 0) fail("E403", "Runtime division by zero.", divisorSpan);
      value = a / b;
      break;
  }
  return finite(value, location);
}

function callBuiltin(instruction: Extract<Instruction, { type: "call" }>, stack: Value[], rng: Prng): Value {
  const b = instruction.arity === 2 ? finite(stack.pop(), instruction.span) : undefined;
  const a = finite(stack.pop(), instruction.span);
  let value: number;
  switch (instruction.callee) {
    case "rand": {
      const max = finite(b, instruction.span);
      if (a > max) fail("E404", `rand minimum (${a}) exceeds maximum (${max}).`, instruction.span);
      value = a + rng.next() * (max - a);
      break;
    }
    case "chance":
      if (a < 0 || a > 1) fail("E404", `chance probability ${a} is outside [0, 1].`, instruction.argumentSpan);
      return rng.next() < a;
    case "min": value = Math.min(a, finite(b, instruction.span)); break;
    case "max": value = Math.max(a, finite(b, instruction.span)); break;
    case "floor": value = Math.floor(a); break;
    case "ceil": value = Math.ceil(a); break;
    default: return fail("E405", "Invalid runtime function.", instruction.span);
  }
  return finite(value, instruction.span);
}

function evaluate(code: readonly Instruction[], state: Float64Array, rng: Prng, stack: Value[]): Value {
  stack.length = 0;
  for (let pc = 0; pc < code.length; pc++) {
    const instruction = code[pc];
    if (!instruction) continue;
    switch (instruction.type) {
      case "constant": stack.push(finite(instruction.value, instruction.span)); break;
      case "resource": stack.push(finite(state[instruction.index], instruction.span)); break;
      case "unary":
        if (instruction.operator === "not") stack.push(!boolean(stack.pop(), instruction.span));
        else stack.push(finite(-finite(stack.pop(), instruction.span), instruction.span));
        break;
      case "binary": {
        const b = finite(stack.pop(), instruction.rightSpan);
        const a = finite(stack.pop(), instruction.span);
        const operator = instruction.operator;
        if (operator === "+" || operator === "-" || operator === "*" || operator === "/") {
          stack.push(arithmetic(operator, a, b, instruction.span, instruction.rightSpan));
        } else if (operator !== "and" && operator !== "or") {
          stack.push(compare(operator, a, b));
        }
        break;
      }
      case "call":
        stack.push(callBuiltin(instruction, stack, rng));
        break;
      case "branch":
        if (boolean(stack[stack.length - 1], instruction.span) === instruction.when) pc = instruction.target - 1;
        else stack.pop();
        break;
    }
  }
  const result = stack.pop();
  if (result === undefined || stack.length !== 0) {
    return fail("E405", "Invalid runtime expression result.", code[0]?.span ?? span(1, 1));
  }
  return result;
}

interface CompiledFlow {
  index: number;
  interval: number;
  kind: FlowDecl["kind"];
  amount: Instruction[];
  condition?: Instruction[];
  span: SourceSpan;
}

interface CompiledAction {
  index: number;
  operator: AssignmentOperator;
  value: Instruction[];
  span: SourceSpan;
  valueSpan: SourceSpan;
}

interface CompiledRule {
  condition?: Instruction[];
  actions: CompiledAction[];
  span: SourceSpan;
}

interface Samples {
  symbol: ResourceSymbol;
  values: Float64Array;
  bankruptCount: number;
  timeline: Float64Array[];
}

interface ExecutionPlan {
  resources: ResourceSymbol[];
  faucets: CompiledFlow[];
  sinks: CompiledFlow[];
  rules: CompiledRule[];
  assertions: AssertStmt[];
}

function planFor(ast: ProgramNode, symbols: SymbolTable): ExecutionPlan {
  const resources = [...symbols.resources.values()];
  const indices = new Map(resources.map((resource, index) => [resource.name, index] as const));
  const faucets: CompiledFlow[] = [];
  const sinks: CompiledFlow[] = [];
  const rules: CompiledRule[] = [];
  const assertions: AssertStmt[] = [];
  const compileExpr = (expr: ExprNode) => compile(expr, indices, symbols);
  const target = (name: string, location: SourceSpan): number => {
    const index = indices.get(name);
    if (index === undefined) return fail("E405", "Invalid runtime resource target.", location);
    return index;
  };

  for (const node of ast.body) {
    switch (node.type) {
      case "FlowDecl": {
        const flow = symbols.flows.get(node.name);
        if (!flow) fail("E405", "Missing normalized flow.", node.span);
        const compiled: CompiledFlow = {
          index: target(flow.resource, node.span), interval: flow.baseInterval, kind: flow.kind,
          amount: compileExpr(node.amount), span: node.span,
          ...(node.condition === undefined ? {} : { condition: compileExpr(node.condition) }),
        };
        (flow.kind === "faucet" ? faucets : sinks).push(compiled);
        break;
      }
      case "RuleDecl":
        rules.push({
          span: node.span,
          ...(node.condition === undefined ? {} : { condition: compileExpr(node.condition) }),
          actions: node.actions.map(action => ({
            index: target(action.target, action.span), operator: action.operator, value: compileExpr(action.value),
            span: action.span, valueSpan: action.value.span,
          })),
        });
        break;
      case "AssertStmt": assertions.push(node); break;
    }
  }
  return { resources, faucets, sinks, rules, assertions };
}

function mutate(state: Float64Array, resources: readonly ResourceSymbol[], index: number,
  operator: AssignmentOperator, amount: number, location: SourceSpan, valueSpan: SourceSpan): void {
  const symbol = resources[index];
  if (!symbol) fail("E405", "Invalid resource index.", location);
  let value: number;
  if (operator === "=") {
    value = finite(amount, location);
  } else {
    const previous = finite(state[index], location);
    switch (operator) {
      case "+=": value = arithmetic("+", previous, amount, location, valueSpan); break;
      case "-=": value = arithmetic("-", previous, amount, location, valueSpan); break;
      case "*=": value = arithmetic("*", previous, amount, location, valueSpan); break;
      case "/=": value = arithmetic("/", previous, amount, location, valueSpan); break;
    }
  }
  state[index] = cleanZero(finite(Math.max(symbol.min ?? -Infinity, Math.min(symbol.max ?? Infinity, value)), location));
}

function execute(plan: ExecutionPlan, config: SimulationConfig, sampled: readonly number[], location: SourceSpan): Samples[] {
  const { resources, faucets, sinks, rules } = plan;
  const initial = Float64Array.from(resources, resource => cleanZero(finite(resource.initial, resource.span)));
  const sampleCount = resources.length * config.runs * (1 + sampled.length);
  if (!Number.isSafeInteger(sampleCount) || sampleCount > MAX_SAMPLES) {
    fail("E402", `Simulation requires ${sampleCount} numeric samples, exceeding the sample storage limit (${MAX_SAMPLES}).`, location);
  }
  const samples: Samples[] = resources.map(symbol => ({
    symbol, values: new Float64Array(config.runs), bankruptCount: 0,
    timeline: sampled.map(() => new Float64Array(config.runs)),
  }));
  const evalStack: Value[] = [];
  const state = new Float64Array(resources.length);
  const bankrupt = new Uint8Array(resources.length);

  for (let runIndex = 0; runIndex < config.runs; runIndex++) {
    const rng = createPrng(deriveRunSeed(config.seed, runIndex));
    state.set(initial);
    bankrupt.fill(0);
    let nextSample = 0;

    function executeFlow(flow: CompiledFlow, elapsed: number): void {
      if (elapsed % flow.interval !== 0) return;
      if (flow.condition && !boolean(evaluate(flow.condition, state, rng, evalStack), flow.span)) return;
      const amount = finite(evaluate(flow.amount, state, rng, evalStack), flow.span);
      mutate(state, resources, flow.index, flow.kind === "faucet" ? "+=" : "-=", amount, flow.span, flow.span);
    }

    for (let step = 1; step <= config.totalSteps; step++) {
      const elapsed = step * config.stepSize;
      for (const flow of faucets) executeFlow(flow, elapsed);
      for (const flow of sinks) executeFlow(flow, elapsed);
      for (const rule of rules) {
        if (rule.condition && !boolean(evaluate(rule.condition, state, rng, evalStack), rule.span)) continue;
        for (const action of rule.actions) {
          const value = finite(evaluate(action.value, state, rng, evalStack), action.valueSpan);
          mutate(state, resources, action.index, action.operator, value, action.span, action.valueSpan);
        }
      }

      const checkpoint = step === sampled[nextSample];
      for (let i = 0; i < resources.length; i++) {
        const value = state[i] ?? 0;
        if (value <= 0) bankrupt[i] = 1;
        if (checkpoint) {
          const buffer = samples[i]?.timeline[nextSample];
          if (buffer) buffer[runIndex] = value;
        }
      }
      if (checkpoint) nextSample++;
    }

    for (const [index, sample] of samples.entries()) {
      sample.values[runIndex] = state[index] ?? 0;
      sample.bankruptCount += bankrupt[index] ?? 0;
    }
  }
  return samples;
}

function aggregate(values: Float64Array, location: SourceSpan): Pick<ResourceSummary, "min" | "max" | "avg" | "p50" | "p95"> {
  values.sort();
  let sum = 0;
  for (const value of values) sum += value;
  const percentile = (p: number): number => {
    const position = p * (values.length - 1);
    const lo = Math.floor(position);
    const hi = Math.ceil(position);
    const low = finite(values[lo], location);
    const high = finite(values[hi], location);
    return cleanZero(finite(low + (position - lo) * (high - low), location));
  };
  return {
    min: cleanZero(finite(values[0], location)),
    max: cleanZero(finite(values[values.length - 1], location)),
    avg: cleanZero(finite(sum / values.length, location)),
    p50: percentile(0.5), p95: percentile(0.95),
  };
}

function metricValue(summary: ResourceSummary, metric: string, location: SourceSpan): number {
  switch (metric) {
    case "min": return summary.min;
    case "max": return summary.max;
    case "avg": return summary.avg;
    case "p50": return summary.p50;
    case "p95": return summary.p95;
    case "bankrupt_rate": return summary.bankruptRate;
    default: return fail("E405", "Invalid assertion metric at runtime.", location);
  }
}

function reportFor(plan: ExecutionPlan, config: SimulationConfig, samples: Samples[], sampled: readonly number[], recordTimeline: boolean): SimulationReport {
  const summaries = new Map<string, ResourceSummary>();
  const timeline = new Map<string, TimelinePoint[]>();
  for (const sample of samples) {
    const location = sample.symbol.span;
    summaries.set(sample.symbol.name, {
      initial: cleanZero(sample.symbol.initial),
      ...aggregate(sample.values, location),
      bankruptRate: cleanZero(sample.bankruptCount / config.runs),
    });

    if (recordTimeline) {
      timeline.set(sample.symbol.name, sample.timeline.map((values, index) => {
        const step = sampled[index] ?? 0;
        const { avg, p50, p95 } = aggregate(values, location);
        return { step, elapsed: step * config.stepSize, avg, p50, p95 };
      }));
    }
  }
  const assertions: AssertionResult[] = plan.assertions.map(assertion => {
    const summary = summaries.get(assertion.resource);
    if (!summary) fail("E405", "Missing resource summary.", assertion.span);
    const actual = metricValue(summary, assertion.metric, assertion.span);
    const expected = cleanZero(finite(assertion.value, assertion.span));
    return {
      resource: assertion.resource, metric: assertion.metric, operator: assertion.operator,
      expected, actual, passed: compare(assertion.operator, actual, expected), span: assertion.span,
    };
  });
  return buildReport(config, summaries, assertions, recordTimeline ? timeline : undefined);
}

function emptySymbols(): SymbolTable {
  return { resources: new Map(), params: new Map(), flows: new Map(), rules: new Map(), simulation: null, unitFamily: null };
}

function diagnostic(code: string, message: string, location: SourceSpan): Diagnostic {
  return { code, severity: "error", message, span: location };
}

export function simulate(ast: ProgramNode, options: SimulateOptions = {}): SimulationResult {
  // Validation must complete before allocating samples, compiling, or executing any step.
  let symbols = emptySymbols();
  let diagnostics: Diagnostic[] = [];
  try {
    const validation = validate(ast);
    symbols = validation.symbols;
    diagnostics = [...validation.diagnostics];
    if (!validation.ok) return { ok: false, report: null, diagnostics, symbols };
  } catch {
    return { ok: false, report: null, symbols, diagnostics: [diagnostic("E306", "Unable to validate the supplied AST.", ast?.span ?? span(1, 1))] };
  }

  const simulation = symbols.simulation;
  if (!simulation) return {
    ok: false, report: null, symbols,
    diagnostics: [...diagnostics, diagnostic("E401", "A simulate statement is required to run the economy.", ast.span)],
  };

  try {
    const config = configFor(simulation, symbols, options);
    const recordTimeline = options.recordTimeline === true;
    const sampled = recordTimeline ? checkpoints(config.totalSteps) : [];
    const plan = planFor(ast, symbols);
    const samples = execute(plan, config, sampled, simulation.span);
    const report = reportFor(plan, config, samples, sampled, recordTimeline);
    return { ok: report.assertionsPassed, report, diagnostics, symbols };
  } catch (error: unknown) {
    const failure = error instanceof RuntimeFault
      ? diagnostic(error.code, error.message, error.span)
      : error instanceof RangeError
        ? diagnostic("E402", "Simulation exceeded available runtime storage.", simulation.span)
        : diagnostic("E405", "Simulation could not produce a valid finite result.", simulation.span);
    return { ok: false, report: null, symbols, diagnostics: [...diagnostics, failure] };
  }
}

export function run(source: string, options?: SimulateOptions): RunResult {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(source);
  } catch {
    return { ok: false, ast: null, report: null, symbols: null, diagnostics: [diagnostic("E201", "Unable to parse the supplied source.", span(1, 1))] };
  }
  if (!parsed.ast || parsed.diagnostics.some(item => item.severity === "error")) {
    return { ok: false, ast: parsed.ast, report: null, symbols: null, diagnostics: parsed.diagnostics };
  }
  const result = simulate(parsed.ast, options);
  return { ...result, ast: parsed.ast, diagnostics: [...parsed.diagnostics, ...result.diagnostics] };
}
