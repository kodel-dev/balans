import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import type { SimulationReport } from "@balans/core";
import { areaPath, checkpointIndices, closestCheckpoint, formatElapsed, formatNumber, getYDomain, linePath, projectSeries, projectX, projectY } from "../chartMath.js";
import type { Plot, SeriesKey } from "../chartMath.js";
import { getLanguage, timeLabel, tr } from "../locale.js";

interface Props {
  report: SimulationReport;
  selected: string;
  onSelect(resource: string): void;
}

const series = [
  { key: "p50", label: "Median", color: "#56b6f7" },
  { key: "avg", label: "Mean", color: "#4ade80" },
  { key: "p95", label: "95th pct.", color: "#f5b951" },
] as const;

export function TimelineChart({ report, selected, onSelect }: Props) {
  const wrapper = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(600);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const ids = useId();
  const names = Object.keys(report.resources);
  const points = report.timeline?.[selected] ?? [];
  const activeIndex = Math.min(points.length - 1, selectedIndex ?? Math.max(0, points.length - 1));
  const current = points[activeIndex];
  const viewHeight = 264;
  const withAxes = Math.max(width, 280);

  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => {
      const next = entries[0]?.contentRect.width;
      if (next !== undefined && next > 0) setWidth(Math.round(next));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const domain = getYDomain(points.flatMap(point => [point.p50, point.avg, point.p95]), 5);
  const axisWidth = Math.min(94, Math.max(56, ...domain.ticks.map(value => formatNumber(value).length * 6.5 + 12)));
  const plot: Plot = { left: axisWidth, top: 16, width: withAxes - axisWidth - 16, height: viewHeight - 57 };
  const paths = Object.fromEntries(series.map(item => [item.key, projectSeries(points, item.key, domain, plot)])) as Record<SeriesKey, ReturnType<typeof projectSeries>>;
  const start = points[0]?.elapsed ?? 0, end = points.at(-1)?.elapsed ?? start;
  const indices = checkpointIndices(points.length, width < 430 ? 3 : 5);
  const activeX = current ? projectX(current.elapsed, start, end, plot) : plot.left;

  function pointAt(event: PointerEvent<SVGRectElement>): void {
    const element = svg.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    if (!rect.width) return;
    const x = (event.clientX - rect.left) * withAxes / rect.width;
    setSelectedIndex(closestCheckpoint(points, (x - plot.left) / plot.width));
  }

  function keyDown(event: KeyboardEvent<SVGRectElement>): void {
    const index = activeIndex < 0 ? 0 : activeIndex;
    if (event.key === "ArrowLeft") { event.preventDefault(); setSelectedIndex(Math.max(0, index - 1)); }
    else if (event.key === "ArrowRight") { event.preventDefault(); setSelectedIndex(Math.min(points.length - 1, index + 1)); }
    else if (event.key === "Home") { event.preventDefault(); setSelectedIndex(0); }
    else if (event.key === "End") { event.preventDefault(); setSelectedIndex(points.length - 1); }
  }

  return (
    <section className="timeline-section" aria-labelledby="timeline-title">
      <div className="section-caption">
        <h3 id="timeline-title">{tr("Simulation timeline")}</h3>
        <span>{tr("Across all runs")} · {points.length} {tr("samples")}</span>
      </div>
      {names.length > 1 && (
        <div className="resource-selector" role="group" aria-label={tr("Chart resource")}>
          {names.map(name => <button key={name} type="button" aria-pressed={selected === name} onClick={() => { setSelectedIndex(null); onSelect(name); }}>{name}</button>)}
        </div>
      )}
      <div ref={wrapper} className="chart-area">
        {points.length === 0 ? <div className="chart-empty">{tr("No timeline samples available.")}</div> :
        <>
          <svg ref={svg} className="timeline-svg" viewBox={`0 0 ${withAxes} ${viewHeight}`} role="group" aria-label={getLanguage() === "id" ? `Timeline ${selected} dari ${report.config.runs} run` : `Timeline of ${selected} across ${report.config.runs} runs`} aria-labelledby={`${ids}-title ${ids}-description`}>
            <title id={`${ids}-title`}>{selected} {getLanguage() === "id" ? "selama simulasi" : "over elapsed time"}</title>
            <desc id={`${ids}-description`}>{tr("Median, mean and 95th percentile. Focus the plot and use arrow keys to explore checkpoints.")}</desc>
            {domain.ticks.map(tick => {
              const y = projectY(tick, domain, plot);
              return <g key={tick}><line x1={plot.left} x2={plot.left + plot.width} y1={y} y2={y} className="chart-grid" /><text x={plot.left - 9} y={y + 4} textAnchor="end" className="chart-axis">{formatNumber(tick)}</text></g>;
            })}
            {indices.map(index => {
              const point = points[index];
              if (!point) return null;
              const x = projectX(point.elapsed, start, end, plot);
              return <g key={point.step}><line x1={x} x2={x} y1={plot.top + plot.height} y2={plot.top + plot.height + 5} className="chart-grid" /><text x={x} y={plot.top + plot.height + 22} textAnchor={index === 0 && points.length > 1 ? "start" : index === points.length - 1 && points.length > 1 ? "end" : "middle"} className="chart-axis">{timeLabel(formatElapsed(point.elapsed, report.config.unitFamily))}</text></g>;
            })}
            <path key={selected+"-band"} className="timeline-band" d={areaPath(paths.p95, paths.p50)} fill="#56b6f7" opacity=".12" />
            {series.map(item => <path className="timeline-line" pathLength="1" key={selected+item.key} d={linePath(paths[item.key])} fill="none" stroke={item.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
            {current && (
              <g pointerEvents="none">
                <line x1={activeX} x2={activeX} y1={plot.top} y2={plot.top + plot.height} stroke="#a2b1c2" strokeDasharray="3 4" opacity=".75" />
                {series.map(item => <circle key={item.key} cx={activeX} cy={projectY(current[item.key], domain, plot)} r="3.9" fill={item.color} stroke="#151c26" strokeWidth="1.2" />)}
              </g>
            )}
            <rect tabIndex={0} className="chart-hit" x={plot.left} y={plot.top} width={plot.width} height={plot.height} fill="transparent" role="slider" aria-label={tr("Timeline checkpoint")} aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={activeIndex + 1} aria-valuetext={current ? `${timeLabel(formatElapsed(current.elapsed, report.config.unitFamily))}, ${tr("Step")} ${current.step}` : ""} onKeyDown={keyDown} onPointerMove={pointAt} onPointerDown={event => { event.preventDefault(); pointAt(event); }} />
          </svg>
          {current && (
            <div className="chart-inspector" aria-label={tr("Selected checkpoint")}>
              <div className="checkpoint-label"><strong>{timeLabel(formatElapsed(current.elapsed, report.config.unitFamily))}</strong><span className="mono">{tr("Step")} {current.step} / {tr("elapsed")} {current.elapsed} {report.config.unitFamily === "calendar" ? "h" : "ticks"}</span></div>
              <div className="series-values">
                {series.map(item => <div key={item.key}><span className="series-label" style={{color:item.color}}><span aria-hidden="true" className="series-swatch" />{tr(item.label)}</span><strong className="mono" title={String(current[item.key])}>{formatNumber(current[item.key])}</strong></div>)}
              </div>
            </div>
          )}
        </>}
      </div>
    </section>
  );
}
