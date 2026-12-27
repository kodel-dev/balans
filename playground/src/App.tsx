import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Diagnostic, SimulationReport } from "@balans/core";
import { WorkerClient } from "./worker/client.js";
import { presets, presetFor } from "./presets.js";
import type { SelectedPreset } from "./presets.js";
import { decodeShareHash, encodeShareHash } from "./share.js";
import { copyText } from "./clipboard.js";
import { EditorPane } from "./components/EditorPane.js";
import type { EditorHandle } from "./components/EditorPane.js";
import { DiagnosticsPanel } from "./components/DiagnosticsPanel.js";
import { AssertionList, AssertionsPanel } from "./components/AssertionsPanel.js";
import type { Phase } from "./components/AssertionsPanel.js";
import { SummaryTable } from "./components/SummaryTable.js";
import { TimelineChart } from "./components/TimelineChart.js";
import { JsonPanel } from "./components/JsonPanel.js";
import { ChoiceMenu } from "./components/ChoiceMenu.js";
import { getLanguage, tr, updateLanguage } from "./locale.js";

const DEFAULT_BUDGET = 10_000_000;

function launch(hash: string): { source: string; preset: SelectedPreset; notice: string } {
  const decoded = decodeShareHash(hash);
  if (decoded.kind === "valid") {
    return { source: decoded.source, preset: presetFor(decoded.source), notice: "Shared economy loaded." };
  }
  return {
    source: presets[0].source, preset: "rpg_shop",
    notice: decoded.kind === "invalid" ? "Invalid or oversized share link. Loaded RPG Shop instead." : "",
  };
}

export default function App() {
  const [language, setLanguage] = useState(getLanguage);
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  const [initial] = useState(() => launch(window.location.hash));
  const [source, setSource] = useState(initial.source);
  const [selectedPreset, setPreset] = useState<SelectedPreset>(initial.preset);
  const [budget, setBudget] = useState(DEFAULT_BUDGET);
  const [phase, setPhase] = useState<Phase>("running");
  const [message, setMessage] = useState("Running the economy…");
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [raw, setRaw] = useState("");
  const [report, setReport] = useState<SimulationReport | null>(null);
  const [json, setJson] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [resource, setResource] = useState("");
  const [tab, setTab] = useState<"visual" | "json">("visual");
  const [mobilePane, setMobilePane] = useState<"source" | "report">("report");
  const [notice, setNotice] = useState(initial.notice);
  const [manualLink, setManualLink] = useState("");
  const editor = useRef<EditorHandle>(null);
  const client = useRef<WorkerClient | null>(null);
  const sourceRef = useRef(initial.source);
  const budgetRef = useRef(DEFAULT_BUDGET);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearTimer(): void {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }

  const clearResult = useCallback(() => {
    setReport(null);
    setJson(null);
    setDuration(null);
    setTab("visual");
  }, []);

  const runSource = useCallback((text: string, maxBudget: number) => {
    clearTimer();
    const sequence = ++generation.current;
    setMobilePane("report");
    setPhase("running");
    setMessage("Running the economy…");
    setDiagnostics([]);
    setRaw("");
    setDuration(null);
    client.current?.submit({ type: "run", source: text, maxWorkBudget: maxBudget }, (response, ms) => {
      if (sequence !== generation.current) return;
      setDiagnostics(response.diagnostics);
      setRaw(response.formattedDiagnostics);
      setDuration(ms);
      if (response.type === "error" || response.report === null) {
        clearResult();
        setDuration(ms);
        setPhase("error");
        setMessage(response.type === "error" ? response.message : "The simulation could not finish.");
        return;
      }
      const next = response.report;
      setReport(next);
      setJson(response.json);
      setResource(previous => Object.hasOwn(next.resources, previous) ? previous : Object.keys(next.resources)[0] ?? "");
      const failed = next.assertions.filter(assertion => !assertion.passed).length;
      setPhase(response.ok ? "pass" : "fail");
      setMessage(response.ok
        ? (next.assertions.length ? "All assertions passed." : "Simulation completed.")
        : `${failed} of ${next.assertions.length} assertion${next.assertions.length === 1 ? "" : "s"} failed.`);
    });
  }, [clearResult]);

  useEffect(() => {
    const worker = new WorkerClient();
    client.current = worker;
    runSource(sourceRef.current, budgetRef.current);
    const onHashChange = () => {
      const next = launch(window.location.hash);
      sourceRef.current = next.source;
      setSource(next.source);
      setPreset(next.preset);
      setNotice(next.notice);
      clearResult();
      runSource(next.source, budgetRef.current);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        runSource(sourceRef.current, budgetRef.current);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimer();
      generation.current++;
      worker.dispose();
      client.current = null;
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [runSource, clearResult]);

  function editSource(text: string): void {
    sourceRef.current = text;
    setSource(text);
    setPreset(presetFor(text));
    setManualLink("");
    setNotice("");
    clearTimer();
    const sequence = ++generation.current;
    client.current?.cancel();
    clearResult();
    setPhase("checking");
    setMessage("Checking the source…");
    setDiagnostics([]);
    setRaw("");
    timer.current = setTimeout(() => {
      timer.current = null;
      if (sequence !== generation.current) return;
      client.current?.submit({ type: "check", source: text }, response => {
        if (sequence !== generation.current) return;
        setDiagnostics(response.diagnostics);
        setRaw(response.formattedDiagnostics);
        if (response.type === "error") {
          setPhase("error");
          setMessage(response.message);
        } else {
          setPhase(response.ok ? "ready" : "error");
          setMessage(response.ok ? "Source is valid. Ready to run." : "Fix the highlighted diagnostics.");
        }
      });
    }, 250);
  }

  function selectPreset(value: string): void {
    const preset = presets.find(item => item.id === value);
    if (!preset) return;
    sourceRef.current = preset.source;
    setSource(preset.source);
    setPreset(preset.id);
    setManualLink("");
    setNotice("");
    clearResult();
    runSource(preset.source, budgetRef.current);
  }

  function cancelRun(): void {
    clearTimer();
    generation.current++;
    client.current?.cancel();
    setPhase("cancelled");
    setMessage(report ? "Run cancelled. Last completed report below." : "Run cancelled. Ready when you are.");
    setDuration(null);
  }

  async function share(): Promise<void> {
    const hash = encodeShareHash(sourceRef.current);
    if (hash === null) {
      setManualLink("");
      setNotice("Source is larger than the 32 KB share-link limit.");
      return;
    }
    const url = new URL(window.location.href);
    url.hash = hash;
    const copied = await copyText(url.href);
    setNotice(copied ? "Link copied. The source is encoded in the URL fragment." : "Clipboard unavailable. Copy the link below.");
    setManualLink(copied ? "" : url.href);
  }

  function tabKey(event: KeyboardEvent<HTMLButtonElement>): void {
    if (!report) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next = event.key === "Home" ? "visual" : event.key === "End" ? "json" : tab === "visual" ? "json" : "visual";
      setTab(next);
      document.getElementById(`tab-${next}`)?.focus();
    }
  }

  const preset = presets.find(item => item.id === selectedPreset);
  const isRunning = phase === "running";
  const narrow = () => matchMedia("(max-width: 680px)").matches;
  const jump = (line: number, col: number) => {
    if (narrow()) {
      setMobilePane("source");
      requestAnimationFrame(() => editor.current?.jumpToLine(line, col));
    } else editor.current?.jumpToLine(line, col);
  };
  function jumpToPane(id: string): void {
    setMobilePane(id === "source-workbench" ? "source" : "report");
    const scroll = () => {
      const element = document.getElementById(id);
      if (!element) return;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: "start", behavior: reduce ? "instant" : "smooth" });
    };
    requestAnimationFrame(scroll);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <div className="brand-type">
            <h1 className="brand-logo-heading"><img className="brand-logo" src={import.meta.env.BASE_URL + "balans-logo.png"} width="720" height="172" alt="Balans" /></h1>
            <div className="brand-description"><span>{tr("Economy workbench")}</span><span className="version mono">v0.1.0</span></div>
          </div>
          {import.meta.env.BASE_URL === "/play/" && (
            <nav className="site-docs-links" aria-label="Balans website">
              <a href={language === "id" ? "/id/" : "/"}>{tr("Home")}</a>
              <a href={language === "id" ? "/id/docs/getting-started/" : "/docs/getting-started/"}>{tr("Docs")}</a>
            </nav>
          )}
          <details className="workbench-locale" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false; }}>
            <summary aria-label={tr("Language")}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg><span>{language === "id" ? "Indonesia" : "English"}</span><svg className="language-chevron" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.55" aria-hidden="true"><path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round"/></svg></summary>
            <div className="workbench-language-options">
              <button type="button" aria-label="English" aria-pressed={language === "en"} onClick={event => { updateLanguage("en"); setLanguage("en"); const details = event.currentTarget.closest("details"); if (details) { details.open = false; details.querySelector("summary")?.focus(); } }}>English {language === "en" && <span aria-hidden="true">✓</span>}</button>
              <button type="button" aria-label="Bahasa Indonesia" aria-pressed={language === "id"} onClick={event => { updateLanguage("id"); setLanguage("id"); const details = event.currentTarget.closest("details"); if (details) { details.open = false; details.querySelector("summary")?.focus(); } }}>Bahasa Indonesia {language === "id" && <span aria-hidden="true">✓</span>}</button>
            </div>
          </details>
        </div>
        <div className="toolbar">
          <ChoiceMenu label={tr("Preset")} value={selectedPreset} options={[
            { value: "custom", label: tr("Custom draft"), disabled: selectedPreset !== "custom" },
            ...presets.map(item => ({ value: item.id, label: tr(item.name) })),
          ]} onChange={selectPreset} />
          <ChoiceMenu label={tr("Max run-steps")} ariaLabel={tr("Max work budget")} className="budget-label" value={String(budget)} disabled={isRunning}
            options={[100_000, 1_000_000, 10_000_000].map(value => ({ value: String(value), label: value.toLocaleString("en-US") }))}
            onChange={text => { const value = Number(text); setBudget(value); budgetRef.current = value; }} />
          <button type="button" className="secondary-button share-button" onClick={() => void share()}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2"/><path d="M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2"/></svg>
            {tr("Copy Link")}
          </button>
          {isRunning
            ? <button type="button" className="action-button cancel-button" onClick={cancelRun}><span aria-hidden="true" className="stop-icon" />{tr("Cancel")}</button>
            : <button type="button" className="action-button" onClick={() => runSource(sourceRef.current, budgetRef.current)}><svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor"><path d="M6 3l11 7-11 7z"/></svg>{tr("Run")}<span className="shortcut-key">⌘↵</span></button>}
        </div>
      </header>
      <div className="context-strip">
        <span className="preset-caption"><span className="context-label">{tr(preset?.name ?? "Custom draft")}</span><span>{tr(preset?.detail ?? "Edit the model, then run a deterministic simulation.")}</span></span>
        <span role="status" className="share-notice">{tr(notice)}</span>
      </div>
      {manualLink && <div className="manual-share"><label htmlFor="share-url">{tr("Share link")}</label><input id="share-url" readOnly value={manualLink} onFocus={event => event.target.select()} /></div>}

      <nav className="compact-workspace-nav" aria-label={tr("Workspace sections")}>
        <button type="button" aria-pressed={mobilePane === "source"} onClick={() => jumpToPane("source-workbench")}><span className="nav-index">01</span> {tr("Source")} <span className="nav-arrow" aria-hidden="true">↓</span></button>
        <button type="button" aria-pressed={mobilePane === "report"} onClick={() => jumpToPane("report-workbench")}><span className="nav-index">02</span> {tr("Report")} <span className={`mini-verdict mini-${phase}`}>{tr(phase.toUpperCase())}</span></button>
      </nav>
      <main className="workspace" data-mobile-pane={mobilePane}>
        <div className="source-column" id="source-workbench" tabIndex={-1}>
          <EditorPane ref={editor} source={source} fileName={preset?.file ?? "custom.econ"} diagnostics={diagnostics} onChange={editSource} onRun={() => runSource(sourceRef.current, budgetRef.current)} />
          <DiagnosticsPanel diagnostics={diagnostics} raw={raw} checking={phase === "checking" || isRunning} onJump={jump} />
        </div>
        <section id="report-workbench" tabIndex={-1} className="result-column panel" aria-label={tr("Simulation report")} aria-busy={isRunning}>
          <AssertionsPanel phase={phase} message={tr(message)} report={report} durationMs={duration} onJump={jump} />
          <div className="report-tabs" role="tablist" aria-label={tr("Report view")}>
            <button id="tab-visual" type="button" role="tab" aria-selected={tab === "visual"} aria-controls="report-visual" tabIndex={tab === "visual" ? 0 : -1} onClick={() => setTab("visual")} onKeyDown={tabKey}>{tr("Visual Report")}</button>
            <button id="tab-json" type="button" role="tab" aria-selected={tab === "json"} aria-controls="report-json" tabIndex={tab === "json" ? 0 : -1} disabled={!report} onClick={() => setTab("json")} onKeyDown={tabKey}>{tr("JSON Output")}</button>
            <span>{tr(isRunning && report ? "Last completed report" : "Report 0.1.0")}</span>
          </div>
          {report && json !== null ? (
            <>
              <div id="report-visual" role="tabpanel" aria-labelledby="tab-visual" hidden={tab !== "visual"}>
                <TimelineChart report={report} selected={resource} onSelect={setResource} />
                <AssertionList report={report} onJump={jump} />
                <SummaryTable report={report} selected={resource} onSelect={setResource} />
              </div>
              <div id="report-json" role="tabpanel" aria-labelledby="tab-json" hidden={tab !== "json"}><JsonPanel json={json} /></div>
            </>
          ) : (
            <div id="report-visual" role="tabpanel" aria-labelledby="tab-visual" className="empty-report">
              <div className="empty-plot" aria-hidden="true"><span /><span /><span /><span /><span /></div>
              <strong>{tr(isRunning ? "Waiting for simulation results" : phase === "error" ? "No report produced" : "No current report")}</strong>
              <p>{tr(isRunning ? "Calculations are running in a separate worker." : phase === "error" ? "Review diagnostics or adjust the work budget." : "Run the current economy to see resource summaries and timeline data.")}</p>
            </div>
          )}
        </section>
      </main>
      <footer className="app-footer">
        <span><span className="local-dot" aria-hidden="true" />{tr("Runs in your browser · No cloud execution")}</span>
        <span className="mono">{tr("Deterministic core / schema 0.1.0")}</span>
      </footer>
    </div>
  );
}
