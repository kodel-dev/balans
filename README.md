<p align="center">
  <a href="https://balans-lang.vercel.app/">
    <img src="https://raw.githubusercontent.com/kodel-dev/balans/main/playground/public/balans-logo.png" width="340" alt="Balans" />
  </a>
</p>

# Balans

**[Try the live playground](https://balans-lang.vercel.app/)** · [Language specification](SPEC.md) · [Releases](https://github.com/kodel-dev/balans/releases)

Write game economies as readable rules, then simulate them with a fixed seed and test their balance.

Balans is an MIT-licensed, zero-runtime-dependency domain-specific language. It models resources, recurring faucets and sinks, conditional rules, and Monte Carlo experiments in `.econ` files. Assertions turn design targets into checks that can fail a CI build.

## Quickstart

Requires Node.js 20 or later. The npm package is scoped to Core Dev Group; use it without a global install after the registry release is available, or build from source below:

```sh
npm exec --package=@core-dev-group/balans -- balans init economy.econ
npm exec --package=@core-dev-group/balans -- balans check economy.econ
npm exec --package=@core-dev-group/balans -- balans run economy.econ
```

Or add Balans as a development dependency:

```sh
npm install -D @core-dev-group/balans
npx balans run economy.econ
```

### Build from source

From a local checkout:

```sh
npm ci
npm run build
node dist/cli.js --help
node dist/cli.js init economy.econ
node dist/cli.js check economy.econ
node dist/cli.js run economy.econ
```

To use the `balans` command instead of `node dist/cli.js`, optionally run `npm link` from the project root. That creates a local executable link to your checkout.

```sh
balans run economy.econ --json --pretty --timeline
```

## What an economy looks like

```econ
resource gold = 100 min 0
param income = 35

faucet daily_sales: +(income + rand(0, 10)) gold every 1 day
sink daily_rent: -20 gold every 1 day

rule reinvest when gold >= 300:
    gold -= 50

simulate 60 days runs 500 seed 42

assert gold.bankrupt_rate <= 0.05
assert gold.p95 <= 1000
```

| Syntax | Purpose |
| --- | --- |
| `resource` | Mutable value with optional min/max bounds |
| `param` | Immutable tuning value |
| `faucet` / `sink` | Scheduled sources and drains |
| `rule ... when` | Conditional, ordered assignments |
| `rand(a, b)` / `chance(p)` | Seeded random choices |
| `simulate` | Duration, run count and seed |
| `assert` | Test a terminal metric or bankruptcy rate |

Supported time units: tick(s), hour(s), day(s), and week(s). Calendar programs normalize to hours; do not mix calendar and tick families. See [SPEC.md](SPEC.md) for the exact syntax, type rules, tick ordering, seed mixer and JSON report schema.

## Catch an economy problem

The included RPG shop model is syntactically valid. Its fixed-seed simulation exposes a problem: nearly half of the 500 runs reach zero gold at the end of a step, even though average terminal gold looks healthy.

```sh
balans check examples/rpg_shop.econ
balans run examples/rpg_shop.econ
```

Actual output from Balans v0.1.0:

```text
Balans run: examples/rpg_shop.econ | 60 days | 60 steps | 500 runs | seed 42

Resource   | Init | Min |     p50 |     Avg |     p95 |     Max | Bankrupt
-----------+------+-----+---------+---------+---------+---------+---------
gold       |  100 |   0 | 456.966 | 441.284 | 675.873 | 748.013 |    49.2%
shop_level |    1 |   4 |       5 |   5.028 |       5 |       6 |       0%

Assertions:
  FAIL  gold.bankrupt_rate <= 0.05 (actual: 0.492)
  PASS  gold.p95 <= 10000 (actual: 675.8734254760202)
  PASS  shop_level.avg >= 3 (actual: 5.028)

FAIL
```

The `check` command exits 0; `run` exits 1 and retains the complete report. This is an intentional failing example, not a simulator crash.

### More examples

| File | Scenario | Fixed-seed result |
| --- | --- | --- |
| [rpg_shop.econ](examples/rpg_shop.econ) | RPG shop, upgrades and random repairs | FAIL: 49.2% gold bankruptcy |
| [idle_tycoon.econ](examples/idle_tycoon.econ) | Reinvestment with a cash reserve | PASS: 0% gold bankruptcy, mean shop level 10 |
| [gacha_pity.econ](examples/gacha_pity.econ) | Fictional pull currency with guaranteed pity | PASS: 90 pulls, at least 9 rare items, mean 12.438 |

Bankruptcy is defined mechanically for every resource as reaching zero or below at the end of any step. For a progress counter or daily flag, zero often has no insolvency meaning. Assert bankruptcy only on resources for which it is meaningful.

## CLI reference

```text
balans check <file> [--json] [--pretty]
balans run <file> [--json] [--pretty] [--timeline] [--max-budget <n>]
balans init [file] [--force]
balans --help
balans --version
```

- `check`: parse and validate without simulating.
- `run`: evaluate an economy and its assertions; `--timeline` includes up to 100 sampled checkpoints in JSON.
- `init`: creates `economy.econ` by default and refuses overwrite unless `--force` is supplied.
- `--max-budget`: limits run-steps; default 10,000,000. Supply a positive safe integer.
- JSON mode emits only JSON to stdout. A failed assertion still emits a complete simulation report. Parse, validation or runtime aborts during `run` emit diagnostics to stderr with empty stdout. `check --json` includes its diagnostics in the JSON response.
- Exit codes: 0 success (warnings are nonfatal), 1 language/runtime error or failed assertion, 2 usage or file error.

## JavaScript / TypeScript API

The same library powers the CLI. Install it with `npm install @core-dev-group/balans`, then import its ESM API. For a built local checkout, import from `./dist/index.js` instead:

```js
import { readFileSync } from "node:fs";
import { check, run, formatDiagnostics, formatReportJson } from "@core-dev-group/balans";

const source = readFileSync("examples/idle_tycoon.econ", "utf8");

const validation = check(source);
if (validation.ok) {
  const result = run(source, { recordTimeline: true, maxWorkBudget: 100000 });
  if (result.report) console.log(formatReportJson(result.report, true));
  if (result.diagnostics.length) console.error(formatDiagnostics(source, result.diagnostics));
  if (!result.ok) process.exitCode = 1;
} else {
  console.error(formatDiagnostics(source, validation.diagnostics));
  process.exitCode = 1;
}
```

TypeScript declarations ship in `dist/`:

```ts
import { run } from "@core-dev-group/balans";
import type { RunResult, SimulationReport } from "@core-dev-group/balans";

const result: RunResult = run("resource gold = 10\nsimulate 1 tick");
const report: SimulationReport | null = result.report;
```

Lower-level functions: `tokenize`, `parse`, `validate`, `simulate`, `createPrng` and `deriveRunSeed`. The browser playground uses this same core directly through a Web Worker.

## Web Playground

[Open Balans in your browser](https://balans-lang.vercel.app/). The live playground runs the same deterministic core in a browser Web Worker; no install or backend account is needed.

### Run locally

The zero-backend playground lives in the isolated `playground/` directory. Run from the repository root:

```sh
cd playground
npm ci
npm run dev
```

Open the local address printed by Vite (usually http://localhost:5173). The editor validates source as you type, runs simulations in a cancellable browser worker, and shows assertions, resource summaries, interactive timeline charts, share links and downloadable JSON. All three canonical examples are loaded directly from `examples/`. No backend or telemetry is required.

To create a static build:

```sh
npm run build
npm run preview
```

The resulting static files live in `playground/dist/`; playground dependencies and output are not part of the core npm package.

## Development

```sh
npm ci
npm run typecheck
npm run build
npm test
```

The CI workflow targets Node 20 and Node 22. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development guidelines and [CHANGELOG.md](CHANGELOG.md) for release history.

## License

[MIT](LICENSE).
