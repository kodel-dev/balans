import type { SourceSpan } from "./span.js";

export const KEYWORDS = [
  "resource", "param", "faucet", "sink", "rule", "simulate", "assert",
  "min", "max", "every", "when", "runs", "seed", "and", "or", "not",
] as const;
export type Keyword = typeof KEYWORDS[number];
export const KEYWORD_LOOKUP: ReadonlySet<string> = new Set(KEYWORDS);

export const OPERATORS = {
  "+": "PLUS", "-": "MINUS", "*": "STAR", "/": "SLASH",
  "=": "EQ", "+=": "PLUS_EQ", "-=": "MINUS_EQ", "*=": "STAR_EQ", "/=": "SLASH_EQ",
  "==": "EQ_EQ", "!=": "BANG_EQ", "<": "LT", "<=": "LTE", ">": "GT", ">=": "GTE",
  ":": "COLON", ",": "COMMA", ".": "DOT", "(": "LPAREN", ")": "RPAREN",
} as const;
export type OperatorToken = typeof OPERATORS[keyof typeof OPERATORS];
export type TokenType = "KEYWORD" | "IDENT" | "NUMBER" | OperatorToken |
  "NEWLINE" | "INDENT" | "DEDENT" | "EOF";

export interface Token {
  type: TokenType;
  lexeme: string;
  span: SourceSpan;
}

export function isKeyword(value: string): value is Keyword {
  return KEYWORD_LOOKUP.has(value);
}
