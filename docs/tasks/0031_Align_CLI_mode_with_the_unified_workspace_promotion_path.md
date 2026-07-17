---
template: feature-impl
schema_version: 1
name: "Align CLI mode with the unified workspace promotion path"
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

## 0031. Align CLI mode with the unified workspace promotion path

### Background

`src-cli` is already a workspace-based scaffold but is promoted by a separate `setupWorkspace` branch. After task 0029 refactors setup to a single unified workspace path, CLI mode should use that path.

### Requirements

R1. Restructure `src-cli` if needed so it matches the unified workspace layout (`apps/cli`, `packages/utils`, `tooling/typescript`, root `package.json` with workspaces).
R2. Ensure `setup.ts` promotes CLI mode through the same unified workspace function as app/lib/mono.
R3. Preserve CLI behavior: Commander-based CLI, shared `packages/utils`, build, tests.
R4. Update `AGENTS-cli.md` and `docs/00_ADR-cli.md` if the layout changes.
R5. Update setup tests to verify CLI mode promotion through the unified path.

### Acceptance Criteria

```gherkin
Feature: CLI mode unified workspace path

  @core
  Scenario: R1 Unified promotion
    Given a fresh ts-base copy
    When setup runs with `--mode=cli`
    Then the promoted project is produced by the same workspace promotion function as app/lib/mono

  @core
  Scenario: R2 Build and test
    Given a promoted cli-mode project
    When `bun install`, `bun run lint`, `bun run typecheck`, `bun run test`, and `bun run build` run
    Then all exit 0
```

### Design

- If `src-cli` already has `apps/cli`, `packages/utils`, and `tooling/typescript`, minimal file changes may be needed.
- The main change is in `setup.ts`: remove the special-cased `mode === 'cli' || mode === 'mono'` branch and pass `cli` through the generalized workspace promoter.
- Keep the `src-cli`/`src-monorepo` tooling symlink resolution if needed, or generalize it.
- If `src-cli` packages differ from the unified convention (e.g., no `packages/config`), allow mode-specific package sets.

### Plan

1. [ ] Audit current `src-cli` against the unified workspace layout.
2. [ ] Restructure `src-cli` if necessary.
3. [ ] Refactor `setup.ts` so `cli` mode uses the unified workspace path.
4. [ ] Update `AGENTS-cli.md` and `docs/00_ADR-cli.md` if needed.
5. [ ] Update setup tests.
6. [ ] Run `bun run autofix && bun run spur-check` on ts-base.
7. [ ] Promote a fresh cli-mode project in isolation and verify lint/typecheck/test/build.
