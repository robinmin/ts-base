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
| `bun test` / `bun run test` | `NODE_ENV=test` for the package script | Hermetic coverage lane; scaffold dependency preparation uses frozen lockfiles in offline mode and network-install tests are not registered. |
| `bun run test:integration` | `NODE_ENV=test`, `TS_BASE_TEST_INTEGRATION=1` | Runs the full coverage lane plus the three network-backed scaffold-promotion tests. |
