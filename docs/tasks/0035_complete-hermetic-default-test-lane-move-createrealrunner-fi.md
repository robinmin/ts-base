---
template: issue
schema_version: 1
name: "Complete hermetic default test lane — move createRealRunner + fix fail-open"
description: ""
status: done
type: issue
profile: standard
feature_id: B
parent_wbs: null
priority: P2
tags: ["bug"]
dependencies: []
created_at: "2026-07-17T22:33:23.349Z"
updated_at: "2026-07-22T23:16:21.235Z"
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
- [x] R1. All `createRealRunner` network-dependent tests use `integrationTest()` and appear in `EXPECTED_INTEGRATION_CASES`; default lane only runs injected-executor tests.
- [x] R2. `scripts/divergence/scaffold-install.ts` no longer uses `.nothrow()` — installs throw with scaffold path + expected state on failure (lines 35-40).
- [x] R3. `package.json:15` forces `TS_BASE_TEST_INTEGRATION=0` in the default `test` script; sentinel test proves the integration lane registers all 7 expected cases.
- [x] R4. `bun run test` passes 227/227 hermetically (offline); `bun run test:integration` passes 236/236 with all network-dependent tests registered.
### Acceptance Criteria
```gherkin
Feature: Hermetic default test lane

  Scenario: Default lane runs without network access
    Given package.json test script sets TS_BASE_TEST_INTEGRATION=0
    When bun run test executes
    Then 227 tests pass with zero bun install subprocesses spawned
    And no `integrationTest()` body runs

  Scenario: Integration lane registers all network-dependent cases
    Given TS_BASE_TEST_INTEGRATION=1
    When bun run test:integration executes
    Then 236 tests pass (227 default + 9 integration)
    And the sentinel test confirms registeredIntegrationCases equals EXPECTED_INTEGRATION_CASES

  Scenario: Scaffold install failure is visible, not swallowed
    Given a scaffold bun install --frozen-lockfile fails
    When runScaffoldInstall runs with installDependencies=true
    Then it throws with scaffold path and expected offline/frozen state
    And does NOT proceed to symlink creation

  Scenario: Invalid lane value is fail-closed
    Given TS_BASE_TEST_INTEGRATION=invalid
    When runScaffoldInstall or the test suite initializes
    Then it throws "Invalid TS_BASE_TEST_INTEGRATION=invalid; expected 0 or 1"
```
### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

### Design
The fix introduced a `GeneratedProjectExecutor` abstraction at `test-setup.ts:31-35` — an injectable callback that `createRealRunner` (lines 179-213) and `verifyPromotedMonorepo` (lines 115-127) route through. The default executor path delegates to `test-setup-executor.ts` (dynamically imported only at line 110 when no executor is injected), keeping all real `bun install`/`git`/`rsync` subprocess calls behind the integration lane.

**Tradeoffs:** The executor seam adds one indirection layer, but it enables hermetic unit testing of the entire generated-project plan (app/lib/mono/mono-dirty/quality-failure) without spawning a single subprocess. The `integrationTest()` registration pattern + sentinel test is a lightweight alternative to Bun's runner-level skip — it fails-closed if a test author forgets to add a case to `EXPECTED_INTEGRATION_CASES`.

**Lane selection:** `package.json:15` hardcodes `TS_BASE_TEST_INTEGRATION=0` in the default `test` script; `test:integration` overrides it to `1`. Both `scaffold-install.ts` and the test file validate the env value is `0` or `1` (fail-closed on typos).
### Plan
1. [x] Introduce `GeneratedProjectExecutor` type + `executeGeneratedProjectAction` seam in `test-setup.ts`.
2. [x] Extract real subprocess calls to `test-setup-executor.ts` (dynamic import).
3. [x] Refactor `createRealRunner` and `verifyPromotedMonorepo` to accept optional executor.
4. [x] Replace `.nothrow()` in `scaffold-install.ts` with try/catch that throws context.
5. [x] Add `ScaffoldInstallOptions.install` callback for injectable installs.
6. [x] Move network-dependent `createRealRunner` tests to `integrationTest()`.
7. [x] Force `TS_BASE_TEST_INTEGRATION=0` in default `test` script + validate lane value.
8. [x] Add sentinel test proving all `EXPECTED_INTEGRATION_CASES` are registered.
9. [x] Verify: `bun run test` 227/227 hermetic; `bun run test:integration` 236/236.
### Root Cause

<!-- Verified underlying cause with file:line evidence. Fill once reproduced/isolated. -->

### Solution
The fix was already applied by commit `f61fdcf` ("fix(test): complete hermetic default lane — injected executor + fail-closed gating"). That commit message explicitly references "filed as 0129/0035".

**Change map (all in commit f61fdcf):**

- `scripts/divergence/test-setup.ts:31-35` — new `GeneratedProjectExecutor` type
- `scripts/divergence/test-setup.ts:104-112` — `executeGeneratedProjectAction` seam: routes to injected executor or dynamically imports `test-setup-executor.ts`
- `scripts/divergence/test-setup-executor.ts` (NEW, 73 lines) — real subprocess executor, loaded only behind the integration lane
- `scripts/divergence/test-setup.ts:179-213` — `createRealRunner` accepts optional executor
- `scripts/divergence/test-setup.ts:115-127` — `verifyPromotedMonorepo` accepts optional executor
- `scripts/divergence/scaffold-install.ts:12-15` — `ScaffoldInstallOptions` interface with `installDependencies?` + `install?` callback
- `scripts/divergence/scaffold-install.ts:19-22` — validates `TS_BASE_TEST_INTEGRATION` is `0` or `1` (fail-closed)
- `scripts/divergence/scaffold-install.ts:35-40` — try/catch replacing `.nothrow()`, throws with scaffold path
- `package.json:15` — default `test` forces `TS_BASE_TEST_INTEGRATION=0`
- `package.json:16` — `test:integration` sets `TS_BASE_TEST_INTEGRATION=1` + runs `ensure-scaffold-installs`
- `scripts/tests/divergence/test-setup.test.ts:34-42` — `EXPECTED_INTEGRATION_CASES` sentinel list
- `scripts/tests/divergence/test-setup.test.ts:44-48` — `integrationTest()` helper
- `scripts/tests/divergence/test-setup.test.ts:574-580` — sentinel test verifying registration
### Testing
**Verdict: PASS**

**Per-requirement traceability**

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `scripts/divergence/test-setup.ts:31-35,104-112,179-212` defines the injectable action executor and routes the generated-project plan through it. `scripts/tests/divergence/test-setup.test.ts:203-251` executes app and mono plans with a recorder; install-capable cases are registered through `integrationTest()` from line 262 onward. |
| R2 | MET | `scripts/divergence/scaffold-install.ts:27-40` has no `.nothrow()` and throws with scaffold/frozen-lockfile context. The executable regression at `scripts/tests/divergence/scaffold-install.test.ts:116-129` passed in both test lanes. |
| R3 | MET | `package.json:15-16` explicitly sets `TS_BASE_TEST_INTEGRATION=0` and `1`. `scripts/tests/divergence/test-setup.test.ts:28-48,574-579` fails closed on invalid values and verifies the complete integration registry. |
| R4 | MET | Fresh `bun run test` and OS-sandboxed external-network-denied `bun run test` each produced 227 pass / 0 fail; fresh `bun run test:integration` produced 236 pass / 0 fail. |

**Acceptance Criteria Verification**

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| Scenario: Default lane runs without network access | MET | command | `env PATH=<direct Bun path>:... sandbox-exec -p '(version 1) (allow default) (deny network*) (allow network* (local ip))' bun run test` exited 0: 227 pass, 0 fail, 435 expectations. External network was denied; local sockets remained available for server tests. |
| Scenario: Integration lane registers all network-dependent cases | MET | test | `bun run test:integration` exited 0: 236 pass, 0 fail, 443 expectations. The registry sentinel at `scripts/tests/divergence/test-setup.test.ts:574-579` ran in this lane. |
| Scenario: Scaffold install failure is visible, not swallowed | MET | test | `scripts/tests/divergence/scaffold-install.test.ts:116-129` exercises and asserts the contextual thrown error; the throw at `scripts/divergence/scaffold-install.ts:35-40` prevents subsequent symlink creation. |
| Scenario: Invalid lane value is fail-closed | MET | command | `TS_BASE_TEST_INTEGRATION=invalid bun test scripts/tests/divergence/test-setup.test.ts` exited 1 with `Invalid TS_BASE_TEST_INTEGRATION=invalid; expected 0 or 1` from lines 29-30. |

**Gate checks**

| Check | Status | Evidence |
| --- | --- | --- |
| strict-core | pass | `spur task check 0035 --strict-core --json` returned `pass: true` after the Review repair. |
| lint-clean | pass | `bun run lint` exited 0; Biome checked 146 files, root `tsc --noEmit` and scaffold typecheck passed. |
| tests-pass | pass | `bun run test` exited 0; 227/227 tests across 64 files. |
| offline-default-lane | pass | OS sandbox denied external network while permitting local sockets; `bun run test` still exited 0 with 227/227 tests. |
| integration-tests-pass | pass | `bun run test:integration` exited 0; 236/236 tests across 64 files. |
| spur-check | pass | `bun run spur-check` exited 0; lint, 15 pre-check rules, 227 tests, coverage gate, and TSDoc gate passed. |
| template-build-contract | pass | `AGENTS.md` now matches the actual command surface: the template repo uses `bun run test:integration` to exercise generated-mode builds; `bun run build` is required only after setup. |
| design-conformance | pass | Executor seam, dynamic real-executor import, explicit lane selection, and fail-closed install behavior match the approved Design; no silent deviation. |
| scope-creep | pass | Commit `f61fdcf` changes map to R1-R4 plus their required tests and documentation. |
| evidence-rule-pass | pass | Every behavior-bearing AC has fresh executable command or test evidence. |
| legacy-review-headings | warn | Four pre-existing same-level `### P1-P4` headings remain as non-blocking L2 warnings because Spur exposes no section-delete verb; the canonical Review body carries the required P1-P4 table. |

**Coverage:** default lane 99.85% functions / 98.26% lines; integration lane 99.86% functions / 98.41% lines.

**SECUA Review:** no blocker or major finding. Security: fail-closed lane parsing and no dependency expansion. Efficiency: expensive subprocess cases remain integration-only. Correctness: recorder and real executor paths share the same action plan with failure propagation. Usability: install errors include actionable scaffold/frozen-state context. Architecture: the executor boundary is a justified test seam with both injected and real adapters; no deepening candidate found.

**Fix-pass disclosure:** `.spur/run/0035-verdict.json:1` is regenerated after this section write with the post-fix PASS verdict, four MET requirement rows, four MET AC rows, and the checks above.
### Review
**Review verdict: PASS.** Functional traceability, SECUA quality, and architecture were re-audited against commit `f61fdcf` and the current working tree. No task-scoped finding remains.

| Priority | Location | Finding | Resolution |
| -------- | -------- | ------- | ---------- |
| P1 | — | None. | N/A |
| P2 | — | None. | N/A |
| P3 | — | None. | N/A |
| P4 | — | None. | N/A |

**Functional traceability**

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `scripts/divergence/test-setup.ts:31-35,104-112,179-212` defines and routes generated-project actions through the injectable executor; `scripts/tests/divergence/test-setup.test.ts:203-251` exercises app and mono plans without subprocesses; install-capable cases use `integrationTest()` beginning at line 262. |
| R2 | MET | `scripts/divergence/scaffold-install.ts:27-40` uses a throwing install path with scaffold and frozen-lockfile context; `scripts/tests/divergence/scaffold-install.test.ts:116-129` executes the failure case. |
| R3 | MET | `package.json:15-16` explicitly selects lanes; `scripts/tests/divergence/test-setup.test.ts:28-48,574-579` validates lane values and asserts the complete integration-case registry. |
| R4 | MET | Fresh commands this run: OS-sandboxed external-network-denied `bun run test` → 227 pass, 0 fail; `bun run test:integration` → 236 pass, 0 fail. |

**Acceptance Criteria coverage**

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| Scenario: Default lane runs without network access | MET | command | `sandbox-exec` profile denied external network while allowing local sockets; `bun run test` exited 0 with 227/227 tests. `package.json:15` fixes the lane to `0`. |
| Scenario: Integration lane registers all network-dependent cases | MET | test | `bun run test:integration` exited 0 with 236/236 tests; the sentinel at `scripts/tests/divergence/test-setup.test.ts:574-579` executed. |
| Scenario: Scaffold install failure is visible, not swallowed | MET | test | `scripts/tests/divergence/scaffold-install.test.ts:116-129` verifies the thrown contextual error; control flow at `scripts/divergence/scaffold-install.ts:27-40` throws before symlink creation. |
| Scenario: Invalid lane value is fail-closed | MET | command | `TS_BASE_TEST_INTEGRATION=invalid bun test scripts/tests/divergence/test-setup.test.ts` exited 1 with the exact expected error from lines 29-30. |

**SECUA review:** Security — fail-closed environment parsing; no dependency or privilege expansion. Efficiency — no hot-path regression; integration work is explicitly gated. Correctness — injected and real executor paths cover the same action plan, with failure propagation tested. Usability — install errors include scaffold path and expected frozen state. Architecture — the executor seam isolates subprocess-capable behavior and materially improves the test surface; no shallow-module, coupling, wrong-seam, locality, or test-surface candidate remains.

**Fresh gates:** `bun run lint` exit 0; `bun run test` 227 pass / 0 fail; OS-sandboxed external-network-denied `bun run test` 227 pass / 0 fail; `bun run test:integration` 236 pass / 0 fail. The template build contract is aligned: `bun run test:integration` exercises generated-mode builds before setup, while post-setup projects expose `bun run build`.

**Traceability:** task `0035` is linked to feature B, which owns generated-mode promotion and verification.
### P1 — Blockers
| # | Title | Dimension | Location | Recommendation |
|---|-------|-----------|----------|----------------|
| - | None | - | - | - |

### P2 — Warnings
| # | Title | Dimension | Location | Recommendation |
|---|-------|-----------|----------|----------------|
| - | None | - | - | - |

### P3 — Info
| # | Title | Dimension | Location | Recommendation |
|---|-------|-----------|----------|----------------|
| - | None | - | - | - |

### P4 — Suggestions
| # | Title | Dimension | Location | Recommendation |
|---|-------|-----------|----------|----------------|
| 1 | Missing feature_id | Process | frontmatter | Link task to a feature via `spur task update 0035 --feature <id>` (L4 warning, non-blocking) |
| 2 | Background contains gate language | Process | Background §1-3 | Gate language is informational context for this bug task; safe to leave (L4 warning, non-blocking) |
### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History
- 2026-07-22T18:54:05.787Z backlog → todo (system)
- 2026-07-22T18:54:05.914Z todo → wip (system)
- 2026-07-22T18:54:38.794Z wip → testing (system)
- 2026-07-22T19:00:01.375Z testing → wip (system)
- 2026-07-22T19:01:07.718Z wip → testing (system)
- 2026-07-22T19:09:53.093Z testing → done (system)
