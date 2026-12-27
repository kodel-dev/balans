import { describe, expect, test } from "vitest";
import { KEYWORDS, OPERATORS, tokenize } from "../src/index.js";

const types = (source: string) => tokenize(source).tokens.map(t => t.type);
const meaningful = (source: string) => tokenize(source).tokens.filter(t => !["NEWLINE", "INDENT", "DEDENT", "EOF"].includes(t.type));

describe("lexer", () => {
  test("recognizes every case-sensitive keyword", () => {
    const result = tokenize(KEYWORDS.join(" "));
    expect(result.diagnostics).toEqual([]);
    expect(meaningful(KEYWORDS.join(" ")).map(t => [t.type, t.lexeme])).toEqual(KEYWORDS.map(w => ["KEYWORD", w]));
    expect(meaningful("Resource PARAM Resource_1 minValue _gold gold42").map(t => t.type)).toEqual(Array(6).fill("IDENT"));
  });

  test.each(Object.entries(OPERATORS))("recognizes operator %s", (lexeme, type) => {
    const result = tokenize(lexeme);
    expect(result.diagnostics).toEqual([]);
    expect(result.tokens[0]).toMatchObject({ type, lexeme });
  });

  test("matches longest operators without intervening spaces", () => {
    expect(meaningful("a+=1 b-=2 c*=3 d/=4 e==5 f!=6 g<=7 h>=8").filter(t => t.type.endsWith("EQ")).map(t => t.type))
      .toEqual(["PLUS_EQ", "MINUS_EQ", "STAR_EQ", "SLASH_EQ", "EQ_EQ", "BANG_EQ"]);
    expect(meaningful("a<=1>=2").map(t => t.type)).toEqual(["IDENT", "LTE", "NUMBER", "GTE", "NUMBER"]);
  });

  test.each(["0", "001", "42", "0.5", "123.45"])("accepts numeric literal %s", number => {
    const result = tokenize(number);
    expect(result.diagnostics).toEqual([]);
    expect(result.tokens[0]).toMatchObject({ type: "NUMBER", lexeme: number });
  });

  test("comments and empty lines produce no logical tokens", () => {
    const result = tokenize("  # header\n\nresource gold = 2 # inline\n  # comment\n\n");
    expect(result.diagnostics).toEqual([]);
    expect(result.tokens.map(t => t.type)).toEqual(["KEYWORD", "IDENT", "EQ", "NUMBER", "NEWLINE", "EOF"]);
    expect(types("# only a comment\n\n   ")).toEqual(["EOF"]);
  });

  test("normalizes CRLF to LF with identical spans", () => {
    const lf = "rule x:\n  gold += 1\nparam p = 0\n";
    expect(tokenize(lf.replace(/\n/g, "\r\n"))).toEqual(tokenize(lf));
  });

  test("multiple indentation levels and multiple dedents", () => {
    const source = "a\n  b\n    c\n      d\n  e\nf";
    expect(types(source)).toEqual([
      "IDENT", "NEWLINE", "INDENT", "IDENT", "NEWLINE", "INDENT", "IDENT", "NEWLINE",
      "INDENT", "IDENT", "NEWLINE", "DEDENT", "DEDENT", "IDENT", "NEWLINE",
      "DEDENT", "IDENT", "NEWLINE", "EOF",
    ]);
  });

  test("emits EOF newline then all remaining dedents", () => {
    const result = tokenize("a\n  b\n    c");
    expect(result.tokens.slice(-4).map(t => t.type)).toEqual(["NEWLINE", "DEDENT", "DEDENT", "EOF"]);
    expect(result.tokens.at(-1)?.span).toEqual({ line: 3, col: 6, endLine: 3, endCol: 6 });
  });

  test("does not emit extra newline for a trailing comment or blank", () => {
    expect(types("a\n  b\n  # ignore\n\n")).toEqual(["IDENT", "NEWLINE", "INDENT", "IDENT", "NEWLINE", "DEDENT", "EOF"]);
  });

  test("ignores newlines and indentation inside nested parentheses", () => {
    const result = tokenize("rule r:\n    gold += rand(\n  1,\n        max(\n  10, 20\n)\n    )\n    gold -= 1");
    expect(result.diagnostics).toEqual([]);
    expect(result.tokens.filter(t => ["NEWLINE", "INDENT", "DEDENT"].includes(t.type)).map(t => t.type))
      .toEqual(["NEWLINE", "INDENT", "NEWLINE", "NEWLINE", "DEDENT"]);
  });

  test("gives accurate exclusive spans for physical and implicit newlines", () => {
    const result = tokenize("resource g = 12.3\nparam p=1");
    expect(result.tokens.find(t => t.lexeme === "12.3")?.span).toEqual({ line: 1, col: 14, endLine: 1, endCol: 18 });
    expect(result.tokens.find(t => t.type === "NEWLINE")?.span).toEqual({ line: 1, col: 18, endLine: 2, endCol: 1 });
    expect(result.tokens.at(-2)?.span).toEqual({ line: 2, col: 10, endLine: 2, endCol: 10 });
  });

  test("E101 unknown character and recovery", () => {
    const result = tokenize("param a = @ 3\nparam b = 4");
    expect(result.diagnostics).toMatchObject([{ code: "E101", span: { line: 1, col: 11, endLine: 1, endCol: 12 } }]);
    expect(result.tokens.some(t => t.lexeme === "b")).toBe(true);
  });

  test("E102 tab indentation and inline tabs", () => {
    const result = tokenize("rule r:\n\tgold +=\t2");
    expect(result.diagnostics.map(d => [d.code, d.span.line, d.span.col])).toEqual([["E102", 2, 1], ["E102", 2, 9]]);
  });

  test("E103 inconsistent dedent reports exact whitespace", () => {
    const result = tokenize("a\n    b\n  c");
    expect(result.diagnostics).toMatchObject([{ code: "E103", span: { line: 3, col: 1, endLine: 3, endCol: 3 } }]);
  });

  test.each(["12.3.4", "12.", ".5", "9".repeat(400)])("E104 malformed numeric literal", literal => {
    const result = tokenize("param a = " + literal);
    expect(result.diagnostics).toMatchObject([{ code: "E104", span: { line: 1, col: 11, endCol: 11 + literal.length } }]);
    expect(result.tokens.some(t => t.type === "NUMBER")).toBe(false);
  });

  test("reports multiple lexical errors and always emits EOF", () => {
    const result = tokenize("a @\n\tb 1.2.3\n");
    expect(result.diagnostics.map(d => d.code)).toEqual(["E101", "E102", "E104"]);
    expect(result.tokens.at(-1)?.type).toBe("EOF");
  });
});
