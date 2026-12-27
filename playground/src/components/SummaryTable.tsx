import type { SimulationReport } from "@balans/core";
import { formatNumber } from "../chartMath.js";
import { tr } from "../locale.js";

interface Props {
  report: SimulationReport;
  selected: string;
  onSelect(resource: string): void;
}

const labels = ["Resource", "Init", "Min", "p50", "Avg", "p95", "Max", "Bankrupt"] as const;

export function SummaryTable({ report, selected, onSelect }: Props) {
  return (
    <section className="summary-section" aria-labelledby="summary-title">
      <div className="section-caption">
        <h3 id="summary-title">{tr("Terminal summary")}</h3>
        <span>{tr("Across")} {report.config.runs.toLocaleString("en-US")} {tr("runs")}</span>
      </div>
      <div className="resource-table-wrap">
        <table className="resource-table">
          <thead><tr>{labels.map(label => <th key={label} scope="col">{tr(label)}</th>)}</tr></thead>
          <tbody>
            {Object.entries(report.resources).map(([name, summary]) => {
              const values = [summary.initial, summary.min, summary.p50, summary.avg, summary.p95, summary.max];
              return (
                <tr key={name} className={selected === name ? "selected-resource" : ""} onClick={() => onSelect(name)}>
                  <th scope="row">
                    <button type="button" aria-pressed={selected === name} className="resource-name" onClick={event => { event.stopPropagation(); onSelect(name); }}>{name}</button>
                  </th>
                  {values.map((value, index) => <td key={labels[index + 1]} data-label={tr(labels[index + 1] ?? "")} title={String(value)}>{formatNumber(value)}</td>)}
                  <td data-label={tr("Bankrupt")} className={summary.bankruptRate > 0 ? "bankrupt-value" : ""} title={String(summary.bankruptRate)}>{formatNumber(summary.bankruptRate * 100)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {Object.keys(report.resources).length === 0 && <p className="empty-small">{tr("No resources in this economy.")}</p>}
      <p className="table-note">{tr("Bankrupt measures runs that reached ≤ 0 at an end-of-step. For counters, zero can be normal.")}</p>
    </section>
  );
}
