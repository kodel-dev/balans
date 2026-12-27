---
title: CLI dan API JavaScript
description: Referensi perintah Balans, exit code assertion, keluaran JSON, dan API TypeScript tanpa dependensi runtime.
---
Instal `@core-dev-group/balans` dan gunakan executable `balans`. Versi paket adalah 0.1.2, sedangkan bahasa dan skema laporan tetap 0.1.0.

## Perintah CLI

```sh
balans check <file> [--json] [--pretty]
balans run <file> [--json] [--pretty] [--timeline] [--max-budget <n>]
balans init [file] [--force]
balans --help
balans --version
```

| Perintah | Perilaku |
| --- | --- |
| check | Parse dan validasi sumber tanpa simulasi |
| run | Simulasikan model dan uji assertion |
| init | Buat berkas awal yang lolos, tidak menimpa tanpa --force |

Dengan `--json`, `check` menulis JSON diagnostik ke stdout. `run --json` yang selesai menghasilkan laporan meskipun assertion gagal; diagnostik ditulis ke stderr. Jika parsing, validasi atau runtime berhenti, stdout laporan kosong.

Exit code: 0 berhasil (warning tidak fatal), 1 kesalahan bahasa/runtime atau assertion gagal, 2 kesalahan penggunaan CLI atau file.

## JavaScript atau TypeScript

```sh
npm install @core-dev-group/balans
```

```ts
import { check, run, formatReportJson, formatDiagnostics } from "@core-dev-group/balans";

const source = "resource gold = 10 min 0\nsimulate 1 tick\nassert gold.min == 10";
const validation = check(source);
if (validation.ok) {
  const result = run(source, { recordTimeline: true });
  if (result.report) console.log(formatReportJson(result.report, true));
  if (!result.ok) console.error(formatDiagnostics(source, result.diagnostics));
}
```

Paket tidak memiliki dependensi runtime. Playground menggunakan core yang sama dalam Web Worker.

## API publik

- `tokenize(source)`, `parse(source)`: analisis leksikal dan sintaks.
- `validate(ast)`, `check(source)`: validasi ekonomi statis dan symbol table.
- `simulate(ast, options?)`, `run(source, options?)`: eksekusi deterministik, assertion, dan diagnostik.
- `formatDiagnostics(source, diagnostics)`, `formatReportJson(report, pretty?)`: format keluaran.
- `createPrng(seed)`, `deriveRunSeed(baseSeed, runIndex)`: primitif acak berbasis seed.

`SimulateOptions` mendukung `recordTimeline` dan `maxWorkBudget`. Kontrak tipe dan JSON lengkap ada di [SPEC](/id/docs/spec/).

## Tautan

[Paket npm](https://www.npmjs.com/package/@core-dev-group/balans) · [GitHub Release v0.1.2](https://github.com/kodel-dev/balans/releases/tag/v0.1.2) · [Lisensi MIT](https://github.com/kodel-dev/balans/blob/main/LICENSE)
