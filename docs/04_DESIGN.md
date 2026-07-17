---
doc: 04_DESIGN
owns: SURFACE — concrete shapes: every CLI command, flag, config key, env var, table, DTO
authority: derived
version: 1.0.0
derived_from: [00_ADR, 01_PRD]
owner: maintainers
updated_at: 2026-07-17
read_before: command, flag, env var, or schema changes
edit_rules: 99 §6.5
sync: [T3]
---

# Design

## Root test command surface

| Command | Environment | Behavior |
|---|---|---|
| `bun test` | `TS_BASE_TEST_INTEGRATION` absent | Hermetic coverage lane; install-capable tests are not registered and no lifecycle script runs. |
| `bun run test` | `NODE_ENV=test`, `TS_BASE_TEST_INTEGRATION=0` | Hermetic coverage lane; pretest creates local `@SCOPE/*` workspace symlinks without spawning `bun install`. |
| `bun run test:integration` | `NODE_ENV=test`, `TS_BASE_TEST_INTEGRATION=1` | Explicitly installs all scaffold dependencies with `--frozen-lockfile`, then runs the full coverage lane plus every install-capable generated-project test. Invalid lane values fail before tests register. |
