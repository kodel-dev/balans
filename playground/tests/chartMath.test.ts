import { describe, expect, test } from "vitest";
import { areaPath, checkpointIndices, closestCheckpoint, formatElapsed, getYDomain, linePath, projectSeries, projectX, projectY } from "../src/chartMath.js";
import type { TimelinePoint } from "@balans/core";
import type { Plot } from "../src/chartMath.js";

const plot: Plot = { left: 50, top: 20, width: 200, height: 100 };
const timeline: TimelinePoint[] = [
  {step:1,elapsed:12,p50:5,avg:6,p95:8},
  {step:2,elapsed:24,p50:10,avg:11,p95:15},
  {step:3,elapsed:36,p50:15,avg:16,p95:20},
];

describe("axis math", () => {
  test.each([[1, 2, 10], [-100,-10,-50], [-5,0,8], [0,0], [30,30], [-20,-20], [5], [0], [-10]])("domain/ticks surround data and remain finite", (...values: number[]) => {
    const domain = getYDomain(values);
    expect(Number.isFinite(domain.min)).toBe(true);
    expect(Number.isFinite(domain.max)).toBe(true);
    expect(domain.max).toBeGreaterThan(domain.min);
    expect(domain.ticks.length).toBeGreaterThanOrEqual(2);
    expect(domain.ticks.every(Number.isFinite)).toBe(true);
    expect(domain.ticks).toEqual([...domain.ticks].sort((a,b)=>a-b));
    for (const value of values) {
      expect(domain.min).toBeLessThanOrEqual(value);
      expect(domain.max).toBeGreaterThanOrEqual(value);
    }
  });

  test("empty domain yields usable zero-to-one scale", () => {
    expect(getYDomain([])).toMatchObject({ min: 0, max: 1 });
  });

  test("extreme and flat values do not cause nonfinite chart coordinates", () => {
    const values = [-Number.MAX_VALUE, Number.MAX_VALUE];
    const domain = getYDomain(values);
    expect(domain.ticks.every(Number.isFinite)).toBe(true);
    expect(projectY(values[0] ?? 0,domain,plot)).toBeCloseTo(120);
    expect(projectY(values[1] ?? 0,domain,plot)).toBeCloseTo(20);
    const flat = getYDomain([Number.MAX_VALUE, Number.MAX_VALUE]);
    expect(flat.ticks.every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(projectY(Number.MAX_VALUE,flat,plot))).toBe(true);
  });

  test("projects edge and midpoint coordinates, including single-point x", () => {
    expect(projectX(0,0,40,plot)).toBe(50);
    expect(projectX(20,0,40,plot)).toBe(150);
    expect(projectX(40,0,40,plot)).toBe(250);
    expect(projectX(7,7,7,plot)).toBe(150);
    expect(projectY(-10,{min:-10,max:10},plot)).toBe(120);
    expect(projectY(0,{min:-10,max:10},plot)).toBe(70);
    expect(projectY(10,{min:-10,max:10},plot)).toBe(20);
  });

  test("series and line path are in sample order", () => {
    const domain = {min:0,max:20,ticks:[0,10,20]};
    const points = projectSeries(timeline,"p50",domain,plot);
    expect(points).toEqual([{x:50,y:95},{x:150,y:70},{x:250,y:45}]);
    expect(linePath(points)).toBe("M50 95 L150 70 L250 45");
    expect(linePath([])).toBe("");
    expect(linePath([{x:5,y:10}])).toBe("M5 10");
  });

  test("area path traverses upper series then reversed lower series", () => {
    expect(areaPath([{x:0,y:1},{x:10,y:2}], [{x:0,y:5},{x:10,y:6}])).toBe("M0 1 L10 2 L10 6 L0 5 Z");
    expect(areaPath([],[])).toBe("");
    expect(areaPath([{x:0,y:1}],[])).toBe("");
    expect(areaPath([{x:1,y:2}],[{x:1,y:3}])).toBe("M1 2 L1 3 Z");
  });

  test("x checkpoints cover start/end and avoid duplicate ticks", () => {
    expect(checkpointIndices(0,4)).toEqual([]);
    expect(checkpointIndices(1,4)).toEqual([0]);
    expect(checkpointIndices(3,5)).toEqual([0,1,2]);
    expect(checkpointIndices(100,5)).toEqual([0,25,50,74,99]);
    expect(closestCheckpoint(timeline,0)).toBe(0);
    expect(closestCheckpoint(timeline,.49)).toBe(1);
    expect(closestCheckpoint(timeline,1)).toBe(2);
    expect(closestCheckpoint(timeline,-1)).toBe(0);
    expect(closestCheckpoint([timeline[0]!],.5)).toBe(0);
  });

  test.each([[12,"calendar","Hour 12"],[24,"calendar","Day 1"],[360,"calendar","Day 15"],[30,"tick","Tick 30"]] as const)("formats elapsed %s %s", (elapsed,family,display) => {
    expect(formatElapsed(elapsed,family)).toBe(display);
  });
});
