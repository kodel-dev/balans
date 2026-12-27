export type Language = "en" | "id";

const translations: Readonly<Record<string, string>> = {
  "Economy workbench": "Ruang kerja ekonomi",
  "Home": "Beranda",
  "Docs": "Dokumentasi",
  "Language": "Bahasa",
  "Preset": "Contoh",
  "Custom draft": "Model kustom",
  "Max run-steps": "Maks. run-step",
  "Max work budget": "Batas pekerjaan",
  "Copy Link": "Salin Tautan",
  "Cancel": "Batalkan",
  "Run": "Jalankan",
  "RPG Shop": "Toko RPG",
  "Idle Tycoon": "Idle Tycoon",
  "Gacha Pity": "Gacha Pity",
  "Intentional failure · 49.2% gold bankruptcy": "Sengaja gagal · 49,2% kebangkrutan gold",
  "Balanced progression · all assertions pass": "Progres seimbang · semua assertion lolos",
  "Guaranteed pity · all assertions pass": "Pity terjamin · semua assertion lolos",
  "Edit the model, then run a deterministic simulation.": "Edit model, lalu jalankan simulasi deterministik.",
  "Share link": "Tautan berbagi",
  "Workspace sections": "Bagian ruang kerja",
  "Source": "Sumber",
  "Report": "Laporan",
  "Simulation report": "Laporan simulasi",
  "Report view": "Tampilan laporan",
  "Visual Report": "Laporan Visual",
  "JSON Output": "Keluaran JSON",
  "Last completed report": "Laporan terakhir selesai",
  "Report 0.1.0": "Laporan 0.1.0",
  "Waiting for simulation results": "Menunggu hasil simulasi",
  "No report produced": "Tidak ada laporan",
  "No current report": "Belum ada laporan",
  "Calculations are running in a separate worker.": "Perhitungan berjalan di worker terpisah.",
  "Review diagnostics or adjust the work budget.": "Periksa diagnostik atau sesuaikan batas pekerjaan.",
  "Run the current economy to see resource summaries and timeline data.": "Jalankan model ekonomi untuk melihat ringkasan resource dan timeline.",
  "Runs in your browser · No cloud execution": "Berjalan di browser · Tanpa eksekusi cloud",
  "Deterministic core / schema 0.1.0": "Core deterministik / skema 0.1.0",
  "Shared economy loaded.": "Model ekonomi dibuka dari tautan.",
  "Invalid or oversized share link. Loaded RPG Shop instead.": "Tautan berbagi tidak valid atau terlalu besar. Toko RPG dibuka.",
  "Running the economy…": "Menjalankan simulasi ekonomi…",
  "The simulation could not finish.": "Simulasi tidak dapat diselesaikan.",
  "All assertions passed.": "Semua assertion lolos.",
  "Simulation completed.": "Simulasi selesai.",
  "Checking the source…": "Memeriksa sumber…",
  "Source is valid. Ready to run.": "Sumber valid. Siap dijalankan.",
  "Fix the highlighted diagnostics.": "Perbaiki diagnostik yang ditandai.",
  "Run cancelled. Last completed report below.": "Simulasi dibatalkan. Laporan terakhir ditampilkan.",
  "Run cancelled. Ready when you are.": "Simulasi dibatalkan. Siap dijalankan ulang.",
  "Source is larger than the 32 KB share-link limit.": "Sumber melebihi batas tautan berbagi 32 KB.",
  "Link copied. The source is encoded in the URL fragment.": "Tautan disalin. Sumber disimpan dalam fragmen URL.",
  "Clipboard unavailable. Copy the link below.": "Clipboard tidak tersedia. Salin tautan di bawah.",
  "CHECKING": "MEMERIKSA",
  "READY": "SIAP",
  "RUNNING": "BERJALAN",
  "PASS": "LOLOS",
  "FAIL": "GAGAL",
  "ERROR": "ERROR",
  "CANCELLED": "DIBATALKAN",
  "Measured locally from request to response": "Diukur secara lokal dari permintaan hingga hasil",
  "Observed": "Aktual",
  "Target": "Target",
  "View assertion": "Lihat assertion",
  "Assertions": "Assertion",
  "All checks passed": "Semua pemeriksaan lolos",
  "Model respects its declared constraints.": "Model memenuhi batas yang dideklarasikan.",
  "Duration": "Durasi",
  "Steps": "Langkah",
  "Runs": "Run",
  "Seed": "Seed",
  "Assertion checks": "Pengujian assertion",
  "No assertions defined": "Belum ada assertion",
  "passed": "lolos",
  "✓ PASS": "✓ LOLOS",
  "✕ FAIL": "✕ GAGAL",
  "Actual:": "Aktual:",
  "Diagnostics": "Diagnostik",
  "errors": "error",
  "warnings": "peringatan",
  "Checking source…": "Memeriksa sumber…",
  "No diagnostics.": "Tidak ada diagnostik.",
  "WARNING": "PERINGATAN",
  "Formatted compiler output": "Keluaran compiler (asli)",
  "JSON copied.": "JSON disalin.",
  "Clipboard unavailable. Select the JSON to copy manually.": "Clipboard tidak tersedia. Pilih JSON untuk menyalin manual.",
  "Download started.": "Unduhan dimulai.",
  "Deterministic · schema 0.1.0": "Deterministik · skema 0.1.0",
  "Copy JSON": "Salin JSON",
  "Download .json": "Unduh .json",
  "JSON report": "Laporan JSON",
  "Resource": "Resource",
  "Init": "Awal",
  "Avg": "Rerata",
  "Bankrupt": "Bangkrut",
  "Terminal summary": "Ringkasan akhir",
  "Across": "Dari",
  "runs": "run",
  "No resources in this economy.": "Tidak ada resource dalam model ini.",
  "Bankrupt measures runs that reached ≤ 0 at an end-of-step. For counters, zero can be normal.": "Bangkrut mengukur run yang menyentuh ≤ 0 pada akhir langkah. Untuk penghitung, nol bisa normal.",
  "Median": "Median",
  "Mean": "Rerata",
  "95th pct.": "Persentil 95",
  "Simulation timeline": "Timeline simulasi",
  "Across all runs": "Semua run",
  "samples": "sampel",
  "Chart resource": "Resource grafik",
  "No timeline samples available.": "Belum ada sampel timeline.",
  "Median, mean and 95th percentile. Focus the plot and use arrow keys to explore checkpoints.": "Median, rerata, dan persentil 95. Fokuskan grafik dan gunakan tombol panah untuk menjelajahi checkpoint.",
  "Timeline checkpoint": "Checkpoint timeline",
  "Selected checkpoint": "Checkpoint terpilih",
  "Step": "Langkah",
  "elapsed": "berlalu",
  "Economy source": "Sumber ekonomi",
  "Economy source code": "Kode sumber ekonomi",
  "Ln": "Baris",
  "Col": "Kol",
  "lines": "baris",
  "Tab: indent · Shift+Tab: leave · Ctrl/⌘+Enter: run": "Tab: inden · Shift+Tab: keluar · Ctrl/⌘+Enter: jalankan",
};

export function getLanguage(): Language {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("lang") === "id" ? "id" : "en";
}

export function updateLanguage(language: Language): void {
  const url = new URL(window.location.href);
  if (language === "id") url.searchParams.set("lang", "id");
  else url.searchParams.delete("lang");
  window.history.replaceState(window.history.state, "", url.href);
  document.documentElement.lang = language;
}

export function tr(text: string): string {
  if (getLanguage() !== "id") return text;
  const failure = /^(\d+) of (\d+) assertions? failed\.$/.exec(text);
  if (failure) return `${failure[1]} dari ${failure[2]} assertion gagal.`;
  return translations[text] ?? text;
}

export function timeLabel(text: string): string {
  if (getLanguage() !== "id") return text;
  return text.replace(/^Day /, "Hari ").replace(/^Hour /, "Jam ").replace(/^Tick /, "Tick ");
}
