import { describe, expect, test } from "vitest";
import { decodeShareHash, encodeShareHash, MAX_SHARE_BYTES } from "../src/share.js";

describe("URL hash sharing", () => {
  test.each(["resource gold = 1\nsimulate 1 tick", "Halo 🎮 • 時間 こんにちは è é", "", "\uFEFFresource a = 1"])("round trips UTF-8", source => {
    const hash = encodeShareHash(source);
    expect(hash).not.toBeNull();
    expect(hash).toMatch(/^#code=[A-Za-z0-9_-]*$/);
    expect(decodeShareHash(hash ?? "")).toEqual({ kind: "valid", source });
  });

  test.each(["", "#"])("missing hash has safe default signal", hash => {
    expect(decodeShareHash(hash)).toEqual({ kind: "missing" });
  });

  test.each(["#random", "#code=!", "#code=abc=", "#code=A", "#code=AB", "#code=_w", "#code=%2F", "#code=YWJj#extra"])("rejects malformed/invalid UTF-8 hash", hash => {
    expect(decodeShareHash(hash)).toEqual({ kind: "invalid" });
  });

  test("accepts limit and rejects oversize on both encode and decode", () => {
    const limit = "a".repeat(MAX_SHARE_BYTES);
    expect(decodeShareHash(encodeShareHash(limit) ?? "")).toEqual({ kind: "valid", source: limit });
    expect(encodeShareHash(limit + "a")).toBeNull();
    expect(encodeShareHash("🔥".repeat(MAX_SHARE_BYTES / 4 + 1))).toBeNull();
    expect(decodeShareHash("#code=" + "A".repeat(Math.ceil(MAX_SHARE_BYTES * 4 / 3) + 4))).toEqual({ kind: "invalid" });
  });

  test("noncanonical padding bits are refused", () => {
    expect(decodeShareHash("#code=Zg")).toEqual({ kind: "valid", source: "f" });
    expect(decodeShareHash("#code=Zh")).toEqual({ kind: "invalid" });
  });
});
