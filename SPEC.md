# Balans Language Specification (v0.1.0)

## 1. Overview
Balans (`.econ`) is an open-source, deterministic Domain-Specific Language (DSL) for modeling, simulating, and stress-testing game economies via Monte Carlo runs.
- Encoding: UTF-8, line endings normalized (`\r\n` -> `\n`).
- Comments: `#` starts a single-line comment until newline.
- Blocks: Indentation-based (consistent spaces; tabs are forbidden and emit `E102`).
- Runtime target: Zero-dependency TypeScript/ESM core (`strict: true`).

## 2. Lexical Rules

### 2.1 Keywords (case-sensitive)
`resource`, `param`, `faucet`, `sink`, `rule`, `simulate`, `assert`,
`min`, `max`, `every`, `when`, `runs`, `seed`, `and`, `or`, `not`

### 2.2 Token Types
- `KEYWORD` (one of 2.1)
- `IDENT`: `[a-zA-Z_][a-zA-Z0-9_]*`
- `NUMBER`: `[0-9]+(\.[0-9]+)?`
- `PLUS` (`+`), `MINUS` (`-`), `STAR` (`*`), `SLASH` (`/`)
- `EQ` (`=`), `PLUS_EQ` (`+=`), `MINUS_EQ` (`-=`), `STAR_EQ` (`*=`), `SLASH_EQ` (`/=`)
- `EQ_EQ` (`==`), `BANG_EQ` (`!=`), `LT` (`<`), `LTE` (`<=`), `GT` (`>`), `GTE` (`>=`)
- `COLON` (`:`), `COMMA` (`,`), `DOT` (`.`), `LPAREN` (`(`), `RPAREN` (`)`)
- `NEWLINE`, `INDENT`, `DEDENT`, `EOF`

### 2.3 Indentation Rules
- Blank lines and comment-only lines do not emit `INDENT`/`DEDENT` or `NEWLINE`.
- Indentation stack starts at `[0]`.
- Spaces at start of non-blank line:
  - `> top`: push indent, emit `INDENT`.
  - `< top`: pop until match, emitting one `DEDENT` per pop; if no match exists on stack, emit lex error `E103`.
- At EOF: emit `NEWLINE` if needed, then emit `DEDENT` for every remaining level above `0`, then `EOF`.
- Inside parentheses `(...)`, newlines and indentation changes are ignored.

### 2.4 Source Locations
Every token and AST node stores 1-indexed `span`:
`{ line: number, col: number, endLine: number, endCol: number }`.

## 3. Grammar (EBNF)

```ebnf
program       := (statement)* EOF ;

statement     := resource_decl
               | param_decl
               | faucet_decl
               | sink_decl
               | rule_decl
               | simulate_stmt
               | assert_stmt ;

resource_decl := "resource" IDENT "=" signed_num ("min" signed_num)? ("max" signed_num)? NEWLINE ;
param_decl    := "param" IDENT "=" signed_num NEWLINE ;

faucet_decl   := "faucet" IDENT ":" "+" expr IDENT "every" NUMBER IDENT ("when" expr)? NEWLINE ;
sink_decl     := "sink" IDENT ":" "-" expr IDENT "every" NUMBER IDENT ("when" expr)? NEWLINE ;

rule_decl     := "rule" IDENT ("when" expr)? ":" NEWLINE INDENT (action_stmt)+ DEDENT ;
action_stmt   := IDENT assign_op expr NEWLINE ;
assign_op     := "=" | "+=" | "-=" | "*=" | "/=" ;

simulate_stmt := "simulate" NUMBER IDENT ("runs" NUMBER)? ("seed" NUMBER)? NEWLINE ;
assert_stmt   := "assert" IDENT "." IDENT comp_op signed_num NEWLINE ;

signed_num    := ("-")? NUMBER ;
comp_op       := "==" | "!=" | "<" | "<=" | ">" | ">=" ;

(* Expressions - lowest to highest precedence *)
expr          := or_expr ;
or_expr       := and_expr ( "or" and_expr )* ;
and_expr      := cmp_expr ( "and" cmp_expr )* ;
cmp_expr      := add_expr ( comp_op add_expr )? ;
add_expr      := mul_expr ( ("+" | "-") mul_expr )* ;
mul_expr      := unary_expr ( ("*" | "/") unary_expr )* ;
unary_expr    := ("-" | "not") unary_expr | primary ;
primary       := NUMBER
               | IDENT "(" arg_list? ")"
               | IDENT
               | "(" expr ")" ;
arg_list      := expr ( "," expr )* ;
```

## 4. Core AST Node Types
- ProgramNode { type: "Program", body: StatementNode[], span }
- ResourceDecl { type: "ResourceDecl", name, initial, min?, max?, span }
- ParamDecl { type: "ParamDecl", name, value, span }
- FlowDecl { type: "FlowDecl", kind: "faucet" | "sink", name, amount: ExprNode, resource, interval, unit, condition?: ExprNode, span }
- RuleDecl { type: "RuleDecl", name, condition?: ExprNode, actions: ActionNode[], span }
- ActionNode { type: "Action", target, operator, value: ExprNode, span }
- SimulateStmt { type: "SimulateStmt", duration, unit, runs?, seed?, span }
- AssertStmt { type: "AssertStmt", resource, metric, operator, value, span }
- ExprNode: NumberLiteral | Identifier | UnaryExpr | BinaryExpr | CallExpr

## 5. Diagnostics Standard
All errors share one serializable shape:
```ts
export interface Diagnostic {
  code: string;        // E1xx Lexer, E2xx Parser, E3xx Validator
  severity: "error" | "warning";
  message: string;
  span: SourceSpan;
  hint?: string;
}
```

Error codes for Phase 1:
- E101: Unexpected character
- E102: Tab indentation not allowed (use spaces)
- E103: Inconsistent dedent level
- E104: Malformed number literal
- E201: Unexpected token / expected token mismatch
- E202: Expected indented block after :
- E203: Empty rule block

### 5.1 Phase 2: static semantic diagnostics

| Code | Severity | Meaning |
| --- | --- | --- |
| E301 | error | Duplicate top-level declaration name, or a resource/parameter name reserved for a built-in function. |
| E302 | error | Undefined expression identifier (not a resource or parameter), or undefined flow/action/assertion target. |
| E303 | error | Flow, action or assertion target exists but is not a resource. |
| E304 | error | Resource minimum exceeds maximum, or initial value lies outside the declared bounds. |
| E305 | error | Unknown built-in function or incorrect argument count. |
| E306 | error | Expression operand, argument or statement expression has the wrong static type. |
| E307 | error | Assertion metric is not one of min, max, avg, p50, p95, bankrupt_rate. |
| E308 | error | Invalid numeric domain (see §5.3). |
| E309 | error | Unsupported time unit or a mix of tick and calendar time families. |
| E310 | error | More than one simulate statement, or an assertion without any simulate statement. |
| W301 | warning | A parameter is never referenced by an expression. |
| W302 | warning | Flow's normalized interval exceeds the normalized simulation duration. |

All declaration names share one global namespace across resources, parameters, faucets, sinks and rules. Forward references are valid; the first declaration of a name is retained in the symbol table if later declarations duplicate it. The built-in names rand, chance, min, max, floor and ceil may not be declared as resources or parameters. Keyword min/max are recognized contextually as function calls and assertion metrics; they remain reserved declaration keywords. Flow, action and assertion targets must be resources. Parameters are immutable.

Diagnostics use the expression or operand span when available. Scalar declaration/target/metric/time fields have no separate AST node, so their diagnostic uses the containing declaration or action span. Spans remain 1-indexed and end-exclusive.

### 5.2 Expression types

Static types are `number`, `boolean`, and `unknown` (error recovery).
- Number literals and declared resource/parameter identifiers have type number. Missing identifiers produce E302 and unknown.
- Built-in calls have the following signatures:

| Function | Argument types | Result |
| --- | --- | --- |
| rand(a, b) | number, number | number |
| chance(p) | number | boolean |
| min(a, b) | number, number | number |
| max(a, b) | number, number | number |
| floor(x) | number | number |
| ceil(x) | number | number |

Unknown functions or wrong arity produce E305; known argument type mismatches produce E306. An erroneous expression yields unknown so a parent does not produce a redundant type error. Independent child expressions are still checked.

| Operators | Input | Output |
| --- | --- | --- |
| Unary - | number | number |
| Unary not | boolean | boolean |
| Binary +, -, *, / | number, number | number |
| ==, !=, <, <=, >, >= | number, number | boolean |
| and, or | boolean, boolean | boolean |

Flow amount and assignment value must be numbers. Flow/rule `when` expressions must be booleans. No implicit number/boolean coercion. All expression nodes are traversed without evaluation; cyclic expression graphs supplied directly through the API cannot be typed (E306).

### 5.3 Numeric domains

- Flow interval and simulation duration must be positive integers (>= 1). Normalized time must remain finite.
- Simulation runs, if specified, must be integers in 1..100000.
- Simulation seed, if specified, must be a non-negative safe integer.
- Direct number literals and unary minus applied directly to a number literal are checked: chance probability in [0, 1], rand minimum <= maximum, division and division assignment divisor != 0.
- The bankrupt_rate assertion threshold must lie in [0, 1].
- Static validation does not fold constant expressions or attempt to evaluate dynamic values. Dynamic domain checks belong to the simulator.
- Negative simulation quantities are rejected by the Phase 1 syntax (NUMBER is unsigned); the validator also rejects negative numeric fields in a directly supplied AST.
- Invalid bounds min > max produce one E304 without additional contradictory initial-bound diagnostics.

### 5.4 Supported time units

| Family | Units | Multiplier to base unit |
| --- | --- | ---: |
| tick | tick, ticks | 1 |
| calendar | hour, hours | 1 |
| calendar | day, days | 24 |
| calendar | week, weeks | 168 |

Calendar normalization uses whole hours, tick normalization uses ticks. Unit names are case sensitive. The first supported unit establishes the program family; different families cannot be mixed (E309). A program with no recognized time unit has unitFamily null. Only same-family normalized flow and simulation values are compared for W302; equality is reachable. Unknown units are never silently assigned a multiplier.

### 5.5 Phase 2 public API and symbol table

`validate(ast: ProgramNode): ValidationResult` returns `{ ok, diagnostics, symbols }`. Errors make ok false; warnings alone do not.

`check(source: string): CheckResult` first parses source. If parsing has errors or yields null AST, return ok false, the parse AST, null symbols and parse diagnostics. Otherwise run semantic validation and return its symbols and ok together with the AST and both diagnostic arrays.

`SymbolTable` contains:
- resources: Map<string, ResourceSymbol> with name, initial, optional min/max and span.
- params: Map<string, ParamSymbol> with name, value, span and used (true when referenced in any expression).
- flows: Map<string, FlowSymbol> with name, kind, resource, interval, unit, baseInterval, unitFamily and span.
- rules: Map<string, RuleSymbol> with name and span.
- simulation: SimulationSymbol | null with duration, unit, baseDuration, unitFamily, runs, seed and span.
- unitFamily: "tick" | "calendar" | null.

The validator returns symbols even with semantic errors for inspection, but callers must gate simulation on ok. A flow whose interval/unit cannot be normalized is omitted from the flow map; its name still participates in uniqueness and target resolution. Only the first simulate statement can populate simulation, and only when its duration/unit, runs and seed are valid. Missing runs and seed normalize to 1 and 1 in the symbol table. The original AST is not mutated.


### 5.6 Phase 3: runtime diagnostics

| Code | Severity | Meaning |
| --- | --- | --- |
| E401 | error | Missing simulate statement when executing an otherwise valid program. |
| E402 | error | Invalid or exceeded simulation work budget, unsafe step/time range, or numeric sample storage limit. |
| E403 | error | Runtime division by zero (including /=). |
| E404 | error | Runtime built-in domain violation: rand(a, b) with a > b, or chance(p) outside [0, 1]. |
| E405 | error | Non-finite numeric overflow (NaN or ±Infinity). |

Validation errors prevent execution. Warnings are preserved in the result. All runtime faults abort the entire simulation and discard the partial report; no partial aggregate is returned. Runtime division errors use the divisor span, chance domain errors the probability span, rand domain errors the call span, and numeric faults the relevant expression/resource/assignment span. Work errors use the simulate span; E401 uses the program span. Failed assertions are reported in the completed report and set ok=false without creating a runtime diagnostic.

## 6. Locked Runtime Semantics (Phase 3)

### 6.1 Public API and safety gate

- `simulate(ast: ProgramNode, options?: SimulateOptions): SimulationResult` always validates the AST through `validate(ast)`, retaining the diagnostics and resulting SymbolTable. It executes no steps if validation fails. If otherwise valid but without a simulation symbol, emit E401.
- `run(source: string, options?: SimulateOptions): RunResult` first calls parse; on parse error/null AST, return ok=false, parsed AST, null symbols/report, and parse diagnostics. Otherwise delegate to simulate and preserve parse diagnostics.
- SimulateOptions has optional `maxWorkBudget: number` and `recordTimeline: boolean`.
- SimulationResult: { ok: boolean, report: SimulationReport | null, diagnostics: Diagnostic[], symbols: SymbolTable }.
- RunResult adds `ast: ProgramNode | null`; symbols may be null after parse errors.
- On a successful computation, ok is true iff there are no error diagnostics and every assertion passes. A failed assertion retains the report. No assertions means assertionsPassed=true. Warnings alone do not fail ok. Invalid external API input is returned as diagnostics instead of an uncaught exception.

### 6.2 Time resolution and work budget

Read the normalized simulation duration and flow intervals from SymbolTable (§5.4), without performing a second unit conversion. Calendar simulation unit multiplier is the normalized baseDuration / original duration. For tick-family programs, stepSize=1. For calendar programs, stepSize=gcd(simulation unit multiplier, all normalized flow intervals), including intervals that cannot fire within the horizon. With no flows, stepSize is the simulation unit multiplier. totalSteps=baseDuration / stepSize. A calendar step is not necessarily one hour.

Before execution, require positive integer maxWorkBudget (default 10,000,000), and runs * totalSteps <= maxWorkBudget. The normalized duration, totalSteps and run-step product must be safe integers, to keep elapsed-time arithmetic exact. Report E402 for invalid bounds or unsafe/excessive work. For storage safety, terminal plus optional checkpoint sample arrays are limited to 32,000,000 numeric samples across resources (256 MB of Float64 storage); reject larger requests before iterating, using E402. Increasing maxWorkBudget does not remove the storage limit.

### 6.3 PRNG and expression evaluation

Use unsigned 32-bit operations throughout seed mixing. Fold baseSeed into lo=baseSeed >>> 0 and hi=Math.floor(baseSeed / 0x100000000) >>> 0. Define SplitMix32 avalanche exactly as:
```text
mix(x):
  z = (x + 0x9e3779b9) >>> 0
  z = imul(z ^ (z >>> 16), 0x21f0aaad)
  z = imul(z ^ (z >>> 15), 0x735a2d97)
  return (z ^ (z >>> 15)) >>> 0

deriveRunSeed(baseSeed, runIndex) =
  mix(mix(mix(lo) ^ hi) ^ (runIndex >>> 0))
```
Start a fresh Mulberry32 for each run with the derived seed. State increases by 0x6d2b79f5 modulo 2^32; the standard Mulberry32 transform yields unsigned 32-bit output / 2^32. Public `createPrng(seed)` returns an object with `next(): number` in [0, 1). Default simulation seed=1 and runs=1 as established by the validator.

Evaluate operands and built-in arguments left to right. No implicit numeric/boolean coercion. Unary minus, not, arithmetic, numeric comparisons and boolean logical operators follow the static types in §5.2. AND / OR short-circuit without evaluating the RHS or consuming its random draws.

- rand(a,b): check a<=b, else E404; return a + rng.next() * (b-a).
- chance(p): check 0<=p<=1, else E404; return rng.next()<p.
- min(a,b), max(a,b), floor(x), ceil(x): use the corresponding Math functions.
- rand with equal bounds and chance with p=0 or 1 still consume one draw. A skipped conditional/short-circuited operand consumes none.
- Arithmetic / and assignment /= reject divisor === 0 (including negative zero), E403. Any non-finite numeric expression or resource mutation, including overflow before clamping, emits E405.
- Resource values and all summary metrics normalize negative zero to zero.

### 6.4 Per-run execution order

For runIndex=0..runs-1, initialize resource state from declared initial values, bankruptcy flags=false, and a fresh PRNG from deriveRunSeed. Each step is numbered 1..totalSteps (there is no step 0 execution), elapsedBase=step*stepSize.

1. Faucets, in source declaration order: if elapsedBase % baseInterval === 0 and condition absent or true, evaluate amount, add to target, clamp immediately to [min ?? -Infinity, max ?? Infinity].
2. Sinks, in source declaration order: same schedule/condition, subtract amount and clamp immediately.
3. Rules, in source declaration order: evaluate the condition once; if absent/true, execute all actions (=, +=, -=, *=, /=) sequentially, clamping immediately after **each** mutation. Each rule fires at most once per step; subsequent expressions observe prior changes.
4. At end of step only, mark each resource bankrupt if its state <= 0. Bankruptcy means a run reaches this threshold at least once after a completed step. Initial state and transient mid-step states do not count unless they remain <=0 at the end of a step. Negative values are allowed when resource bounds permit.
5. If recordTimeline=true, record the resource values after all mutations and bankruptcy checks at sampled checkpoints.
6. At the final step, record each resource's terminal value.

Timeline has at most 100 checkpoints, including the final step and excluding step zero. For totalSteps<=100 sample every step. Otherwise choose ceil(k*totalSteps/100) for k=1..100. Each point records step, elapsed=step*stepSize, and aggregate avg/p50/p95 across runs. Timeline sampling must not change RNG, execution, assertions or terminal results.

### 6.5 Terminal metrics and assertions

For each resource separately sort its N=runs terminal values ascending: min=sorted[0], max=sorted[N-1], avg=sum(sorted)/N. R-7 percentiles for p=0.50 and 0.95: pos=p*(N-1), lo=floor(pos), hi=ceil(pos), value=sorted[lo]+(pos-lo)*(sorted[hi]-sorted[lo]). Bankruptcy rate=number of runs marked bankrupt / N. The bankrupt_rate assertion metric maps to report field bankruptRate. Other metric names (min/max/avg/p50/p95) match the summary fields. Timeline statistics are computed similarly, but on checkpoint values, not terminal values. A non-finite aggregate fails with E405.

Assertions are evaluated in source declaration order using exact comparisons ==, !=, <, <=, >, >= and the declared expected numeric threshold. Each result retains its source span. Normalize -0 to 0 for assertion report values. assertionsPassed=assertions.every(a=>a.passed) (true when no assertions).

### 6.6 JSON report schema

```ts
export interface ResourceSummary {
  initial: number;
  min: number;
  max: number;
  avg: number;
  p50: number;
  p95: number;
  bankruptRate: number;
}

export interface TimelinePoint {
  step: number;
  elapsed: number;
  avg: number;
  p50: number;
  p95: number;
}

export interface AssertionResult {
  resource: string;
  metric: string;
  operator: ComparisonOperator;
  expected: number;
  actual: number;
  passed: boolean;
  span: SourceSpan;
}

export interface SimulationReport {
  schemaVersion: "0.1.0";
  config: {
    duration: number;
    unit: string;
    unitFamily: UnitFamily;
    baseDuration: number;
    stepSize: number;
    totalSteps: number;
    runs: number;
    seed: number;
  };
  resources: Record<string, ResourceSummary>;
  assertions: AssertionResult[];
  assertionsPassed: boolean;
  timeline?: Record<string, TimelinePoint[]>;
}
```

Report resources and timeline keys use source declaration order, assertion results use source assertion order, checkpoints use ascending step. Values are finite. No timestamps, elapsed wall-clock measurements, host details or random metadata are in the report. Timeline is present only when recordTimeline=true, even if no resources exist. Public `formatReportJson(report, pretty?)` emits JSON compact by default, or two-space indented when pretty=true, with no trailing newline. Same source, seed and options produce byte-identical report JSON.

## 7. Implementation Roadmap
- Phase 1: Project scaffold, Lexer, Parser, AST types, Diagnostic formatter, Vitest suite.
- Phase 2: Static Story/Economy Validator (E3xx checks: undefined identifiers, duplicate names, invalid metrics/functions, bad min/max bounds).
- Phase 3: Deterministic Monte Carlo Simulator + Assertion Evaluator + JSON reporter.
- Phase 4: CLI (balans check, balans run, balans init) + GitHub Actions CI + Open-source docs (MIT).
- Phase 5: Web Playground (in-browser runner + interactive simulation charts).

## 8. Command-line interface (Phase 4)

The Node.js 20+ CLI invokes the public check/run APIs without changing the language or runtime. It is available as `balans` after local bin linking or as `node dist/cli.js` in the built checkout.

| Command | Flags | Successful output |
| --- | --- | --- |
| balans check &lt;file&gt; | --json, --pretty | OK with resource, flow, rule and warning counts; or JSON {ok,file,diagnostics} |
| balans run &lt;file&gt; | --json, --pretty, --timeline, --max-budget &lt;n&gt; | Human summary table, assertions and verdict; or SimulationReport JSON |
| balans init [file] | --force | Writes a passing starter file (default economy.econ), prints next command |
| balans --help / -h / help | none | CLI usage |
| balans --version / -v | none | balans and package version |

File arguments are UTF-8; paths are resolved relative to the working directory. The command accepts one file path and rejects unknown or command-inapplicable flags. --max-budget takes a decimal positive safe integer; the engine's default applies if omitted. --pretty affects JSON only; --timeline records checkpoints without changing terminal outcomes. --force allows init to replace an existing regular file; without it, exclusive creation refuses to overwrite.

Exit 0 means success (warnings do not fail). Exit 1 means static/runtime error or failed assertion. Exit 2 means usage or file error. For check --json the diagnostic array is in stdout JSON; human diagnostics are instead formatted to stderr. Run --json emits exactly the record described in §6.6, with trailing newline, only when a report exists. Runtime/parse/validation aborts emit diagnostics to stderr and no stdout. Failed assertions retain the complete report with exit 1. Warnings in a run go to stderr. File and usage errors emit readable stderr without Node stack traces.
