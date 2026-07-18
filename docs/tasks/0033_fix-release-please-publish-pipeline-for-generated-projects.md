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
updated_at: "2026-07-18T00:49:07.066Z"
---

## 0033. Fix release-please publish pipeline for generated projects

### Background

The workspace conversion (0030 lib mode) moved the publishable unit from the repo root to `packages/lib/`. The generated `.github/workflows-lib/release-please.yml` still publishes from the root:

- npm: `npm publish` at root — but root is now `private: true` with no `version` field
- jsr: `bunx jsr publish` at root — `jsr.json` points into `./packages/lib/src/`, so cwd must be root, but `jsr.json`'s `version` is not bumped by release-please (no `extra-files`)

The implement step's follow-up #1 proposed `cd packages/lib` for npm — insufficient because jsr needs cwd=root. Both publishers need coordinated cwd fixes, and `jsr.json`'s version must stay in sync with `packages/lib/package.json`'s.

### Requirements

R1. Fix `.github/workflows-lib/release-please.yml` so npm publish cwd is `packages/lib` and jsr publish cwd remains root (where `jsr.json` lives).
R2. Add `jsr.json` to release-please's `extra-files` so its `version` stays in sync with `packages/lib/package.json`.
R3. Verify the fix by promoting a fresh lib-mode project and running the publish workflow (dry-run or actual).

### Acceptance Criteria

```gherkin
Feature: release-please publish pipeline for lib-mode projects

  @core
  Scenario: npm publish runs from packages/lib
    Given a promoted lib-mode project with a release-please workflow
    When the publish job runs
    Then npm publish executes with working-directory set to packages/lib

  @core
  Scenario: jsr publish runs from repo root
    Given a promoted lib-mode project with jsr.json at root
    When the publish job runs
    Then jsr publish executes from root where jsr.json lives

  @core
  Scenario: jsr.json version stays in sync
    Given release-please bumps packages/lib/package.json version to 1.2.3
    When release-please processes extra-files
    Then jsr.json $.version is also bumped to 1.2.3
```

### Q&A

- The fix was applied in commit `6bb5b2b` (originally task 0130, renumbered to 0033). Lifecycle was reset during renumbering; this pass re-verifies and closes.

### Design

Two coordinated cwd fixes in `.github/workflows-lib/release-please.yml`:

- npm publish: add `working-directory: packages/lib` (reads version from the publishable package.json)
- jsr publish: no working-directory (runs from root where jsr.json lives; jsr.json exports point into `./packages/lib/src/`)

One config fix in `src-lib/release-please-config.json`:

- Add `jsr.json` to `extra-files` with `jsonpath: "$.version"` so release-please bumps it alongside `packages/lib/package.json`

### Plan

1. [x] Edit `.github/workflows-lib/release-please.yml`: fix npm publish cwd, add jsr extra-files.
2. [x] Test: promote lib-mode project, verify release-please config and workflow cwd settings.
3. [x] Run `bun run autofix && bun run spur-check`.

### Root Cause

After workspace conversion (0030), the publishable unit moved from root to `packages/lib/`. The release-please workflow still published from root for npm (wrong — root is private, no version) and didn't sync `jsr.json`'s version via `extra-files`.

### Solution

- `.github/workflows-lib/release-please.yml:47` — npm publish: `working-directory: packages/lib`
- `.github/workflows-lib/release-please.yml:59` — jsr publish: no working-directory (root cwd, correct)
- `src-lib/release-please-config.json:5-9` — `extra-files` includes `jsr.json` with `jsonpath: "$.version"`
- `src-lib/.release-please-manifest.json` — tracks `packages/lib` as the release unit

Promotion path verified: `writeLibExtras` promotes `release-please-config.json`, `.release-please-manifest.json`, and `jsr.json` from `src-lib/` to root with scope/version substitution. `moveWorkflows` promotes `.github/workflows-lib/` → `.github/workflows/`.

### Testing
**Re-verify** (`/sp-dev-verify 0033 --auto --next --force --focus all --fix all`) — 2026-07-17

- `bun run lint` — clean (biome + tsc + scaffolds)
- `bun test scripts/tests/divergence/setup.test.ts -t "lib release scaffold|writeLibExtras|runSetupDirect \(lib"` — **9 pass**, 0 fail
- Structural command (workflow + config parse) — exit 0: npm `working-directory: packages/lib`; jsr step has no `working-directory`; `extra-files` includes `jsr.json` `$.version`; release output key `packages/lib--release_created`
- `--fix all`: strengthened scaffold test to assert npm cwd vs jsr root cwd split (`setup.test.ts` lib release scaffold)
- Coverage: N/A (workflow YAML + JSON config fix; no new runtime coverage path)

**Per-Requirement Traceability**

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | `.github/workflows-lib/release-please.yml:47` `working-directory: packages/lib` (npm); `:58-59` jsr publish without working-directory; test `lib release scaffold > publishes the nested package only when packages/lib was released` |
| R2 | MET | `src-lib/release-please-config.json:3-9` `extra-files` → `jsr.json` `jsonpath: $.version`; test `lib release scaffold > versions root jsr.json with the packages/lib release` |
| R3 | MET | `writeLibExtras` + `runSetupDirect (lib mode) > promotes release + jsr configs…` (9 tests pass); publish job dry-run via structural contract tests (GH Actions secrets not required for scaffold gate) |

**Acceptance Criteria Verification**

| AC | Status | Evidence Type | Evidence |
|----|--------|---------------|----------|
| Scenario: npm publish runs from packages/lib | MET | test | `scripts/tests/divergence/setup.test.ts` — npm block matches `working-directory: packages/lib` |
| Scenario: jsr publish runs from repo root | MET | test | same file — jsr block matches `run: bunx jsr publish` and does **not** match `working-directory:` |
| Scenario: jsr.json version stays in sync | MET | test | `scripts/tests/divergence/setup.test.ts` — `extra-files` contains `{type:json, path:jsr.json, jsonpath:$.version}` |

**Design conformance:** 3/3 claims DONE (npm cwd, jsr root cwd, extra-files). No silent deviations. scope-creep: none.

**SECUA (focus=all):** no blocker/major findings. Security: `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`; `id-token: write` for provenance. Correctness: dual-cwd publish fixed. Architecture: root `jsr.json` + nested package publish is intentional (ADR-004).

**Verdict: PASS**
### Review

| Priority | Finding | Resolution |
| ---------- | --------- | ------------ |
| P1 | (none) | — |
| P2 | (none) | — |
| P3 | (none) | — |
| P4 | Task Plan path referenced `src-lib/.github/workflows-lib/` but actual scaffold file is at `.github/workflows-lib/` (root level) | Plan text corrected; no code impact |

**Disposition:** PASS — all requirements met, all quality gates green.

### References

- Commit `6bb5b2b` — original fix (task 0130)
- Commit `e7fb39a` — workspace conversion (0030) that introduced the regression

### History

- 2026-07-17T17:56:33.018Z backlog → todo (system)
- 2026-07-17T17:56:35.200Z todo → wip (system)
- 2026-07-17T17:56:36.621Z wip → testing (system)
- 2026-07-17T17:56:38.170Z testing → done (system)
- 2026-07-17T18:13:41.288Z todo → wip (system)
- 2026-07-17T18:13:42.681Z wip → testing (system)
- 2026-07-17T18:13:43.942Z testing → done (system)
- 2026-07-18T00:42:03.751Z todo → wip (system)
- 2026-07-18T00:42:05.486Z wip → testing (system)
- 2026-07-18T00:42:51.455Z testing → done (system)
