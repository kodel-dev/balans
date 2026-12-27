import { normalizeSource } from "./span.js";
import type { SourceSpan } from "./span.js";

export interface Diagnostic {
  code: string;
  severity: "error" | "warning";
  message: string;
  span: SourceSpan;
  hint?: string;
}

function displayText(text: string): string {
  return text.replace(/\t/g, "    ").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "\uFFFD");
}

export function formatDiagnostics(source: string, diagnostics: readonly Diagnostic[]): string {
  const lines = normalizeSource(source).split("\n");
  return diagnostics.map(diagnostic => {
    const { span: location } = diagnostic;
    const original = lines[location.line - 1] ?? "";
    const prefix = displayText(original.slice(0, Math.max(0, location.col - 1)));
    const end = location.endLine === location.line ? location.endCol - 1 : original.length;
    const marked = displayText(original.slice(Math.max(0, location.col - 1), Math.max(location.col - 1, end)));
    const number = String(location.line);
    const gutter = " ".repeat(number.length);
    const caret = " ".repeat(prefix.length) + "^".repeat(Math.max(1, marked.length));
    const notice = [
      `${diagnostic.severity}[${diagnostic.code}] ${location.line}:${location.col}: ${diagnostic.message}`,
      `${gutter} |`,
      `${number} | ${displayText(original)}`,
      `${gutter} | ${caret}`,
    ];
    if (diagnostic.hint) notice.push(`hint: ${diagnostic.hint}`);
    return notice.join("\n");
  }).join("\n\n");
}
