# Balans for Visual Studio Code

Language support for `.econ` economy models. This extension targets the published Balans v0.1.2 compiler and language specification v0.1.0.

- Syntax highlighting for declarations, functions, units, operators, metrics and comments.
- Spaces-only indentation and seven snippets (`res`, `param`, `faucet`, `sink`, `rule`, `sim`, `assert`).
- Live compiler diagnostics in the Problems view, with source ranges and hints.
- Run a deterministic simulation on the active editor buffer, including unsaved changes. Results appear in the Balans Output channel; failed assertions are shown explicitly. The simulation runs on a cancellable worker thread.

## Usage

Install the local `.vsix` via Extensions → Install from VSIX, then open a `.econ` file. Use **Balans: Check Active File** or **Balans: Run Simulation on Active File** from the Command Palette, or the editor play button. Cancel using the progress notification or **Balans: Cancel Simulation**.

Runs and diagnostics are local; no network requests, telemetry, credentials or external CLI installation are required. `balans.simulation.maxWorkBudget` defaults to 10,000,000 run-steps. The root npm package stays independent.

See the [Balans repository](https://github.com/kodel-dev/balans), [language spec](https://github.com/kodel-dev/balans/blob/main/SPEC.md), and [Playground](https://balans-lang.vercel.app/play/).

## Development

From this folder: `npm ci`, `npm test`, `npm run test:host` (requires a local VS Code executable and GUI or Xvfb), `npm run package`. The VSIX is locally generated; Marketplace publishing is a separate step.

MIT.
