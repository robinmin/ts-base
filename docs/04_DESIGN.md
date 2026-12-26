---
doc: 04_DESIGN
owns: SURFACE — concrete shapes: every CLI command, flag, config key, env var, table, DTO
authority: derived
version: 1.5.0
derived_from: [00_ADR, 01_PRD]
owner: maintainers
updated_at: 2026-12-26
read_before: command, flag, env var, or schema changes
edit_rules: 99 §6.5
sync: [T3]
---

# Design

## Shared release scripts

The template and all four generated roots expose `bun run bump-ver <version>` and `bun run drop-tags <version>`. The template targets `ts-base`. In generated projects, replace `my-project` in both scripts with the Spur builder package ID before use. The first command commits and tags the version bump. The second deletes the local release tag.

For generated libraries, let Release Please manage releases from Conventional Commits. Use the manual scripts only for a separately managed release or local tag cleanup. Before a manual release, reconcile `packages/lib/package.json`, `jsr.json`, and `.release-please-manifest.json` and check for an existing release PR or tag.

## Root test command surface

| Command | Environment | Behavior |
|---|---|---|
| `bun test` | `TS_BASE_TEST_INTEGRATION` absent | Hermetic coverage lane; install-capable tests are not registered and no lifecycle script runs. |
| `bun run bootstrap` | — | Frozen root `bun install` followed by `TS_BASE_TEST_INTEGRATION=1` `ensure-scaffold-installs`; a failing install exits nonzero naming the scaffold. |
| `bun run test` | `NODE_ENV=test`, `TS_BASE_TEST_INTEGRATION=0` | Requires installed scaffold dependencies. Pretest creates local `@SCOPE/*` workspace symlinks and the test run makes no installs. |
| `bun run test:integration` | `NODE_ENV=test`, `TS_BASE_TEST_INTEGRATION=1` | Installs the app, CLI, and monorepo scaffold dependencies with `--frozen-lockfile`, then runs the coverage suite and all install-capable generated-project tests. Invalid lane values fail before tests register. |
| Integration first-use probes | The install-capable lane installs the generated lib tarball with Bun in a temporary NodeNext consumer and checks both exports with `tsc --noEmit` and system Node. The web probe routes `/rpc/list` through Vite to an ephemeral Bun API. |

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
| Promotion safety | `scripts/divergence/setup.ts` preflights missing inputs and destination collisions, stages the promoted tree in a sibling temp directory, then publishes path-level changes with reverse-order restoration on a failed apply. |
| Generated project `bun.lock` | Promoted from `src-<mode>/bun.lock`; only workspace identity is rewritten (`@SCOPE/` → `@<scope>/`, root workspace name → project name), external package tuples and integrity metadata preserved. App `--no-config` also drops the `packages/config` workspace, its dependency edge and its workspace locator; `--no-db` is lock-neutral. |
| Scoped rewrite formatting | `bun run format` (the promoted project's installed Biome) normalizes import order after `@<scope>/` rewriting; no setup-side import reordering runs. |
| `.spur/config.yaml` `name` | Written as a quoted YAML string containing the promoted package name. |
| Monorepo web RPC | Leave `VITE_API_URL` unset to use Vite's same-origin `/rpc` proxy to the local API on port 3000. Set it when deploying to an explicit browser endpoint. |
| Library emit | The ESM extension fixer rewrites relative specifiers in emitted JavaScript and declarations. |
| `.spur/rules/quality/coverage-gate.yaml` `include` | Rewritten per mode: `apps/**/src/**` + `packages/**/src/**` (app/cli/mono) or `packages/**/src/**` (lib); the template's `scripts/**` + per-scaffold globs match nothing once promoted. |
| Generated-project `hooks:install` | `lefthook install` as an explicit developer command; `bun install` runs no hook, so a Bun-only runner installs without Lefthook. The temp-copy integration lane passes `PROTO_TRUSTED_PATHS=<project>` when `bun run hooks:install` runs there. |
| Template CI | `.github/workflows/template-ci.yml` runs lint, integration tests and four-mode setup checks on pull requests, pushes to `main`, `v*` tags and manual dispatch. Setup replaces this workflow with the selected scaffold workflows. |
| Generated CI | Every `workflows-{app,cli,lib,mono}` CI template uses unfiltered `push`/`pull_request`, `actions/checkout@v7.0.1`, and `oven-sh/setup-bun@v2.2.0` with no `bun-version` input (setup-bun reads `packageManager` from the root manifest). Each covers install, lint, test, and build; lib CI and the release build run `smoke:dist`. |
| Generated library release | `googleapis/release-please-action@v5.0.4` runs only on the repository's default branch (or `workflow_dispatch`), keeps the path-scoped `release-please-config.json`, and publishes only when `packages/lib--release_created` is true. Only the npm publish step maps `NPM_TOKEN` to `NODE_AUTH_TOKEN` and sets `NPM_CONFIG_USERCONFIG` to a temporary file referencing that variable for `registry.npmjs.org`. |

## Convergence command surface

| Surface | Contract |
|---|---|
| `converge scan` | `--from <path> --mode <app\|lib\|cli\|mono>`, optional `--type`, `--review-dir`, `--review-id`, `--code-root`, `--code-max-bytes`, `--code-max-candidates`; writes the review JSON/Markdown whose copy proposals carry evidence built from the classified scan snapshot. |
| Copy proposal `copyEvidence` | `{ sourceDigest, outputDigest, expectedDestinationDigest }` (optional for legacy artifacts): SHA-256 hex of the classified source snapshot, of the rendered output bytes (trailing-newline normalized plus the `supported-modes` annotation on mode-specific candidates), and of the reviewed destination content (`null` when absent). Source contents are never persisted. |
| `converge apply` | `--review <review.json> --approve <candidate-id[,candidate-id]>`; requires a matching `targetRoot`. Legacy or stale evidence (source changed, rendered output differs, destination changed, or non-canonical destination) blocks that candidate with exit 2 and a diagnostic naming the candidate and the `converge scan` rescan action; independent approvals still apply. A destination already equal to the approved output is an idempotent skip with unchanged bytes. |
| Canonical copy destinations | `.claude/skills/<name>/SKILL.md`, `.claude/commands/<name>.md`, `.claude/imported-configs/<name>.md`. Apply requires a source inside the reviewed project and a canonical path matching the candidate's proposed change. Existing destination files must be regular files with directory parents. |

## Toolchain and dependency surfaces

| Surface | Contract |
|---|---|
| Root and scaffold `packageManager` | `bun@1.5.0`. |
| `.prototools` | Bun `1.5.0`, Biome `2.6.12`, cocogitto `7.0.0`, Lefthook `2.3.3`. |
| Scaffold `package.json` → `catalog` | Each of `src-app`, `src-cli`, `src-lib`, and `src-monorepo` owns one top-level map of external package names to semver specs. The root and private workspaces use `catalog:` for external runtime, development, and optional dependencies. Internal links use `workspace:*`. |
| Shared tools | Each scaffold catalog matches the template root's `devDependencies` for TypeScript, Biome, and Bun types. The library workspace root owns its Bun types so the npm package manifest stays portable. |
| Library peer range | `src-lib/packages/lib` accepts TypeScript `>=5.4 <8` (`docs/00_ADR-lib.md` ADR-006); consumers are not forced onto the scaffold compiler major. |
| Monorepo DB peer range | `src-monorepo/packages/db` keeps Bun `>=1.3` as its compatibility floor; this is not the development-tool pin. |
| Lockfiles | `bun.lock` exists at the template root and in all four scaffolds, including `src-lib/bun.lock`. |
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
