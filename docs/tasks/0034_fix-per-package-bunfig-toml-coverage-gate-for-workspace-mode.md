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
updated_at: "2026-07-17T18:13:48.018Z"
---

## 0034. Fix per-package bunfig.toml coverage gate for workspace modes

### Background

The workspace conversion (0030 lib mode, 0029 app mode) moved `bun test` invocations from the repo root into per-package directories (`packages/lib/`, `apps/app/`). The `bunfig.toml` with `coverageThreshold` lives only at the promoted root, but Bun does **not** walk up parent directories for `bunfig.toml` — it resolves relative to the **invocation cwd** (the package dir in a `--filter` proxy). This makes the 90/90 coverage gate silently vacuous in ALL workspace modes (app, cli, lib, mono).

Confirmed on Bun 1.3.14 against a tree mirroring the promoted lib shape:

- Root `bun run test` with threshold `0.99` and actual coverage 50% → exit 0 (gate never fires)
- Same tree with `bunfig.toml` copied into `packages/lib/` → exit 1 (gate fires)

The flat layout (pre-0029 app, pre-0030 lib) ran `bun test` at the root where `bunfig.toml` lived, so the threshold applied. No scaffold currently ships a package-level `bunfig.toml` — the gate is broken for every workspace project generated from this template.

## Requirements

R1. Ship a `bunfig.toml` with `coverageThreshold` in every scaffold package (`src-app/apps/app/`, `src-cli/apps/cli/`, `src-lib/packages/lib/`, `src-monorepo/packages/{api,config,db,utils}/`).
R2. Add a negative-control test: a deliberately uncovered function must cause `bun run test` to fail in a promoted project.
R3. Update `AGENTS-lib.md` Testing section: remove the "in aggregate" claim; document that Bun 1.3.14 enforces thresholds per-file (not per aggregate).
R4. Run `bun run autofix && bun run spur-check`.

## Plan

1. [ ] Add per-package `bunfig.toml` with `coverageThreshold = { line = 0.9, function = 0.9 }` to every scaffold package.
2. [ ] Add negative-control test: insert a deliberately uncovered function into a promoted project, assert `bun run test` exits 1.
3. [ ] Update `AGENTS-lib.md:98` to correct the "in aggregate" claim.
4. [ ] Run `bun run autofix && bun run spur-check`.

### Requirements

<!-- R-numbered expectations for the fix. Include repro/expected behavior if it helps traceability. -->

### Acceptance Criteria

<!-- Given/When/Then regression scenario or checklist proving the bug is fixed. -->

### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

### Design

<!-- Fix approach and tradeoffs. Keep this short unless the issue changes architecture. -->

### Plan

<!-- Ordered debugging/fix checklist. Fill before moving to todo/wip. -->

### Root Cause

<!-- Verified underlying cause with file:line evidence. Fill once reproduced/isolated. -->

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: regression command(s), outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History

- 2026-07-17T17:56:46.651Z backlog → todo (system)
- 2026-07-17T17:56:47.964Z todo → wip (system)
- 2026-07-17T17:56:49.517Z wip → testing (system)
- 2026-07-17T17:56:50.802Z testing → done (system)
- 2026-07-17T18:13:45.188Z todo → wip (system)
- 2026-07-17T18:13:46.521Z wip → testing (system)
- 2026-07-17T18:13:48.018Z testing → done (system)
