import { useState } from "react";
import { copyText } from "../clipboard.js";
import { tr } from "../locale.js";

interface Props { json: string }

export function JsonPanel({ json }: Props) {
  const [feedback, setFeedback] = useState("");
  async function copy(): Promise<void> {
    const copied = await copyText(json);
    setFeedback(copied ? "JSON copied." : "Clipboard unavailable. Select the JSON to copy manually.");
  }
  function download(): void {
    const link = document.createElement("a");
    const url = URL.createObjectURL(new Blob([json + "\n"], { type: "application/json" }));
    link.href = url;
    link.download = "balans-report.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFeedback("Download started.");
  }
  return (
    <section className="json-panel" aria-labelledby="json-title">
      <div className="section-caption"><h3 id="json-title">SimulationReport · JSON</h3><span>{tr("Deterministic · schema 0.1.0")}</span></div>
      <div className="json-actions"><button type="button" className="secondary-button" onClick={() => void copy()}>{tr("Copy JSON")}</button><button type="button" className="secondary-button" onClick={download}>{tr("Download .json")}</button><span role="status" className="copy-feedback">{tr(feedback)}</span></div>
      <textarea aria-label={tr("JSON report")} readOnly spellCheck={false} value={json} className="json-output mono" wrap="off" />
    </section>
  );
}
