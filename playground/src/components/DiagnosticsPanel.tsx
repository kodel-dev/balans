import type { Diagnostic } from "@balans/core";

interface Props {
  diagnostics: readonly Diagnostic[];
  raw: string;
  checking: boolean;
  onJump(line: number, col: number): void;
}

export function DiagnosticsPanel({ diagnostics, raw, checking, onJump }: Props) {
  const errors = diagnostics.filter(issue => issue.severity === "error").length;
  const warnings = diagnostics.length - errors;

  return (
    <section className="diagnostics-panel panel" aria-labelledby="diagnostics-title">
      <header className="pane-heading">
        <h2 id="diagnostics-title">Diagnostics</h2>
        <span className="diagnostic-count mono"><span className={errors ? "text-error" : ""}>{errors} errors</span> / <span className={warnings ? "text-warning" : ""}>{warnings} warnings</span></span>
      </header>
      {checking && diagnostics.length === 0 ? <p className="diagnostic-empty">Checking source…</p> :
        diagnostics.length === 0 ? <p className="diagnostic-empty"><span className="text-pass">✓</span> No diagnostics.</p> :
          <ul className="diagnostic-list">
            {diagnostics.map((issue, index) => (
              <li key={`${issue.code}-${issue.span.line}-${issue.span.col}-${index}`}>
                <button type="button" className="diagnostic-item" onClick={() => onJump(issue.span.line, issue.span.col)}>
                  <div className="diagnostic-top">
                    <span className={`diagnostic-severity text-${issue.severity}`}>{issue.severity === "error" ? "ERROR" : "WARNING"}</span>
                    <code>{issue.code}</code>
                    <span className="diagnostic-location mono">{issue.span.line}:{issue.span.col} ↗</span>
                  </div>
                  <span className="diagnostic-message">{issue.message}</span>
                  {issue.hint && <span className="diagnostic-hint">{issue.hint}</span>}
                </button>
              </li>
            ))}
          </ul>}
      {raw && (
        <details className="raw-diagnostics">
          <summary>Formatted compiler output</summary>
          <pre>{raw}</pre>
        </details>
      )}
    </section>
  );
}
