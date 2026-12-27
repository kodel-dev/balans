import type { Diagnostic } from "./diagnostics.js";
import { normalizeSource, span } from "./span.js";
import type { SourceSpan } from "./span.js";
import { isKeyword, OPERATORS } from "./tokens.js";
import type { Token, TokenType } from "./tokens.js";

export interface TokenizeResult {
  tokens: Token[];
  diagnostics: Diagnostic[];
}

const identifierStart = /[a-zA-Z_]/;
const identifierPart = /[a-zA-Z0-9_]/;
const digit = /[0-9]/;

function operator(text: string): TokenType | undefined {
  return Object.hasOwn(OPERATORS, text) ? OPERATORS[text as keyof typeof OPERATORS] : undefined;
}

export function tokenize(source: string): TokenizeResult {
  const lines = normalizeSource(source).split("\n");
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  const indents = [0];
  let parens = 0;
  let pendingLine = false;

  function emit(type: TokenType, lexeme: string, location: SourceSpan): void {
    tokens.push({ type, lexeme, span: location });
  }

  function error(code: string, message: string, location: SourceSpan, hint?: string): void {
    diagnostics.push({ code, severity: "error", message, span: location, ...(hint === undefined ? {} : { hint }) });
  }

  for (const [index, line] of lines.entries()) {
    const row = index + 1;
    let i = 0;
    const range = (start: number, end: number) => span(row, start + 1, row, end + 1);

    while (i < line.length && (line[i] === " " || line[i] === "\t")) {
      if (line[i] === "\t") {
        error("E102", "Tab indentation not allowed (use spaces).", range(i, i + 1), "Replace tabs with spaces.");
      }
      i++;
    }

    if (i === line.length || line[i] === "#") continue;

    if (parens === 0) {
      const top = indents[indents.length - 1] ?? 0;
      if (i > top) {
        indents.push(i);
        emit("INDENT", line.slice(0, i), range(0, i));
      } else if (i < top) {
        while (indents.length > 1 && i < (indents[indents.length - 1] ?? 0)) {
          indents.pop();
          emit("DEDENT", "", range(i, i));
        }
        if (i !== indents[indents.length - 1]) {
          error("E103", "Inconsistent dedent level.", range(0, i), "Align with an earlier indentation level.");
        }
      }
    }

    pendingLine = true;
    while (i < line.length) {
      const start = i;
      const ch = line[i] ?? "";
      if (ch === "#") break;
      if (ch === " ") { i++; continue; }
      if (ch === "\t") {
        error("E102", "Tab indentation not allowed (use spaces).", range(i, i + 1), "Replace tabs with spaces.");
        i++;
        continue;
      }
      if (identifierStart.test(ch)) {
        i++;
        while (i < line.length && identifierPart.test(line[i] ?? "")) i++;
        const lexeme = line.slice(start, i);
        emit(isKeyword(lexeme) ? "KEYWORD" : "IDENT", lexeme, range(start, i));
        continue;
      }
      if (digit.test(ch) || (ch === "." && digit.test(line[i + 1] ?? ""))) {
        i++;
        while (i < line.length && (digit.test(line[i] ?? "") || line[i] === ".")) i++;
        const lexeme = line.slice(start, i);
        if (!/^[0-9]+(?:\.[0-9]+)?$/.test(lexeme) || !Number.isFinite(Number(lexeme))) {
          error("E104", `Malformed number literal: ${lexeme}.`, range(start, i), "Use a finite integer or decimal such as 12 or 12.3.");
        } else {
          emit("NUMBER", lexeme, range(start, i));
        }
        continue;
      }

      const pair = line.slice(i, i + 2);
      const two = pair.length === 2 ? operator(pair) : undefined;
      const one = operator(ch);
      const type = two ?? one;
      if (type) {
        i += two ? 2 : 1;
        emit(type, line.slice(start, i), range(start, i));
        if (type === "LPAREN") parens++;
        if (type === "RPAREN") parens = Math.max(0, parens - 1);
        continue;
      }

      const unknown = String.fromCodePoint(line.codePointAt(i) ?? 0);
      i += unknown.length;
      error("E101", `Unexpected character ${JSON.stringify(unknown)}.`, range(start, i));
    }

    if (parens === 0) {
      const physical = index < lines.length - 1;
      emit("NEWLINE", physical ? "\n" : "", physical
        ? span(row, line.length + 1, row + 1, 1)
        : range(line.length, line.length));
      pendingLine = false;
    }
  }

  const eof = span(lines.length, (lines[lines.length - 1]?.length ?? 0) + 1);
  if (pendingLine) emit("NEWLINE", "", eof);
  while (indents.length > 1) {
    indents.pop();
    emit("DEDENT", "", eof);
  }
  emit("EOF", "", eof);
  return { tokens, diagnostics };
}
