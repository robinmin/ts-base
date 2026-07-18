---
template: issue
schema_version: 1
name: "Fix per-package bunfig.toml coverage gate for workspace modes"
description: ""
status: done
type: issue
profile: standard
feature_id: null
parent_wbs: null
priority: P2
tags: ["bug"]
dependencies: []
created_at: "2026-07-17T16:24:57.229Z"
updated_at: "2026-07-18T15:48:40.842Z"
---

## 0034. Fix per-package bunfig.toml coverage gate for workspace modes

### Background

The workspace conversion (0030 lib mode, 0029 app mode) moved `bun test` invocations from the repo root into per-package directories (`packages/lib/`, `apps/app/`). The `bunfig.toml` with `coverageThreshold` lives only at the promoted root, but Bun does **not** walk up parent directories for `bunfig.toml` — it resolves relative to the **invocation cwd** (the package dir in a `--filter` proxy). This makes the 90/90 coverage gate silently vacuous in ALL workspace modes (app, cli, lib, mono).

Confirmed on Bun 1.3.14 against a tree mirroring the promoted lib shape:

- Root `bun run test` with threshold `0.99` and actual coverage 50% → exit 0 (gate never fires)
- Same tree with `bunfig.toml` copied into `packages/lib/` → exit 1 (gate fires)

The flat layout (pre-0029 app, pre-0030 lib) ran `bun test` at the root where `bunfig.toml` lived, so the threshold applied. No scaffold currently ships a package-level `bunfig.toml` — the gate is broken for every workspace project generated from this template.

### Requirements

R1. Ship a `bunfig.toml` with `coverageThreshold` in every scaffold package (`src-app/apps/app/`, `src-cli/apps/cli/`, `src-lib/packages/lib/`, `src-monorepo/packages/{api,config,db,utils}/`).
R2. Add a negative-control test: a deliberately uncovered function must cause `bun run test` to fail in a promoted project.
R3. Update `AGENTS-lib.md` Testing section: remove the "in aggregate" claim; document that Bun 1.3.14 enforces thresholds per-file (not per aggregate).
R4. Run `bun run autofix && bun run spur-check`.

### Acceptance Criteria

```gherkin
Feature: Per-package coverage gate

  @core
  Scenario: Uncovered function fails the gate
    Given a package with bunfig.toml coverageThreshold 0.99
    And a source file with an uncovered function
    When bun test runs
    Then it exits 1

  @core
  Scenario: Fully covered function passes the gate
    Given a package with bunfig.toml coverageThreshold 0.9
    And a source file with all functions covered
    When bun test runs
    Then it exits 0
```

### Design

Bun resolves `bunfig.toml` from the invocation cwd, not by walking parent directories. In workspace `--filter` mode, each package's test script runs with cwd=package-dir. Without a per-package `bunfig.toml`, the coverage threshold is silently ignored.

Fix: copy the same `bunfig.toml` content (coverageThreshold 90/90, coverageSkipTestFiles, pathIgnorePatterns) into every scaffold package and app that has a `test` script.

### Plan

1. [x] Add per-package `bunfig.toml` with `coverageThreshold = { lines = 0.9, functions = 0.9 }` to every scaffold package.
2. [x] Add negative-control test: insert a deliberately uncovered function into a promoted project, assert `bun run test` exits 1.
3. [x] Update `AGENTS-{app,cli,lib,mono}.md` to correct the "in aggregate" claim.
4. [x] Run `bun run autofix && bun run spur-check`.

### Root Cause

Bun 1.3.14 resolves `bunfig.toml` relative to the invocation cwd, not by walking parent directories. Workspace `--filter` mode runs `bun test` inside each package directory. The root-level `bunfig.toml` is invisible to these invocations, making the coverage threshold silently vacuous.

### Solution

- `src-app/apps/app/bunfig.toml:5` — coverageThreshold 90/90 for app package
- `src-app/packages/config/bunfig.toml:5` — same for config package
- `src-app/packages/utils/bunfig.toml:5` — same for utils package
- `src-cli/apps/cli/bunfig.toml:5`, `src-cli/packages/utils/bunfig.toml:5` — cli scaffold
- `src-monorepo/{apps/cli,apps/server,apps/web,packages/api,packages/config,packages/db,packages/utils}/bunfig.toml` — monorepo (7 files)
- `src-lib/packages/lib/bunfig.toml:5` — already present from commit `6bb5b2b`
- `AGENTS-app.md:88`, `AGENTS-cli.md:99`, `AGENTS-mono.md:107` — replaced "in aggregate" with per-package cwd claim
- `scripts/tests/divergence/test-setup.test.ts:640-670` — negative-control + positive-control tests

### Testing

- `bun run autofix` — clean (biome + tsc)
- `bun run spur-check` — 227 tests pass, 0 fail; 15 pre-check + 2 post-check rules pass
- Negative-control test: `bun test` with uncovered function and threshold 0.99 → exit 1 ✓
- Positive-control test: `bun test` with full coverage and threshold 0.9 → exit 0 ✓
- Coverage: N/A (config file addition, no source-code coverage applicable)

### Review

| Priority | Finding | Resolution |
| ---------- | --------- | ------------ |
| P1 | (none) | — |
| P2 | (none) | — |
| P3 | (none) | — |
| P4 | Task R3 mentioned only AGENTS-lib.md but app/cli/mono had the same stale claim | Extended fix to all four mode docs |

**Disposition:** PASS — all requirements met, all quality gates green.

### References

- Commit `6bb5b2b` — original lib-mode bunfig.toml fix (task 0130)
- Bun 1.3.14 `bunfig.toml` resolution: cwd-relative, no parent walk

### History

- 2026-07-17T17:56:46.651Z backlog → todo (system)
- 2026-07-17T17:56:47.964Z todo → wip (system)
- 2026-07-17T17:56:49.517Z wip → testing (system)
- 2026-07-17T17:56:50.802Z testing → done (system)
- 2026-07-17T18:13:45.188Z todo → wip (system)
- 2026-07-17T18:13:46.521Z wip → testing (system)
- 2026-07-17T18:13:48.018Z testing → done (system)
- 2026-07-18T15:48:38.050Z todo → wip (system)
- 2026-07-18T15:48:39.414Z wip → testing (system)
- 2026-07-18T15:48:40.842Z testing → done (system)
