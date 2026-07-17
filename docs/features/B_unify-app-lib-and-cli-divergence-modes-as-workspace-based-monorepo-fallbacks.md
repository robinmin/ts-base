---
schema_version: 1
id: "B"
name: "Unify app, lib, and CLI divergence modes as workspace-based monorepo fallbacks"
status: backlog
priority: P1
tags: []
created_at: "2026-07-16T12:55:00.000Z"
updated_at: "2026-07-16T12:55:00.000Z"
---

# B: Unify app, lib, and CLI divergence modes as workspace-based monorepo fallbacks

## Goal

Convert the remaining flat/special-case divergence modes (`app`, `lib`, and `cli`) into workspace-based projects so that `ts-base` has a single, unified setup path. Generated projects for these modes become small monorepos (or single-package workspaces) that share the same conventions as the full monorepo mode: Bun workspaces, scoped packages, shared tooling, and dependency-aware scripts.

## Scope

### In scope

- Replace the flat `src-app` and `src-lib` scaffolds with workspace-based `src-app` and `src-lib`.
- Refactor `src-cli` to use the same unified workspace promotion path as the other modes.
- Refactor `scripts/divergence/setup.ts` to remove the separate `setupFlat` path and promote any mode via a single workspace-aware function.
- Update per-mode `AGENTS-<mode>.md` and `docs/00_ADR-<mode>.md` to describe the new workspace layout.
- Update `scripts/divergence/test-setup.ts` and root tests to verify each mode after promotion.
- Preserve the existing behavior of generated projects (app is a Bun server, lib is a publishable package, cli is a Commander CLI).

### Out of scope

- Changes to the locked `src-monorepo` app/package topology (Feature A).
- Convergence workflow changes.
- `.github/workflows/` changes.
- Writes to `~/xprojects/ts-libs`.

## Acceptance Criteria

```gherkin
Feature: Unified workspace-based divergence modes

  @core
  Scenario: App mode promotes to a workspace
    Given the operator runs `bun run setup --mode=app`
    When setup completes
    Then the generated project has `apps/` and `packages/` directories, no flat `src/`, and passes lint, typecheck, test, and build

  @core
  Scenario: R1 Workspace scaffold
    Given a fresh ts-base copy
    When setup runs with --mode=app
    Then the promoted project has apps/app/src/, packages/config/src/, packages/utils/src/, and tooling/typescript/; no flat src/ exists

  @core
  Scenario: R2 Build and test
    Given a promoted app-mode project
    When bun install, bun run lint, bun run typecheck, bun run test, and bun run build run
    Then all exit 0

  @core
  Scenario: R3 Cleanup flags still work
    Given a fresh ts-base copy
    When setup runs with --mode=app --no-db
    Then apps/app/src/db.example.ts is absent and the project still passes tests

  @core
  Scenario: Lib mode promotes to a workspace
    Given the operator runs `bun run setup --mode=lib`
    When setup completes
    Then the generated project has a single publishable `packages/lib` workspace, no flat `src/`, and passes build, smoke:dist, and tests

  @core
  Scenario: R2 Library build and smoke
    Given a promoted lib-mode project
    When bun run build and bun run smoke:dist run
    Then both exit 0

  @core
  Scenario: R3 Tests pass
    Given a promoted lib-mode project
    When bun run lint, bun run typecheck, and bun run test run
    Then all exit 0

  @core
  Scenario: CLI mode uses the unified promotion path
    Given the operator runs `bun run setup --mode=cli`
    When setup completes
    Then the generated project is promoted by the same workspace path as app/lib/mono and passes lint, typecheck, test, and build

  @core
  Scenario: R1 Unified promotion
    Given a fresh ts-base copy
    When setup runs with --mode=cli
    Then the promoted project is produced by the same workspace promotion function as app/lib/mono
```

## Tasks

| WBS | Task | Status |
| --- | ---- | ------ |
| 0029 | Convert app mode to a workspace-based monorepo fallback | Backlog |
| 0030 | Convert lib mode to a workspace-based monorepo fallback | Backlog |
| 0031 | Align CLI mode with the unified workspace promotion path | Backlog |

## Notes

- The shared setup refactor lives in task 0029 because app mode is the first to be converted.
- Task 0030 and 0031 depend on the unified workspace promotion path introduced in 0029.
- Library mode is the most involved because it must preserve publishable-package concerns (release-please, jsr, dist build, smoke tests).
- The full monorepo mode (`src-monorepo`) is not changed; this feature only makes the other modes workspace-shaped.
