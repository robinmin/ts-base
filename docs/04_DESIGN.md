---
doc: 04_DESIGN
owns: SURFACE — concrete shapes: every CLI command, flag, config key, env var, table, DTO
authority: derived
version: 1.3.0
derived_from: [00_ADR, 01_PRD]
owner: maintainers
updated_at: 2026-11-08
read_before: command, flag, env var, or schema changes
edit_rules: 99 §6.5
sync: [T3]
---

# Design

## Root test command surface

| Command | Environment | Behavior |
|---|---|---|
| `bun test` | `TS_BASE_TEST_INTEGRATION` absent | Hermetic coverage lane; install-capable tests are not registered and no lifecycle script runs. |
| `bun run test` | `NODE_ENV=test`, `TS_BASE_TEST_INTEGRATION=0` | Requires installed scaffold dependencies. Pretest creates local `@SCOPE/*` workspace symlinks and the test run makes no installs. |
| `bun run test:integration` | `NODE_ENV=test`, `TS_BASE_TEST_INTEGRATION=1` | Installs the app, CLI, and monorepo scaffold dependencies with `--frozen-lockfile`, then runs the coverage suite and all install-capable generated-project tests. Invalid lane values fail before tests register. |

## Promoted project surface

Everything below is written into the generated project by `bun run setup` and is not present in the template root.

| Surface | Contract |
|---|---|
| Root `test` | One universal `NODE_ENV=test bun test --coverage --reporter=dots` run over every workspace: one test round, dots output, and the single `.coverage/lcov.info` the `coverage-gate` Spur rule reads. |
| Root `test:full` | The same single run with `--update-snapshots` and the text reporter. |
| Gate verbosity | `test-pre-check` / `test-post-check` pass `--no-logo` and no `--verbose`, so `bun run spur-check` prints dots plus a one-line rule summary; the `:full` pair passes `--verbose` (logo + per-rule streaming). |
| Coverage ordering | Both post-check variants only run the rule: the chain's `test` / `test:full` immediately before them already wrote the root lcov. |
| Workspace `bunfig.toml` | `coverageThreshold` mirrors the root threshold for package-local runs, and `coveragePathIgnorePatterns = ["../**"]` keeps a workspace dependency's uncovered code from failing the depending workspace's gate. |
| Setup `--no-db` | App mode removes the SQLite example and its corresponding test. |
| `.spur/config.yaml` `name` | Written as a quoted YAML string containing the promoted package name. |
| Monorepo web RPC | Leave `VITE_API_URL` unset to use Vite's same-origin `/rpc` proxy to the local API on port 3000. Set it when deploying to an explicit browser endpoint. |
| Library emit | The ESM extension fixer rewrites relative specifiers in emitted JavaScript and declarations. |
| `.spur/rules/quality/coverage-gate.yaml` `include` | Rewritten per mode: `apps/**/src/**` + `packages/**/src/**` (app/cli/mono) or `packages/**/src/**` (lib); the template's `scripts/**` + per-scaffold globs match nothing once promoted. |
| Generated-project `prepare` | `lefthook install`; the temp-copy integration lane passes `PROTO_TRUSTED_PATHS=<project>` so proto loads its trusted-only plugins (biome, cog, lefthook) there. |

## Toolchain and dependency surfaces

| Surface | Contract |
|---|---|
| Root and scaffold `packageManager` | `bun@1.5.0`. |
| `.prototools` | Bun `1.5.0`, Biome `2.6.12`, cocogitto `7.0.0`, Lefthook `2.3.3`. |
| TypeScript | `~7.1.2` in the template root and every scaffold root; no generated mode relies on an inherited `tsc`. |
| Library peer range | `src-lib/packages/lib` accepts TypeScript `>=5.4 <8` (ADR-006); consumers are not forced onto the scaffold compiler major. |
| Monorepo DB peer range | `src-monorepo/packages/db` keeps Bun `>=1.3` as its compatibility floor; this is not the development-tool pin. |
| Lockfiles | `bun.lock` exists at the template root and in all four scaffolds, including `src-lib/bun.lock`. |
| Scaffold `@biomejs/biome` | Every scaffold root declares `@biomejs/biome` `2.6.12` so a promoted project lints without a proto shim — generated CI installs only Bun. |
| `.prototools` trust | Proto ignores `plugins.tools` (biome, cog, lefthook) until the config is trusted; `proto trust .prototools` precedes `proto use` in the quick start, and `PROTO_TRUSTED_PATHS` covers the integration lane. |
| `biome.json` `files.includes` | `!**/*.md` keeps formatter writes out of tool-owned Markdown task/feature corpus and preserves Biome 2.5's effective Markdown scope. YAML remains checked. |

## Spur project configuration

| Key / path | Contract |
|---|---|
| `.spur/config.yaml` `agent` | Omitted. Agent roles and executors inherit `~/.config/spur/config.yaml`. |
| `.spur/config.yaml` `workflows` / `.spur/workflows/` | No project workflow path or directory is registered; stock workflows resolve from the installed Spur package. |
| `.spur/config.yaml` `rules.paths` | `.spur/rules/**/*.yaml`; local files shadow matching global/bundled paths and presets disable inherited rules that target other architectures. |
| Resolved presets | `recommended-pre-check`: 25 rules; `recommended-post-check`: 2; `strict-check`: 6; `rg-migration`: 1. |
| Rule source scope | `scripts/` plus nested `src-app`, `src-cli`, `src-lib`, and `src-monorepo` workspaces. |
