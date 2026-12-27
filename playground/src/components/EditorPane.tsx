import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Diagnostic } from "@balans/core";
import { highlightLine } from "../syntaxHighlight.js";
import { tr } from "../locale.js";

export interface EditorHandle { jumpToLine(line: number, col: number): void }
interface Props {
  source: string;
  fileName: string;
  diagnostics: readonly Diagnostic[];
  onChange(source: string): void;
  onRun(): void;
}

const LINE_HEIGHT = 24;
const EDITOR_PADDING = 16;

export const EditorPane = forwardRef<EditorHandle, Props>(function EditorPane(
  { source, fileName, diagnostics, onChange, onRun }, ref,
) {
  const text = useRef<HTMLTextAreaElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [height, setHeight] = useState(420);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const lines = useMemo(() => source.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n"), [source]);
  const marked = useMemo(() => {
    const map = new Map<number, "error" | "warning">();
    for (const d of diagnostics) {
      const line = d.span.line;
      if (d.severity === "error" || !map.has(line)) map.set(line, d.severity);
    }
    return map;
  }, [diagnostics]);

  useLayoutEffect(() => {
    const field = text.current;
    if (!field) return;
    const observer = new ResizeObserver(() => setHeight(field.clientHeight));
    observer.observe(field);
    setHeight(field.clientHeight);
    return () => observer.disconnect();
  }, []);

  function updateCursor(field: HTMLTextAreaElement): void {
    const prefix = field.value.slice(0, field.selectionStart);
    const line = prefix.split("\n").length;
    const col = prefix.length - prefix.lastIndexOf("\n");
    setCursor({ line, col });
  }

  useImperativeHandle(ref, () => ({
    jumpToLine(line, col) {
      const field = text.current;
      if (!field) return;
      const currentLines = field.value.split("\n");
      const row = Math.max(0, Math.min(currentLines.length - 1, Math.floor(line) - 1));
      const column = Math.max(0, Math.min(currentLines[row]?.length ?? 0, Math.floor(col) - 1));
      let offset = column;
      for (let i = 0; i < row; i++) offset += (currentLines[i]?.length ?? 0) + 1;
      field.focus({ preventScroll: true });
      field.setSelectionRange(offset, offset);
      field.scrollTop = Math.max(0, row * LINE_HEIGHT + EDITOR_PADDING - field.clientHeight / 2);
      // Scroll the target column into view on a horizontally scrollable long line.
      const context = document.createElement("canvas").getContext("2d");
      if (context) {
        context.font = getComputedStyle(field).font;
        const x = context.measureText((currentLines[row] ?? "").slice(0, column)).width + EDITOR_PADDING;
        if (x < field.scrollLeft || x > field.scrollLeft + field.clientWidth - 36) {
          field.scrollLeft = Math.max(0, x - field.clientWidth / 2);
        }
      }
      setScrollTop(field.scrollTop);
      setScrollLeft(field.scrollLeft);
      setCursor({ line: row + 1, col: column + 1 });
      field.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
  }), []);

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      onRun();
    } else if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const field = event.currentTarget;
      const start = field.selectionStart, end = field.selectionEnd;
      onChange(field.value.slice(0, start) + "    " + field.value.slice(end));
      requestAnimationFrame(() => {
        if (text.current === field) {
          field.setSelectionRange(start + 4, start + 4);
          updateCursor(field);
        }
      });
    }
  }

  const firstLine = Math.max(0, Math.floor((scrollTop - EDITOR_PADDING) / LINE_HEIGHT) - 2);
  const endLine = Math.min(lines.length, firstLine + Math.ceil(height / LINE_HEIGHT) + 7);
  const visibleLines = useMemo(() => lines.slice(firstLine, endLine).map(highlightLine), [lines, firstLine, endLine]);

  return (
    <section className="editor-pane panel" aria-labelledby="editor-heading">
      <header className="pane-heading editor-heading">
        <div>
          <h2 id="editor-heading">{tr("Economy source")} <span className="pane-index">01</span></h2>
          <span className="file-name">{fileName}</span>
        </div>
        <span className="language-label">.econ</span>
      </header>
      <div className="editor-frame">
        <div className="line-gutter" aria-hidden="true">
          <div className="gutter-lines" style={{ transform: `translateY(${EDITOR_PADDING + firstLine * LINE_HEIGHT - scrollTop}px)` }}>
            {Array.from({ length: Math.max(0, endLine - firstLine) }, (_, index) => {
              const line = firstLine + index + 1, severity = marked.get(line);
              return <div key={line} className={`line-number ${severity ? "line-" + severity : ""} ${line === cursor.line ? "current-line" : ""}`}>{severity && <span className="line-marker">{severity === "error" ? "!" : "▲"}</span>}{line}</div>;
            })}
          </div>
        </div>
        <div className="code-surface">
          <div className="code-highlight-layer" aria-hidden="true">
            <div className="code-highlight-lines" style={{ transform: `translate(${-scrollLeft}px, ${EDITOR_PADDING + firstLine * LINE_HEIGHT - scrollTop}px)` }}>
              {visibleLines.map((fragments, index) => (
                <div key={firstLine + index} className={`highlight-line ${firstLine + index + 1 === cursor.line ? "highlight-current" : ""}`}>
                  {fragments.map((fragment, part) => <span key={part} className={`syntax-${fragment.kind}`}>{fragment.text}</span>)}
                </div>
              ))}
            </div>
          </div>
        <textarea
          ref={text}
          className="source-editor"
          aria-label={tr("Economy source code")}
          aria-describedby="editor-shortcuts"
          value={source}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          onChange={event => { updateCursor(event.currentTarget); onChange(event.target.value); }}
          onSelect={event => updateCursor(event.currentTarget)}
          onScroll={event => { setScrollTop(event.currentTarget.scrollTop); setScrollLeft(event.currentTarget.scrollLeft); }}
          onKeyDown={keyDown}
        />
        </div>
      </div>
      <footer className="editor-footer">
        <span className="mono">{tr("Ln")} {cursor.line}, {tr("Col")} {cursor.col} <span className="footer-divider"> / </span> {lines.length} {tr("lines")}</span>
        <span id="editor-shortcuts">{tr("Tab: indent · Shift+Tab: leave · Ctrl/⌘+Enter: run")}</span>
      </footer>
    </section>
  );
});
