---
template: feature-impl
schema_version: 1
name: "Convert app mode to a workspace-based monorepo fallback"
description: ""
status: backlog
type: task
profile: standard
feature_id: B
parent_wbs: null
priority: P1
tags: []
dependencies: []
created_at: "2026-07-16T12:55:00.000Z"
updated_at: "2026-07-16T12:55:00.000Z"
---

## 0029. Convert app mode to a workspace-based monorepo fallback

### Background

Current `src-app` is a flat scaffold. `setup.ts` has a separate `setupFlat` path for app/lib and a `setupWorkspace` path for cli/mono. This task converts app mode to a small workspace, unifying the divergence path and sharing monorepo conventions.

### Requirements

R1. Replace the flat `src-app` scaffold with a workspace-based `src-app` that contains `apps/app` (the Bun server) and minimal supporting packages (`packages/config`, `packages/utils`) plus `tooling/typescript`.
R2. Refactor `scripts/divergence/setup.ts` to remove the `setupFlat` branch and promote app mode through the same workspace-aware function used by cli/mono.
R3. Preserve the current app behavior: Bun server with health endpoint, optional `config.ts` and `db.example.ts` flows, and the `--no-db`/`--no-config` cleanup flags.
R4. Update `AGENTS-app.md` and `docs/00_ADR-app.md` to describe the new workspace layout.
R5. Update `scripts/divergence/test-setup.ts` and root tests to verify app mode promotion.

### Acceptance Criteria

```gherkin
Feature: App mode workspace fallback

  @core
  Scenario: R1 Workspace scaffold
    Given a fresh ts-base copy
    When setup runs with `--mode=app`
    Then the promoted project has `apps/app/src/`, `packages/config/src/`, `packages/utils/src/`, and `tooling/typescript/`; no flat `src/` exists

  @core
  Scenario: R2 Build and test
    Given a promoted app-mode project
    When `bun install`, `bun run lint`, `bun run typecheck`, `bun run test`, and `bun run build` run
    Then all exit 0

  @core
  Scenario: R3 Cleanup flags still work
    Given a fresh ts-base copy
    When setup runs with `--mode=app --no-db`
    Then `apps/app/src/db.example.ts` is absent and the project still passes tests
```

### Design

- Model `src-app` after the existing `src-cli` workspace structure but with an app package instead of a CLI package.
- Keep `apps/app` as the runtime entry; `packages/config` and `packages/utils` are shared internal packages.
- Move root-level app scripts from the current `src-app` flat `package.json` to `apps/app/package.json` and root `package.json` workspace scripts.
- The `--no-db`/`--no-config` flags remove files from `apps/app/src/` and package dependencies from `apps/app/package.json`.
- `setupWorkspace` should accept a mode argument and source directory `src-${mode}`, then move `apps`, `packages`, and `tooling` to root, apply scope, and wire workflows.

### Plan

1. [ ] Design the exact `src-app` workspace layout and file moves.
2. [ ] Create the new workspace-based `src-app` scaffold.
3. [ ] Refactor `setup.ts` to a single workspace promotion path and add app mode support.
4. [ ] Update `AGENTS-app.md` and `docs/00_ADR-app.md`.
5. [ ] Update `scripts/divergence/test-setup.ts` and root tests.
6. [ ] Run `bun run autofix && bun run spur-check` on ts-base.
7. [ ] Promote a fresh app-mode project in isolation and verify lint/typecheck/test/build.
