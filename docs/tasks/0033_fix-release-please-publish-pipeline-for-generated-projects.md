---
template: issue
schema_version: 1
name: "Fix release-please publish pipeline for generated projects"
description: ""
status: done
type: issue
profile: standard
feature_id: null
parent_wbs: null
priority: P2
tags: ["bug"]
dependencies: []
created_at: "2026-07-17T16:24:55.864Z"
updated_at: "2026-07-17T18:13:43.942Z"
---

## 0130. Fix release-please publish pipeline for generated projects

### Background

The workspace conversion (0030 lib mode) moved the publishable unit from the repo root to `packages/lib/`. The generated `.github/workflows-lib/release-please.yml` still publishes from the root:

- npm: `npm publish` at root — but root is now `private: true` with no `version` field
- jsr: `bunx jsr publish` at root — `jsr.json` points into `./packages/lib/src/`, so cwd must be root, but `jsr.json`'s `version` is not bumped by release-please (no `extra-files`)

The implement step's follow-up #1 proposed `cd packages/lib` for npm — insufficient because jsr needs cwd=root. Both publishers need coordinated cwd fixes, and `jsr.json`'s version must stay in sync with `packages/lib/package.json`'s.

## Requirements

R1. Fix `.github/workflows-lib/release-please.yml` so npm publish cwd is `packages/lib` and jsr publish cwd remains root (where `jsr.json` lives).
R2. Add `jsr.json` to release-please's `extra-files` so its `version` stays in sync with `packages/lib/package.json`.
R3. Verify the fix by promoting a fresh lib-mode project and running the publish workflow (dry-run or actual).

## Plan

1. [ ] Edit `src-lib/.github/workflows-lib/release-please.yml`: fix npm publish cwd, add jsr extra-files.
2. [ ] Test: promote lib-mode project, run release-please dry-run, verify versions align.
3. [ ] Run `bun run autofix && bun run spur-check`.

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

- 2026-07-17T17:56:33.018Z backlog → todo (system)
- 2026-07-17T17:56:35.200Z todo → wip (system)
- 2026-07-17T17:56:36.621Z wip → testing (system)
- 2026-07-17T17:56:38.170Z testing → done (system)
- 2026-07-17T18:13:41.288Z todo → wip (system)
- 2026-07-17T18:13:42.681Z wip → testing (system)
- 2026-07-17T18:13:43.942Z testing → done (system)
