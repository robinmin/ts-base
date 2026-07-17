---
template: issue
schema_version: 1
name: "Isolate network installs behind a test:integration lane"
description: ""
status: backlog
type: issue
profile: standard
feature_id: null
parent_wbs: null
priority: P2
tags: ["bug"]
dependencies: []
created_at: "2026-07-17T04:57:53.739Z"
updated_at: "2026-07-17T04:58:43.313Z"
---

## 0129. Isolate network installs behind a test:integration lane

### Background
`scripts/tests/divergence/test-setup.test.ts` runs real `bun install` over the network at three sites (lines 330, 357, 378) inside the default `bun test` lane. The 0029 review (F1, P3) observed a transient `1 fail` on a cold-cache first run that did not reproduce in 16 subsequent runs — the suite is non-hermetic. R5 of 0029 also raised per-run cost by adding the app-mode build gate.

## Requirements

R1. Move the three `bun install` sites in `scripts/tests/divergence/test-setup.test.ts` (lines 330, 357, 378) behind a `test:integration` lane that is NOT invoked by the default `bun test` or `bun run test` scripts.
R2. Add a `test:integration` script to the root `package.json` that runs the integration-lane tests with the same coverage reporter as `test`.
R3. Keep the default `bun test` lane hermetic — no network access, no `bun install` subprocess, frozen-lockfile only.
R4. Document the lane split in `AGENTS.md` (root) under "Testing" so contributors know when to run `test:integration` (e.g. before merging scaffold-promotion changes, before tagging).

## Acceptance Criteria

```gherkin
Feature: Hermetic default test lane

  @core
  Scenario: R1 Lane split
    Given scripts/tests/divergence/test-setup.test.ts
    When the default `bun test` runs
    Then no `bun install` subprocess is spawned and the suite passes offline

  @core
  Scenario: R2 Integration lane
    Given a contributor wants to verify scaffold promotion
    When they run `bun run test:integration`
    Then the three network-install sites run and the suite passes
```

## Plan

1. [ ] Introduce a `bun-test-integration` filter (e.g. via `describe.skip` or a separate test file pattern) that gates the three network-install sites.
2. [ ] Add `test:integration` script to root `package.json`.
3. [ ] Verify default `bun test` is hermetic (`--offline` or no network).
4. [ ] Update `AGENTS.md` Testing section.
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
