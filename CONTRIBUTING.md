# Contributing to Balans

Balans is a deterministic language and runtime. Small, well-tested changes are preferred over broad feature additions.

## Local setup

Use Node.js 20 or later (an up-to-date Node 20 or 22 release is recommended for the development toolchain).

```sh
npm ci
npm run typecheck
npm run build
npm test
```

Try both a passing economy and the intentional failing RPG model:

```sh
node dist/cli.js run examples/idle_tycoon.econ
node dist/cli.js run examples/gacha_pity.econ --json
node dist/cli.js run examples/rpg_shop.econ
```

The last command is expected to exit 1 with a complete report because an assertion fails.

## Design rules

- **Specification first.** Read [SPEC.md](SPEC.md) before changing syntax, diagnostics, time normalization, seed mixing, runtime order, or metrics. Propose and document intentional language changes before implementing them.
- **Determinism.** Fixed source, seed and options must produce the same report. Keep the PRNG isolated per run, preserve expression evaluation order, and never use ambient randomness in the runtime.
- **Zero runtime dependencies.** Prefer the TypeScript standard library and Node built-ins for the CLI. Keep development tools in devDependencies.
- **Public contracts.** Preserve exported types, source locations, diagnostic codes, JSON schema and documented exit codes unless the change is explicitly versioned.
- **Safety.** Validate before executing, respect work limits, and return useful diagnostics rather than uncaught runtime or file errors. Preserve a completed report when an assertion fails.
- **Examples.** A passing example must pass both static checking and all assertions for its fixed seed. Do not silently change the intentionally failing RPG example or weaken its assertion merely to achieve a successful test.

## Testing and review

Add deterministic tests to the appropriate suite. Test success, failure, warnings and boundary values. CLI changes need coverage of exit status, stdout/stderr separation, and the actual compiled bin. Run typecheck, build and all tests before opening a pull request. The CI matrix covers Node 20 and 22.

Keep local files, credentials and unrelated artifacts out of source control. The repository uses an explicit Git allowlist; add only the public paths needed for a contribution. Run `git add --dry-run .` and `npm pack --dry-run --ignore-scripts` to review the candidate source and distribution files as appropriate.

Describe the behavior change, test evidence, and any specification updates in the pull request. Do not include generated build output in the repository.

By contributing, you agree to license your contribution under the project's [MIT license](LICENSE).
