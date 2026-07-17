---
template: issue
schema_version: 1
name: "Complete hermetic default test lane — move createRealRunner + fix fail-open"
description: ""
status: backlog
type: issue
profile: standard
feature_id: null
parent_wbs: null
priority: P2
tags: ["bug"]
dependencies: []
created_at: "2026-07-17T22:33:23.349Z"
updated_at: "2026-07-17T22:33:48.760Z"
---

## 0035. Complete hermetic default test lane — move createRealRunner + fix fail-open

### Background

Task 0032 added a `test:integration` lane and gated the three explicit `bun install` sites in `scripts/tests/divergence/test-setup.test.ts`. Review found R3 PARTIAL — the default lane is still non-hermetic because:

1. **Four `createRealRunner` tests** (lines 183-365) call network-capable `bun install --frozen-lockfile` through `scripts/divergence/test-setup.ts:93,161`. These were not moved to the integration lane.
2. **`scaffold-install.ts:16` `.nothrow()`** silently discards offline/frozen install failures. A cache miss or lock mismatch proceeds to symlink creation without error.
3. **Lane selection is fail-open**: `package.json:15` doesn't force the default flag to `0`; a missing/typoed `TS_BASE_TEST_INTEGRATION` assignment yields a green run without registering the three integration cases. No sentinel asserts their registration.

## Requirements

R1. Move all `createRealRunner` tests from the default lane to the `test:integration` lane (or replace with an injected/recording command executor that doesn't spawn real installs).
R2. Remove `.nothrow()` from `scripts/divergence/scaffold-install.ts:16` (or validate `exitCode` and throw with context: scaffold path, expected offline/frozen state, stderr).
R3. Force the default lane to set `TS_BASE_TEST_INTEGRATION=0` explicitly in `package.json:13`; add a sentinel test proving the integration command executes all three cases.
R4. Verify `bun run test` passes fully offline (no network access) and `bun run test:integration` runs all network-dependent tests.

## Plan

1. [ ] Move `createRealRunner` tests to integration lane (or inject executor for default-lane coverage).
2. [ ] Remove `.nothrow()` or validate exitCode in `scaffold-install.ts`.
3. [ ] Set `TS_BASE_TEST_INTEGRATION=0` in default `test` script; add sentinel.
4. [ ] Verify default lane hermeticity: `bun run test --offline` passes.
5. [ ] Run `bun run autofix && bun run spur-check`.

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
