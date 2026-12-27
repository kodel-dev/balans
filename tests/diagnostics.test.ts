import { describe, expect, test } from "vitest";
import { formatDiagnostics, parse, tokenize } from "../src/index.js";
import type { Diagnostic } from "../src/index.js";

describe("formatDiagnostics", () => {
  test("formats exact source and caret with a helpful hint", () => {
    const source = "resource gold = 10\nparam fee = 12.3.4";
    const result = tokenize(source);
    expect(formatDiagnostics(source, result.diagnostics)).toBe([
      "error[E104] 2:13: Malformed number literal: 12.3.4.",
      "  |",
      "2 | param fee = 12.3.4",
      "  |             ^^^^^^",
      "hint: Use a finite integer or decimal such as 12 or 12.3.",
    ].join("\n"));
  });

  test("caret on EOF with zero-width span", () => {
    const source = "param x =";
    const result = parse(source);
    expect(formatDiagnostics(source, result.diagnostics)).toContain("1 | param x =\n  |          ^");
  });

  test("tab caret aligned to expanded source, with CRLF normalization", () => {
    const source = "rule r:\r\n\tx += 1";
    const result = tokenize(source);
    expect(formatDiagnostics(source, result.diagnostics)).toContain("2 |     x += 1\n  | ^^^^");
  });

  test("multiline range underlines first line and leaves terminal controls inert", () => {
    const source = "hello\x1bworld\nnext";
    const diagnostics: Diagnostic[] = [{ code: "E201", severity: "error", message: "Invalid", span: { line: 1, col: 2, endLine: 2, endCol: 2 } }];
    const formatted = formatDiagnostics(source, diagnostics);
    expect(formatted).toContain("1 | hello�world");
    expect(formatted).not.toContain("\x1b");
    expect(formatted).toContain("  |  ^^^^^^^^^^");
  });

  test("joins errors with a blank line, preserves warning severity", () => {
    const warning: Diagnostic = { code: "W001", severity: "warning", message: "Test warning", span: { line: 1, col: 1, endLine: 1, endCol: 2 } };
    expect(formatDiagnostics("x", [warning, warning])).toContain("\n\nwarning[W001]");
    expect(formatDiagnostics("", [])).toBe("");
  });
});
