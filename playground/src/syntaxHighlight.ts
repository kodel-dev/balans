import { tokenize } from "@balans/core";

export type SyntaxKind = "plain" | "keyword" | "number" | "function" | "operator" | "comment";
export interface SyntaxFragment { text: string; kind: SyntaxKind }

/** Use the actual language lexer for visible lines; keep every original character. */
export function highlightLine(line: string): SyntaxFragment[] {
  if (line.length > 16_384) return [{ text: line, kind: "plain" }];
  const commentAt = line.indexOf("#");
  const code = commentAt < 0 ? line : line.slice(0, commentAt);
  const fragments: SyntaxFragment[] = [];
  let cursor = 0;
  for (const token of tokenize(code).tokens) {
    if (["INDENT", "DEDENT", "NEWLINE", "EOF"].includes(token.type)) continue;
    const start = token.span.col - 1;
    const end = token.span.endCol - 1;
    if (start < cursor || end <= start || end > code.length) continue;
    if (start > cursor) fragments.push({ text: code.slice(cursor, start), kind: "plain" });
    const callable = (token.type === "IDENT" || token.type === "KEYWORD") && /^\s*\(/.test(code.slice(end));
    const kind: SyntaxKind = callable ? "function" : token.type === "KEYWORD" ? "keyword" :
      token.type === "NUMBER" ? "number" : token.type === "IDENT" ? "plain" : "operator";
    fragments.push({ text: code.slice(start, end), kind });
    cursor = end;
  }
  if (cursor < code.length) fragments.push({ text: code.slice(cursor), kind: "plain" });
  if (commentAt >= 0) fragments.push({ text: line.slice(commentAt), kind: "comment" });
  return fragments;
}
