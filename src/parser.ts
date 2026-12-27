import type {
  ActionNode, AssertStmt, AssignmentOperator, BinaryOperator, ComparisonOperator,
  ExprNode, FlowDecl, ParamDecl, ProgramNode, ResourceDecl, RuleDecl, SimulateStmt,
  StatementNode, UnaryOperator,
} from "./ast.js";
import type { Diagnostic } from "./diagnostics.js";
import { tokenize } from "./lexer.js";
import { mergeSpans, span } from "./span.js";
import type { SourceSpan } from "./span.js";
import type { Token, TokenType } from "./tokens.js";

export interface ParseResult {
  ast: ProgramNode | null;
  diagnostics: Diagnostic[];
}

const statements = new Set(["resource", "param", "faucet", "sink", "rule", "simulate", "assert"]);
const assignments = new Set(["=", "+=", "-=", "*=", "/="]);
const comparisons = new Set(["==", "!=", "<", "<=", ">", ">="]);
const precedences = new Map<string, number>([
  ["or", 1], ["and", 2],
  ["==", 3], ["!=", 3], ["<", 3], ["<=", 3], [">", 3], [">=", 3],
  ["+", 4], ["-", 4], ["*", 5], ["/", 5],
]);
const MAX_EXPRESSION_DEPTH = 128;

class ParseAbort extends Error {}

class Parser {
  private index = 0;
  private expressionDepth = 0;
  private readonly eof: Token;

  constructor(private readonly tokens: readonly Token[], private readonly diagnostics: Diagnostic[]) {
    this.eof = tokens[tokens.length - 1] ?? { type: "EOF", lexeme: "", span: span(1, 1) };
  }

  private get current(): Token { return this.tokens[this.index] ?? this.eof; }
  private get previous(): Token { return this.tokens[Math.max(0, this.index - 1)] ?? this.eof; }
  private at(type: TokenType): boolean { return this.current.type === type; }
  private word(word: string): boolean { return this.at("KEYWORD") && this.current.lexeme === word; }
  private next(): Token {
    const token = this.current;
    if (!this.at("EOF")) this.index++;
    return token;
  }
  private match(type: TokenType): boolean {
    if (!this.at(type)) return false;
    this.next();
    return true;
  }
  private matchWord(word: string): boolean {
    if (!this.word(word)) return false;
    this.next();
    return true;
  }

  private fail(message: string, code = "E201", location = this.current.span, hint?: string): never {
    this.diagnostics.push({ code, severity: "error", message, span: location, ...(hint === undefined ? {} : { hint }) });
    throw new ParseAbort(message);
  }

  private describe(token: Token): string {
    return token.lexeme ? JSON.stringify(token.lexeme) : token.type;
  }
  private expect(type: TokenType, description: string = type): Token {
    if (!this.at(type)) this.fail(`Expected ${description}, found ${this.describe(this.current)}.`);
    return this.next();
  }
  private expectWord(word: string): Token {
    if (!this.word(word)) this.fail(`Expected "${word}", found ${this.describe(this.current)}.`);
    return this.next();
  }
  private ident(): string { return this.expect("IDENT", "an identifier").lexeme; }
  private number(): number { return Number(this.expect("NUMBER", "a number").lexeme); }
  private signedNumber(): number {
    const negative = this.match("MINUS");
    const value = this.number();
    return negative ? -value : value;
  }
  private finish(start: SourceSpan): SourceSpan {
    const end = this.previous.span;
    this.expect("NEWLINE", "end of line");
    return mergeSpans(start, end);
  }
  private topLevelStart(): boolean {
    return this.current.type === "KEYWORD" && this.current.span.col === 1 && statements.has(this.current.lexeme);
  }
  private synchronize(start: number): void {
    if (this.index === start && !this.at("EOF")) this.next();
    while (!this.at("EOF") && !this.topLevelStart()) this.next();
  }

  program(): ProgramNode {
    const body: StatementNode[] = [];
    while (!this.at("EOF")) {
      if (this.match("NEWLINE")) continue;
      const start = this.index;
      try {
        if (!this.topLevelStart()) this.fail("Expected a top-level declaration.");
        body.push(this.statement());
      } catch (error: unknown) {
        if (!(error instanceof ParseAbort)) throw error;
        this.synchronize(start);
      }
    }
    return { type: "Program", body, span: mergeSpans(span(1, 1), this.eof.span) };
  }

  private statement(): StatementNode {
    switch (this.current.lexeme) {
      case "resource": return this.resource();
      case "param": return this.param();
      case "faucet": return this.flow("faucet");
      case "sink": return this.flow("sink");
      case "rule": return this.rule();
      case "simulate": return this.simulate();
      case "assert": return this.assertion();
      default: return this.fail("Expected a top-level declaration.");
    }
  }

  private resource(): ResourceDecl {
    const start = this.expectWord("resource").span;
    const name = this.ident();
    this.expect("EQ", '"="');
    const initial = this.signedNumber();
    const min = this.matchWord("min") ? this.signedNumber() : undefined;
    const max = this.matchWord("max") ? this.signedNumber() : undefined;
    return {
      type: "ResourceDecl", name, initial,
      ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }),
      span: this.finish(start),
    };
  }

  private param(): ParamDecl {
    const start = this.expectWord("param").span;
    const name = this.ident();
    this.expect("EQ", '"="');
    const value = this.signedNumber();
    return { type: "ParamDecl", name, value, span: this.finish(start) };
  }

  private flow(kind: "faucet" | "sink"): FlowDecl {
    const start = this.expectWord(kind).span;
    const name = this.ident();
    this.expect("COLON", '":"');
    this.expect(kind === "faucet" ? "PLUS" : "MINUS", kind === "faucet" ? '"+"' : '"-"');
    const amount = this.expression();
    const resource = this.ident();
    this.expectWord("every");
    const interval = this.number();
    const unit = this.ident();
    const condition = this.matchWord("when") ? this.expression() : undefined;
    return {
      type: "FlowDecl", kind, name, amount, resource, interval, unit,
      ...(condition === undefined ? {} : { condition }), span: this.finish(start),
    };
  }

  private rule(): RuleDecl {
    const start = this.expectWord("rule").span;
    const name = this.ident();
    const condition = this.matchWord("when") ? this.expression() : undefined;
    const colon = this.expect("COLON", '":"');
    this.expect("NEWLINE", "end of line");
    if (this.at("EOF")) {
      this.fail("Empty rule block.", "E203", colon.span, "Add at least one indented assignment.");
    }
    if (!this.match("INDENT")) {
      this.fail("Expected indented block after :.", "E202", this.current.span, "Indent each rule action using spaces.");
    }
    const actions: ActionNode[] = [];
    while (!this.at("DEDENT") && !this.at("EOF")) {
      if (this.match("NEWLINE")) continue;
      actions.push(this.action());
    }
    const last = actions[actions.length - 1];
    if (!last) this.fail("Empty rule block.", "E203", colon.span, "Add at least one indented assignment.");
    this.expect("DEDENT", "end of indented block");
    return {
      type: "RuleDecl", name, ...(condition === undefined ? {} : { condition }),
      actions, span: mergeSpans(start, last.span),
    };
  }

  private action(): ActionNode {
    const start = this.current.span;
    const target = this.ident();
    if (!assignments.has(this.current.lexeme)) this.fail("Expected assignment operator.");
    const operator = this.next().lexeme as AssignmentOperator;
    const value = this.expression();
    return { type: "Action", target, operator, value, span: this.finish(start) };
  }

  private simulate(): SimulateStmt {
    const start = this.expectWord("simulate").span;
    const duration = this.number();
    const unit = this.ident();
    const runs = this.matchWord("runs") ? this.number() : undefined;
    const seed = this.matchWord("seed") ? this.number() : undefined;
    return {
      type: "SimulateStmt", duration, unit,
      ...(runs === undefined ? {} : { runs }), ...(seed === undefined ? {} : { seed }),
      span: this.finish(start),
    };
  }

  private assertion(): AssertStmt {
    const start = this.expectWord("assert").span;
    const resource = this.ident();
    this.expect("DOT", '"."');
    // min and max are reserved in declarations, but also named assertion metrics.
    const metric = this.word("min") || this.word("max") ? this.next().lexeme : this.ident();
    if (!comparisons.has(this.current.lexeme)) this.fail("Expected comparison operator.");
    const operator = this.next().lexeme as ComparisonOperator;
    const value = this.signedNumber();
    return { type: "AssertStmt", resource, metric, operator, value, span: this.finish(start) };
  }

  private expression(minPrecedence = 1): ExprNode {
    if (this.expressionDepth >= MAX_EXPRESSION_DEPTH) {
      this.fail("Expression nesting limit exceeded.", "E201", this.current.span, "Split the expression into smaller expressions.");
    }
    this.expressionDepth++;
    try {
      let left = this.unary();
      let compared = false;
      while (true) {
        const operator = this.current.lexeme;
        const precedence = precedences.get(operator);
        if (precedence === undefined || precedence < minPrecedence) break;
        if (precedence === 3) {
          if (compared) this.fail("Chained comparisons are not supported.", "E201", this.current.span, 'Combine comparisons with "and".');
          compared = true;
        } else if (precedence < 3) {
          compared = false;
        }
        this.next();
        const right = this.expression(precedence + 1);
        left = { type: "BinaryExpr", operator: operator as BinaryOperator, left, right, span: mergeSpans(left.span, right.span) };
      }
      return left;
    } finally {
      this.expressionDepth--;
    }
  }

  private unary(): ExprNode {
    const prefixes: Token[] = [];
    while (this.at("MINUS") || this.word("not")) prefixes.push(this.next());
    let operand = this.primary();
    for (let index = prefixes.length - 1; index >= 0; index--) {
      const token = prefixes[index];
      if (!token) continue;
      operand = {
        type: "UnaryExpr", operator: token.lexeme as UnaryOperator,
        operand, span: mergeSpans(token.span, operand.span),
      };
    }
    return operand;
  }

  private primary(): ExprNode {
    const token = this.current;
    if (this.at("NUMBER")) {
      this.next();
      return { type: "NumberLiteral", value: Number(token.lexeme), span: token.span };
    }
    if (this.match("LPAREN")) {
      const expr = this.expression();
      const close = this.expect("RPAREN", '")"');
      return { ...expr, span: mergeSpans(token.span, close.span) };
    }
    // The lexical keywords min/max are contextual call names, not identifiers.
    const contextualCall = (this.word("min") || this.word("max")) && this.tokens[this.index + 1]?.type === "LPAREN";
    if (this.at("IDENT") || contextualCall) {
      this.next();
      if (!this.match("LPAREN")) return { type: "Identifier", name: token.lexeme, span: token.span };
      const args: ExprNode[] = [];
      if (!this.at("RPAREN")) {
        do { args.push(this.expression()); } while (this.match("COMMA"));
      }
      const close = this.expect("RPAREN", '")"');
      return { type: "CallExpr", callee: token.lexeme, args, span: mergeSpans(token.span, close.span) };
    }
    return this.fail(`Expected expression, found ${this.describe(token)}.`);
  }
}

export function parse(source: string): ParseResult {
  const { tokens, diagnostics } = tokenize(source);
  let ast: ProgramNode | null = null;
  try {
    ast = new Parser(tokens, diagnostics).program();
  } catch (error: unknown) {
    if (!(error instanceof RangeError)) throw error;
    const location = tokens[tokens.length - 1]?.span ?? span(1, 1);
    diagnostics.push({ code: "E201", severity: "error", message: "Expression nesting limit exceeded.", span: location });
  }
  diagnostics.sort((a, b) => a.span.line - b.span.line || a.span.col - b.span.col || a.code.localeCompare(b.code));
  return { ast: diagnostics.some(item => item.severity === "error") ? null : ast, diagnostics };
}
