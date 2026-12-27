---
title: CLI and JavaScript API
description: Balans command reference, assertion exit codes, JSON output, and zero-runtime-dependency TypeScript API.
---
Install `@core-dev-group/balans` and use the `balans` executable. The release is 0.1.2; the language/report schema remains 0.1.0.

## CLI commands

```sh
balans check <file> [--json] [--pretty]
balans run <file> [--json] [--pretty] [--timeline] [--max-budget <n>]
balans init [file] [--force]
balans --help
balans --version
```

| Command | Behavior |
| --- | --- |
| check | Parse and validate source without simulating |
| run | Simulate the model and evaluate declared assertions |
| init | Generate a passing starter file, refusing overwrite without --force |

With `--json`, `check` writes its diagnostic JSON to stdout. A completed `run --json` writes the simulation report even if assertions fail; diagnostics are sent to stderr. If parsing, validation, or runtime execution aborts, `run --json` has no report and stdout stays empty.

Exit codes are 0 for success (including warnings), 1 for language/runtime/failed-assertion errors, and 2 for usage or file errors.

## JavaScript or TypeScript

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

The package has no runtime dependencies. The Web Worker Playground imports the same browser-compatible core.

## Public API

- `tokenize(source)`, `parse(source)`: lexical and syntax analysis.
- `validate(ast)`, `check(source)`: static economy validation and symbol table.
- `simulate(ast, options?)`, `run(source, options?)`: deterministic execution, assertions, diagnostics.
- `formatDiagnostics(source, diagnostics)`, `formatReportJson(report, pretty?)`: formatted outputs.
- `createPrng(seed)`, `deriveRunSeed(baseSeed, runIndex)`: seeded random primitives.

`SimulateOptions` supports `recordTimeline` and `maxWorkBudget`. The complete type and JSON contracts are in [SPEC](/docs/spec/).

## Links

[NPM package](https://www.npmjs.com/package/@core-dev-group/balans) · [GitHub release v0.1.2](https://github.com/kodel-dev/balans/releases/tag/v0.1.2) · [MIT license](https://github.com/kodel-dev/balans/blob/main/LICENSE)
