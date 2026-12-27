# Changelog

## 0.1.2

- Package name scoped to `@core-dev-group/balans` for the first public npm release; CLI command remains `balans`.
- Updated installation and ESM import documentation to use the organization scope.
- No changes to the language, simulator, report schema or zero-runtime-dependency design.

## 0.1.1

- npm release metadata and installation documentation, including the hosted Playground and GitHub logo.
- Clean build and prepublish validation; executable CLI and ESM import verified from the package tarball.
- Language, simulator, report schema 0.1.0 and runtime dependency count remain unchanged.

## 0.1.0

### Language core
- Indentation-based `.econ` grammar, resource bounds, immutable params, faucets, sinks, conditional rules, simulation statements and assertions.
- TypeScript lexer, parser, source spans, AST and formatted diagnostics (E1xx/E2xx).

### Static validation
- Global symbol table, expression type checks, calendar/tick normalization and semantic diagnostics E301–E310.
- Nonfatal warnings for unused parameters and unreachable scheduled flows.
- Public `validate` and `check` APIs.

### Simulation
- Deterministic Mulberry32 with SplitMix32 per-run seed derivation.
- Ordered faucets, sinks and rules, immediate resource clamping, short-circuit evaluation, and work-budget guards.
- Terminal min/max/average, R-7 p50/p95, end-of-step bankruptcy rate, assertion evaluation and optional timeline sampling.
- Runtime diagnostics E401–E405; JSON reports with schema version 0.1.0.
- Public `simulate`, `run`, `formatReportJson`, `createPrng` and `deriveRunSeed` APIs.

### CLI and documentation
- `balans check`, `balans run`, `balans init`, help/version, JSON, timeline and max-budget flags.
- Exit status 1 for failed assertions with complete report retained; distinct usage/file error status 2.
- Public passing Idle Tycoon and Gacha Pity examples alongside the intentional failing RPG Shop.
- GitHub Actions workflow for Node 20 and 22; README and contributing guide.
- MIT license; zero runtime dependencies.
