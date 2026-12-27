import type { SimulationReport } from "@balans/core";
import { formatNumber } from "../chartMath.js";
import { tr } from "../locale.js";

export type Phase = "checking" | "ready" | "running" | "pass" | "fail" | "error" | "cancelled";

interface Props {
  phase: Phase;
  message: string;
  report: SimulationReport | null;
  durationMs: number | null;
  onJump(line: number, col: number): void;
}

export function AssertionsPanel({ phase, message, report, durationMs, onJump }: Props) {
  const config = report?.config;
  const focus = report?.assertions.find(assertion => !assertion.passed);
  const actual = focus?.metric === "bankrupt_rate" ? `${Number((focus.actual * 100).toFixed(3))}%` : focus ? String(Number(focus.actual.toPrecision(6))) : "";
  const target = focus?.metric === "bankrupt_rate" ? `${Number((focus.expected * 100).toFixed(3))}%` : focus ? String(focus.expected) : "";

  return (
    <section className="status-section" aria-labelledby="result-title">
      <div className="result-verdict">
        <div className="verdict-copy" role="status" aria-live="polite">
          <span data-state={phase} className={`status-marker status-${phase}`}>
            {phase === "running" ? <span className="status-spinner" aria-hidden="true" /> : <span className="status-dot" aria-hidden="true" />}
            {tr(phase.toUpperCase())}
          </span>
          <h2 id="result-title">{message}</h2>
        </div>
        {durationMs !== null && <span className="elapsed-time mono" title={tr("Measured locally from request to response")}>{Math.max(0, durationMs).toFixed(0)} ms</span>}
      </div>
      {focus && phase !== "running" && (
        <button type="button" className="failure-insight" onClick={() => onJump(focus.span.line, focus.span.col)}>
          <div className="insight-value"><span>{tr("Observed")}</span><strong className="mono">{actual}</strong></div>
          <div className="insight-copy"><strong>{focus.resource}.{focus.metric}</strong><span>{tr("Target")} {focus.operator} {target} <span className="insight-source">· {tr("View assertion")} L{focus.span.line} ↗</span></span></div>
        </button>
      )}
      {report && !focus && phase === "pass" && (
        <div className="pass-insight">
          <div className="insight-value"><span>{tr("Assertions")}</span><strong className="mono">{report.assertions.length}/{report.assertions.length}</strong></div>
          <div className="insight-copy"><strong>{tr("All checks passed")}</strong><span>{tr("Model respects its declared constraints.")}</span></div>
        </div>
      )}
      {config && (
        <dl className="run-metadata">
          <div><dt>{tr("Duration")}</dt><dd>{config.duration} {config.unit}</dd></div>
          <div><dt>{tr("Steps")}</dt><dd>{config.totalSteps.toLocaleString("en-US")}</dd></div>
          <div><dt>{tr("Runs")}</dt><dd>{config.runs.toLocaleString("en-US")}</dd></div>
          <div><dt>{tr("Seed")}</dt><dd>{config.seed}</dd></div>
        </dl>
      )}
    </section>
  );
}

export function AssertionList({ report, onJump }: { report: SimulationReport; onJump(line: number, col: number): void }) {
  const failed = report.assertions.filter(assertion => !assertion.passed).length;
  return (
    <section className="assertions-section assertion-detail" aria-labelledby="assertions-title">
          <div className="section-caption">
            <h3 id="assertions-title">{tr("Assertion checks")}</h3>
            <span>{report.assertions.length ? `${report.assertions.length - failed}/${report.assertions.length} ${tr("passed")}` : tr("No assertions defined")}</span>
          </div>
          {report.assertions.length > 0 && (
            <ul className="assertion-list">
              {report.assertions.map((assertion, index) => (
                <li key={`${assertion.span.line}-${index}`}>
                  <button type="button" className="assertion-row" onClick={() => onJump(assertion.span.line, assertion.span.col)}>
                    <span className={`assertion-state ${assertion.passed ? "text-pass" : "text-error"}`}>{tr(assertion.passed ? "✓ PASS" : "✕ FAIL")}</span>
                    <span className="assertion-expression"><code>{assertion.resource}.{assertion.metric} {assertion.operator} {assertion.expected}</code><span className="assertion-actual mono" title={String(assertion.actual)}>{tr("Actual:")} <strong>{formatNumber(assertion.actual) === String(assertion.actual) ? "" : "≈ "}{formatNumber(assertion.actual)}</strong></span></span>
                    <span className="assertion-jump mono">L{assertion.span.line} ↗</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
    </section>
  );
}
