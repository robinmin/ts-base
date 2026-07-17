---
template: feature-impl
schema_version: 1
name: "Convert lib mode to a workspace-based monorepo fallback"
description: ""
status: backlog
type: task
profile: standard
feature_id: B
parent_wbs: null
priority: P1
tags: []
dependencies: ["0029"]
created_at: "2026-07-16T12:55:00.000Z"
updated_at: "2026-07-16T12:55:00.000Z"
---

## 0030. Convert lib mode to a workspace-based monorepo fallback

### Background

Current `src-lib` is a flat publishable-library scaffold. Converting it to a workspace-based fallback makes the divergence path consistent with app/cli/mono and reduces setup complexity.

### Requirements

R1. Replace the flat `src-lib` scaffold with a workspace-based `src-lib` containing a single publishable package `packages/lib` and shared `tooling/typescript`.
R2. Preserve library-specific behavior: `exports`, `types`, `browser`, `sideEffects`, `files`, `peerDependencies.typescript`, release-please config, jsr config, build (`tsc` + ESM extension fixer), and `smoke:dist`.
R3. Use the unified workspace promotion path introduced in task 0029.
R4. Update `AGENTS-lib.md` and `docs/00_ADR-lib.md`.
R5. Update setup tests to verify lib mode promotion.

### Acceptance Criteria

```gherkin
Feature: Lib mode workspace fallback

  @core
  Scenario: R1 Workspace scaffold
    Given a fresh ts-base copy
    When setup runs with `--mode=lib`
    Then the promoted project has `packages/lib/src/`, `packages/lib/tests/`, and `tooling/typescript/`; no flat `src/` exists

  @core
  Scenario: R2 Library build and smoke
    Given a promoted lib-mode project
    When `bun run build` and `bun run smoke:dist` run
    Then both exit 0

  @core
  Scenario: R3 Tests pass
    Given a promoted lib-mode project
    When `bun run lint`, `bun run typecheck`, and `bun run test` run
    Then all exit 0
```

### Design

- Move current `src-lib/{index,internal,browser,types}.ts` and `tests/` into `src-lib/packages/lib/src/` and `src-lib/packages/lib/tests/`.
- Keep `release-please-config.json`, `.release-please-manifest.json`, `jsr.json` at the workspace root (they describe the single package).
- Root `package.json` becomes a workspace root that proxies scripts to `packages/lib`.
- `packages/lib/package.json` carries the publishable metadata: `exports`, `types`, `browser`, `sideEffects`, `files`, `peerDependencies`.
- Build scripts (`tsc` + `scripts/fix-dist-esm-extensions.ts`) live at the package level; root scripts filter through Bun workspace `--filter`.
- The unified `setupWorkspace` path moves `packages` and `tooling` to root; there is no `apps/` directory for lib mode.

### Plan

1. [ ] Design the exact `src-lib` workspace layout (root vs package scripts, build scripts location).
2. [ ] Create the new workspace-based `src-lib` scaffold.
3. [ ] Update `AGENTS-lib.md` and `docs/00_ADR-lib.md`.
4. [ ] Update setup tests for lib mode.
5. [ ] Run `bun run autofix && bun run spur-check` on ts-base.
6. [ ] Promote a fresh lib-mode project in isolation and verify build, smoke, lint, typecheck, test.
