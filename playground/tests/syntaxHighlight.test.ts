import { describe, expect, test } from "vitest";
import { highlightLine } from "../src/syntaxHighlight.js";

describe("editor syntax presentation", () => {
  test.each(["resource gold = 100 min 0", "    gold += rand(0, 20) # bonus 🎮", "rule r when not chance(0.15):", "    # café", "bad @ 12.3.4", "\tresource gold = 1", "", "assert gold.bankrupt_rate <= 0.05"])("preserves exact source: %s", line => {
    expect(highlightLine(line).map(token => token.text).join("")).toBe(line);
  });
  test("uses lexer keywords and numbers, separates calls and comments", () => {
    const parts = highlightLine("  faucet f: +rand(1, 2) gold every 1 day # comment");
    expect(parts.find(part => part.text === "faucet")?.kind).toBe("keyword");
    expect(parts.find(part => part.text === "rand")?.kind).toBe("function");
    expect(parts.find(part => part.text === "1")?.kind).toBe("number");
    expect(parts.at(-1)).toEqual({ text: "# comment", kind: "comment" });
  });
  test("preserves large lines without allocating many spans", () => {
    const line = "resource ".repeat(3000);
    expect(highlightLine(line)).toEqual([{text:line,kind:"plain"}]);
  });
});
