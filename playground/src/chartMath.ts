import type { TimelinePoint, UnitFamily } from "@balans/core";

export interface Domain { min: number; max: number; ticks: number[] }
export interface Plot { left: number; top: number; width: number; height: number }
export interface Coordinate { x: number; y: number }
export type SeriesKey = "p50" | "avg" | "p95";

function normalize(value: number): number { return value === 0 ? 0 : value; }

function linearTicks(min: number, max: number, count: number): number[] {
  return [...new Set(Array.from({ length: count }, (_, i) => {
    const ratio = i / (count - 1);
    return normalize(min * (1 - ratio) + max * ratio);
  }))];
}

export function getYDomain(values: readonly number[], target = 5): Domain {
  let min = Infinity, max = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const count = Math.max(2, Math.min(8, Math.round(target)));
  if (min === Infinity) return { min: 0, max: 1, ticks: linearTicks(0, 1, count) };
  if (min === max) {
    const pad = min === 0 ? 1 : Math.max(Math.abs(min) * 0.1, Number.MIN_VALUE);
    const low = min - pad, high = max + pad;
    if (Number.isFinite(low)) min = low;
    if (Number.isFinite(high)) max = high;
  }
  const interval = (max - min) / (count - 1);
  const power = 10 ** Math.floor(Math.log10(interval));
  if (interval > 0 && Number.isFinite(interval) && power > 0 && Number.isFinite(power)) {
    const unit = interval / power;
    const step = (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power;
    const bottom = Math.floor(min / step) * step;
    const top = Math.ceil(max / step) * step;
    const size = Math.round((top - bottom) / step) + 1;
    if (Number.isFinite(bottom) && Number.isFinite(top) && top > bottom && size >= 2 && size <= 12) {
      const ticks = Array.from({ length: size }, (_, i) => normalize(Number((bottom + i * step).toPrecision(14))));
      if (ticks.every(Number.isFinite)) return { min: bottom, max: top, ticks };
    }
  }
  if (min === max) { min = min === 0 ? -1 : min * 0.9; max = max === 0 ? 1 : max; }
  return { min, max, ticks: linearTicks(min, max, count) };
}

function fraction(value: number, min: number, max: number): number {
  if (min === max) return 0.5;
  const range = max - min;
  if (Number.isFinite(range)) return (value - min) / range;
  const scale = Math.max(Math.abs(min), Math.abs(max));
  return (value / scale - min / scale) / (max / scale - min / scale);
}

export function projectX(elapsed: number, start: number, end: number, plot: Plot): number {
  return plot.left + fraction(elapsed, start, end) * plot.width;
}

export function projectY(value: number, domain: Pick<Domain,"min"|"max">, plot: Plot): number {
  return plot.top + (1 - fraction(value, domain.min, domain.max)) * plot.height;
}

export function projectSeries(points: readonly TimelinePoint[], series: SeriesKey, domain: Domain, plot: Plot): Coordinate[] {
  const start = points[0]?.elapsed ?? 0;
  const end = points[points.length - 1]?.elapsed ?? start;
  return points.map(point => ({
    x: projectX(point.elapsed, start, end, plot),
    y: projectY(point[series], domain, plot),
  }));
}

function coordinate(point: Coordinate): string {
  return `${Number(point.x.toFixed(3))} ${Number(point.y.toFixed(3))}`;
}

export function linePath(points: readonly Coordinate[]): string {
  return points.map((point, index) => `${index === 0 ? "M" : "L"}${coordinate(point)}`).join(" ");
}

export function areaPath(upper: readonly Coordinate[], lower: readonly Coordinate[]): string {
  if (upper.length === 0 || lower.length === 0 || upper.length !== lower.length) return "";
  return linePath(upper) + " " + [...lower].reverse().map(point => "L" + coordinate(point)).join(" ") + " Z";
}

export function checkpointIndices(length: number, maxTicks: number): number[] {
  if (length < 1) return [];
  const count = Math.min(length, Math.max(2, Math.floor(maxTicks)));
  if (count === 1) return [0];
  return Array.from({ length: count }, (_, i) => Math.round(i * (length - 1) / (count - 1)));
}

export function closestCheckpoint(points: readonly TimelinePoint[], fractionOfPlot: number): number {
  if (points.length <= 1) return 0;
  const start = points[0]?.elapsed ?? 0, end = points[points.length - 1]?.elapsed ?? start;
  const position = start + (end - start) * Math.max(0, Math.min(1, fractionOfPlot));
  let best = 0;
  for (let i = 1; i < points.length; i++) {
    if (Math.abs((points[i]?.elapsed ?? start) - position) < Math.abs((points[best]?.elapsed ?? start) - position)) best = i;
  }
  return best;
}

export function formatElapsed(elapsed: number, family: UnitFamily): string {
  if (family === "tick") return `Tick ${elapsed}`;
  return elapsed > 0 && elapsed % 24 === 0 ? `Day ${elapsed / 24}` : `Hour ${elapsed}`;
}

export function formatNumber(value: number): string {
  const magnitude = Math.abs(value);
  if (magnitude >= 1e7 || (magnitude > 0 && magnitude < 0.001)) return value.toExponential(2);
  return String(Number(value.toFixed(3)));
}
