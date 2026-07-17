---
template: issue
schema_version: 1
name: "Isolate network installs behind a test:integration lane"
description: ""
status: done
type: issue
profile: standard
feature_id: null
parent_wbs: null
priority: P2
tags: ["bug"]
dependencies: []
created_at: "2026-07-17T04:57:53.739Z"
updated_at: "2026-07-17T23:07:31.950Z"
---

## 0032. Isolate network installs behind a test:integration lane

### Background

`scripts/tests/divergence/test-setup.test.ts` runs real `bun install` over the network at three sites (lines 330, 357, 378) inside the default `bun test` lane. The 0029 review (F1, P3) observed a transient `1 fail` on a cold-cache first run that did not reproduce in 16 subsequent runs — the suite is non-hermetic. R5 of 0029 also raised per-run cost by adding the app-mode build gate.

### Requirements

R1. Move the three `bun install` sites in `scripts/tests/divergence/test-setup.test.ts` (lines 330, 357, 378) behind a `test:integration` lane that is NOT invoked by the default `bun test` or `bun run test` scripts.
R2. Add a `test:integration` script to the root `package.json` that runs the integration-lane tests with the same coverage reporter as `test`.
R3. Keep the default `bun test` lane hermetic — no network access, no `bun install` subprocess, frozen-lockfile only.
R4. Document the lane split in `AGENTS.md` (root) under "Testing" so contributors know when to run `test:integration` (e.g. before merging scaffold-promotion changes, before tagging).

### Acceptance Criteria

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

### Plan

1. [ ] Introduce a `bun-test-integration` filter (e.g. via `describe.skip` or a separate test file pattern) that gates the three network-install sites.
2. [ ] Add `test:integration` script to root `package.json`.
3. [ ] Verify default `bun test` is hermetic (`--offline` or no network).
4. [ ] Update `AGENTS.md` Testing section.
5. [ ] Run `bun run autofix && bun run spur-check`.

### Solution

| File | Change |
|---|---|
| `package.json:15-16` | Add the `test:integration` script with the same coverage and dots reporter as the default lane, enabled by `TS_BASE_TEST_INTEGRATION=1`. |
| `scripts/tests/divergence/test-setup.test.ts:27-28,404-477` | Register the three raw `bun install` scaffold-promotion cases only in the integration lane. |
| `scripts/divergence/scaffold-install.ts:13-16` | Keep default pretest dependency preparation network-hermetic with frozen-lockfile, offline installs. |
| `AGENTS.md:86-95,111-116` | Document the root integration command and when contributors must run the lane. |
| `docs/04_DESIGN.md:1-21` | Initialize the authoritative command-surface design doc and record the default/integration test contract. |

### Root Cause

The default `bun test` lane includes `scripts/tests/divergence/test-setup.test.ts`, which calls `await $\`bun install\`.cwd(tmp).quiet()\` at three sites (lines 330, 357, 378) to verify promoted project installation. These calls hit the network and depend on registry state, making the suite non-hermetic and susceptible to transient cold-cache failures (observed: 1 fail on first run, unreproduced in 16 subsequent runs).

### Testing
**Standalone force re-verification — 2026-07-17**

- Verdict: PASS after one bounded `--fix all` repair pass.
- Historical scope: task implementation commit `3234dc5`; repair scope is the test-lane command surface, scaffold preparation, generated-project executor seam, tests, and authoritative documentation.

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `scripts/tests/divergence/test-setup.test.ts:28-49,263-577` fail-closes the lane selector, registers all seven install-capable cases only through `integrationTest`, and asserts the complete registration list; the three raw `bun install` sites are at lines 517, 544, and 565 inside the integration-only block. |
| R2 | MET | `package.json:15-16` gives default and integration lanes the same coverage directory/reporter; `bun run test:integration` exited 0 with 234 pass / 0 fail and logged explicit installs for `src-app`, `src-cli`, and `src-monorepo`. |
| R3 | MET | `package.json:13,15` runs filesystem-only pretest preparation with lane `0`; `scripts/divergence/scaffold-install.ts:18-42` installs only for explicit lane `1`, uses frozen lockfiles, and propagates contextual failures; generated-project shell actions are dynamically isolated behind `scripts/divergence/test-setup.ts:104-111` and `scripts/divergence/test-setup-executor.ts:12-68`. With the registry forced to `http://127.0.0.1:1`, `bun run test` exited 0 with 225 pass / 0 fail and no install log. |
| R4 | MET | `AGENTS.md:86-95,111-116` documents the lane split and merge/tag guidance; `docs/04_DESIGN.md:18-22` records the authoritative command/environment behavior. |

**Acceptance Criteria Verification**

| AC | Status | Evidence Type | Evidence |
|----|--------|---------------|----------|
| Scenario: R1 Lane split | MET | command | `BUN_CONFIG_REGISTRY=http://127.0.0.1:1 bun run test` exited 0: 225 pass, 0 fail, 430 assertions; pretest emitted no scaffold-install activity. Invalid `TS_BASE_TEST_INTEGRATION` also exits non-zero before tests register. |
| Scenario: R2 Integration lane | MET | command | `bun run test:integration` exited 0: explicit frozen installs ran for all three scaffolds, then 234 tests passed with 0 failures and 438 assertions. |

**Design / Plan Conformance**

| Check | Status | Evidence |
|-------|--------|----------|
| design-conformance | pass | Task has no separate Design section; all 5 Plan items are implemented, including a fail-closed lane selector, explicit frozen integration installs, offline proof, documentation, and full Spur verification. |
| scope-creep | pass | Repair changes map directly to R1-R4 and the prior P1/P2 findings; the generated-action seam is the minimum architecture change needed to keep default coverage hermetic. |
| evidence-rule-pass | pass | Both core Gherkin scenarios have fresh executable command evidence. |
| cli-golden-path-present | pass | Both public root commands (`bun run test`, `bun run test:integration`) were exercised end to end. |

**Fresh Gate Evidence**

| Gate | Status | Evidence |
|------|--------|----------|
| offline-default-lane | pass | Invalid local registry probe + `bun run test`: 225 pass, 0 fail; 98.26% lines, 99.85% functions; no installs spawned. |
| integration-lane | pass | `bun run test:integration`: 234 pass, 0 fail; 98.41% lines, 99.86% functions; shell executor 100% line/function coverage. |
| lint | pass | `bun run lint`: Biome checked 146 files; root and scaffold TypeScript checks passed. |
| spur-check | pass | `bun run spur-check`: all 15 pre-check rules, 225 default tests, coverage gate, and TSDoc gate passed. |
| strict-structure | warn | `spur task check 0032 --json` passes with only the allowed deferred `feature_id` warning. |
| template-root-build-contract | warn | Root `bun run build` exits 1 because the generator source package has no build script; this pre-existing process-doc mismatch is outside R1-R4. |

**SECUA Review**

- Blocker/major findings: none after repair.
- Correctness: prior F1-F3 resolved; lane selection is explicit/fail-closed, install failures propagate with scaffold context, and all install-capable cases are registered by a checked sentinel.
- Efficiency: default lane performs no dependency installation; network/process-heavy work is integration-only.
- Security: no new secret, injection, permission, or unvalidated external-input surface; Bun tagged templates retain argument boundaries.
- Usability: command behavior and failure messages name the lane, expected values, scaffold path, and frozen-lockfile expectation.
- Architecture: generated-project planning is hermetically testable through `GeneratedProjectExecutor`; the real shell adapter is dynamically loaded only by the integration path and has a corresponding integration test.
### Review
**Review outcome:** BLOCKED — functional traceability is PARTIAL and one correctness blocker remains.

**Functional traceability**

| Req | Status | Evidence |
|---|---|---|
| R1 | MET | `package.json:15-16` keeps `TS_BASE_TEST_INTEGRATION=1` exclusive to `test:integration`; `scripts/tests/divergence/test-setup.test.ts:28,404-477` gates the three original raw install sites at lines 422, 449, and 470. |
| R2 | MET | `package.json:15-16` uses the same coverage directory and dots reporter for both lanes; `bun run test:integration` exited 0 with 226 pass / 0 fail in this review. |
| R3 | PARTIAL | `scripts/divergence/scaffold-install.ts:13-16` makes pretest installs frozen and offline, but `package.json:13` still spawns those installs and default-registered tests at `scripts/tests/divergence/test-setup.test.ts:183-365` reach network-capable installs in `scripts/divergence/test-setup.ts:93,161`. The literal no-install and repo-wide network-hermetic conditions are not met. |
| R4 | MET | `AGENTS.md:93-95,111-115` documents the command and the merge/tag guidance. |

Functional Verdict: PARTIAL

**Severity-ranked findings**

| Priority | ID | Dimension | Location | Finding | Remediation |
|---|---|---|---|---|---|
| P1 | F1 | correctness / efficiency | `scripts/tests/divergence/test-setup.test.ts:183-365` | Four default-registered `createRealRunner` tests call network-capable `bun install --frozen-lockfile` through `scripts/divergence/test-setup.ts:93,161`; default scaffold-install tests also spawn offline installs through `package.json:13` and `scripts/divergence/scaffold-install.ts:16`. The default lane therefore does not satisfy R3's zero-install guarantee and remains capable of cold-cache network work. | Move every real generated-project runner case into the integration lane. Keep default coverage through an injected/recording command executor, and make default preparation filesystem-only. Clarify and test whether the contract is zero installs or zero network-capable installs. |
| P2 | F2 | correctness / usability | `scripts/divergence/scaffold-install.ts:16` | `.nothrow()` discards installation failure. An offline cache miss or lock mismatch silently proceeds into symlink creation, so pretest can appear successful without prepared dependencies; the source-text assertion at `scripts/tests/divergence/scaffold-install.test.ts:89-92` cannot detect this runtime failure. | Remove `.nothrow()` or validate `exitCode`; throw an error containing the scaffold path, expected offline/frozen state, and stderr. Cover the failure path through an injected command adapter. |
| P2 | F3 | correctness / test design | `scripts/tests/divergence/test-setup.test.ts:28,404` | Lane selection is fail-open ambient state. `package.json:15` does not force the default flag to `0`, while a missing/typoed integration assignment can yield a green run without registering the three cases; no sentinel asserts their registration. | Prefer a separately targeted integration test file. If retaining environment gating, set the default script flag explicitly to `0` and add a sentinel proving the integration command executes all three cases. |
| P3 | — | — | — | None. | N/A |
| P4 | — | — | — | None. | N/A |

No additional security findings.

**Architecture candidates**

**C1 — Wrong seam in the default test lifecycle**

- **Severity:** major
- **Signal:** wrong seam
- **Location:** `package.json:13`
- **Symptom:** dependency installation and hermetic test preparation share one lifecycle hook, so `bun run test` and direct `bun test` have materially different behavior despite being documented as one default lane.
- **Evidence:** `package.json:13`; `scripts/divergence/scaffold-install.ts:13-36`; `AGENTS.md:114`; `docs/04_DESIGN.md:20`.
- **Deepening proposal:** split filesystem-only workspace linking from dependency installation; keep installation in bootstrap/integration workflows and centralize lane policy in one runner.
- **Challenge:** scaffold tests need dependencies and links on a fresh checkout.
- **Defense:** root dependency installation is a repository prerequisite; the existing link creation at `scripts/divergence/scaffold-install.ts:20-36` can remain independent of per-scaffold installation.
- **Affected files:** `package.json`, `scripts/divergence/scaffold-install.ts`, `scripts/tests/divergence/scaffold-install.test.ts`, `AGENTS.md`, `docs/04_DESIGN.md`.

**C2 — Poor test surface in generated-project verification**

- **Severity:** major
- **Signal:** poor test surface
- **Location:** `scripts/divergence/test-setup.ts:80-101,154-183`
- **Symptom:** generated-project orchestration hardcodes Bun, Git, and rsync subprocesses, forcing tests either to run the full external stack or omit release-critical orchestration from the default lane.
- **Evidence:** default tests invoke the real runner at `scripts/tests/divergence/test-setup.test.ts:183-365`; only three later direct-install cases are gated at lines 404-477.
- **Deepening proposal:** represent the generated-project gate as a declarative command plan behind a narrow injected executor; unit-test ordering, routing, errors, and dirty-tree behavior with a recording executor, retaining one real integration contract test.
- **Challenge:** recorded commands cannot prove generated projects actually install and pass their gates.
- **Defense:** the integration lane remains the end-to-end proof; injection restores hermetic default coverage without replacing that contract test.
- **Affected files:** `scripts/divergence/test-setup.ts`, `scripts/tests/divergence/test-setup.test.ts`.

**Fresh command evidence**

- `bun run lint` → exit 0; Biome and both TypeScript checks passed.
- `bun run test` → exit 1; 222 pass / 1 fail. The failure was the pre-existing probabilistic `getSecureRandomId` assertion in `src-lib/packages/lib/tests/index.test.ts:9`, outside this task's diff.
- `bun run test:integration` → exit 0; 226 pass / 0 fail.
- `bun test scripts/tests/divergence/scaffold-install.test.ts --coverage` → exit 1 despite 4 pass / 0 fail because focused aggregate coverage was 62.5% functions / 83.33% lines, below the repository threshold.
### History

- 2026-07-17T18:12:32.345Z backlog → todo (system)
- 2026-07-17T18:22:02.359Z todo → wip (system)
- 2026-07-17T18:22:33.831Z wip → testing (system)
- 2026-07-17T22:33:53.075Z testing → done (system)
