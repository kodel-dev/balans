import type { ComparisonOperator } from "./ast.js";
import type { SourceSpan } from "./span.js";
import type { UnitFamily } from "./validator.js";

export interface ResourceSummary {
  initial: number;
  min: number;
  max: number;
  avg: number;
  p50: number;
  p95: number;
  bankruptRate: number;
}

export interface TimelinePoint {
  step: number;
  elapsed: number;
  avg: number;
  p50: number;
  p95: number;
}

export interface AssertionResult {
  resource: string;
  metric: string;
  operator: ComparisonOperator;
  expected: number;
  actual: number;
  passed: boolean;
  span: SourceSpan;
}

export interface SimulationConfig {
  duration: number;
  unit: string;
  unitFamily: UnitFamily;
  baseDuration: number;
  stepSize: number;
  totalSteps: number;
  runs: number;
  seed: number;
}

export interface SimulationReport {
  schemaVersion: "0.1.0";
  config: SimulationConfig;
  resources: Record<string, ResourceSummary>;
  assertions: AssertionResult[];
  assertionsPassed: boolean;
  timeline?: Record<string, TimelinePoint[]>;
}

export function buildReport(
  config: SimulationConfig,
  resources: Iterable<readonly [string, ResourceSummary]>,
  assertions: AssertionResult[],
  timeline?: Iterable<readonly [string, TimelinePoint[]]>,
): SimulationReport {
  return {
    schemaVersion: "0.1.0",
    config,
    resources: Object.fromEntries(resources),
    assertions,
    assertionsPassed: assertions.every(assertion => assertion.passed),
    ...(timeline === undefined ? {} : { timeline: Object.fromEntries(timeline) }),
  };
}

export function formatReportJson(report: SimulationReport, pretty = false): string {
  return JSON.stringify(report, null, pretty ? 2 : undefined);
}
