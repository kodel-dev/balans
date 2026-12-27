import { describe, expect, test } from "vitest";
import { executeWorkerRequest } from "../src/worker/engine.js";
import { presets } from "../src/presets.js";
import type { WorkerRequest } from "../src/worker/protocol.js";

describe("playground worker engine", () => {
  test.each(presets)("checks canonical $name preset", preset => {
    const result = executeWorkerRequest({ type: "check", requestId: 1, source: preset.source });
    expect(result).toMatchObject({ type: "result", requestType: "check", requestId: 1, ok: true, diagnostics: [], formattedDiagnostics: "", report: null, json: null });
  });

  test("RPG Shop returns complete failing report and 60 timeline checkpoints", () => {
    const result = executeWorkerRequest({ type: "run", requestId: 7, source: presets[0].source, maxWorkBudget: 100_000 });
    expect(result).toMatchObject({ type: "result", requestId: 7, requestType: "run", ok: false, diagnostics: [] });
    expect(result.report?.resources.gold?.bankruptRate).toBe(.492);
    expect(result.report?.assertions.map(item => item.passed)).toEqual([false, true, true]);
    expect(result.report?.timeline?.gold).toHaveLength(60);
    expect(result.report?.timeline?.shop_level).toHaveLength(60);
    expect(result.report?.timeline?.gold?.at(-1)?.avg).toBe(result.report?.resources.gold?.avg);
  });

  test.each([presets[1], presets[2]])("$name passes all assertions with checkpoints", preset => {
    const result = executeWorkerRequest({ type: "run", requestId: 2, source: preset.source, maxWorkBudget: 100_000 });
    expect(result).toMatchObject({ type: "result", ok: true, diagnostics: [], requestType: "run" });
    expect(result.report?.assertionsPassed).toBe(true);
    expect(result.report?.timeline).toBeDefined();
    for (const points of Object.values(result.report?.timeline ?? {})) {
      expect(points.length).toBe(result.report?.config.totalSteps);
      expect(points.at(-1)?.elapsed).toBe(result.report?.config.baseDuration);
    }
    expect(JSON.parse(result.json ?? "")).toEqual(result.report);
  });

  test("report JSON is deterministic and has no client duration or worker identifiers", () => {
    const request: WorkerRequest = { type: "run", source: presets[0].source, requestId: 10, maxWorkBudget: 100_000 };
    const a = executeWorkerRequest(request);
    const b = executeWorkerRequest({ ...request, requestId: 11 });
    expect(a.json).toBe(b.json);
    expect(a.json).toBe(JSON.stringify(a.report, null, 2));
    expect(a.report).not.toHaveProperty("requestId");
    expect(a.report).not.toHaveProperty("durationMs");
  });

  test("work-budget failure is structured, without report or JSON", () => {
    const result = executeWorkerRequest({ type: "run", requestId: 8, source: presets[0].source, maxWorkBudget: 10 });
    expect(result).toMatchObject({ type: "error", requestId: 8, ok: false, report: null, json: null });
    expect(result.diagnostics.find(item => item.code === "E402")?.span.line).toBe(18);
    expect(result.formattedDiagnostics).toContain("error[E402]");
  });

  test.each([
    ["resource gold = @", "E101", 1, 17],
    ["resource gold = 1\nrule r:\n  gold += missing", "E302", 3, 11],
  ] as const)("syntax/semantic failure has precise diagnostic and text: %s", (source, code, line, col) => {
    const result = executeWorkerRequest({ type: "check", requestId: 9, source });
    expect(result.ok).toBe(false);
    expect(result.report).toBeNull();
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code, span: expect.objectContaining({ line, col }) }));
    expect(result.formattedDiagnostics).toContain(`error[${code}] ${line}:${col}`);
    expect(result.formattedDiagnostics).toContain("^");
    const execution = executeWorkerRequest({ type: "run", requestId: 10, source, maxWorkBudget: 100_000 });
    expect(execution.type).toBe("error");
    expect(execution.report).toBeNull();
  });

  test("warning-only worker run passes and retains formatted warnings", () => {
    const result = executeWorkerRequest({ type: "run", requestId: 5, source: "param unused = 1\nresource gold = 2\nsimulate 1 tick", maxWorkBudget: 100 });
    expect(result.ok).toBe(true);
    expect(result.diagnostics[0]?.code).toBe("W301");
    expect(result.formattedDiagnostics).toContain("warning[W301]");
  });

  test("unexpected malformed request yields safe error rather than throwing", () => {
    const result = executeWorkerRequest({ type: "check", requestId: 12, source: null as unknown as string });
    expect(result.type).toBe("error");
    expect(result.report).toBeNull();
  });

  test("browser source imports no Node builtins or core CLI modules", () => {
    const files = import.meta.glob("../src/**/*.{ts,tsx}", { eager: true, query: "?raw", import: "default" }) as Record<string,string>;
    expect(Object.keys(files).length).toBeGreaterThan(12);
    for (const [path, source] of Object.entries(files)) {
      expect(source, path).not.toMatch(/(?:from\s*|import\s*\(\s*|import\s*|require\s*\(\s*)["'](?:node:|fs(?:\/|["'])|path(?:\/|["'])|child_process(?:\/|["'])|process(?:\/|["'])|os(?:\/|["'])|crypto(?:\/|["']))/);
      expect(source, path).not.toMatch(/(?:from|import)\s+["'][^"']*\/cli(?:\.ts|\.js)?["']/);
    }
  });
});
