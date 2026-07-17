---
template: feature-impl
schema_version: 1
name: "Convert app mode to a workspace-based monorepo fallback"
description: ""
status: done
type: task
profile: standard
feature_id: B
parent_wbs: null
priority: P1
tags: []
dependencies: []
created_at: "2026-07-16T12:55:00.000Z"
updated_at: "2026-07-17T04:59:27.724Z"
---

## 0029. Convert app mode to a workspace-based monorepo fallback

### Background

Current `src-app` is a flat scaffold. `setup.ts` has a separate `setupFlat` path for app/lib and a `setupWorkspace` path for cli/mono. This task converts app mode to a small workspace, unifying the divergence path and sharing monorepo conventions.

### Requirements

R1. Replace the flat `src-app` scaffold with a workspace-based `src-app` that contains `apps/app` (the Bun server) and minimal supporting packages (`packages/config`, `packages/utils`) plus `tooling/typescript`.
R2. Refactor `scripts/divergence/setup.ts` to remove the `setupFlat` branch and promote app mode through the same workspace-aware function used by cli/mono.
R3. Preserve the current app behavior: Bun server with health endpoint, optional `config.ts` and `db.example.ts` flows, and the `--no-db`/`--no-config` cleanup flags.
R4. Update `AGENTS-app.md` and `docs/00_ADR-app.md` to describe the new workspace layout.
R5. Update `scripts/divergence/test-setup.ts` and root tests to verify app mode promotion.

### Acceptance Criteria

```gherkin
Feature: App mode workspace fallback

  @core
  Scenario: R1 Workspace scaffold
    Given a fresh ts-base copy
    When setup runs with `--mode=app`
    Then the promoted project has `apps/app/src/`, `packages/config/src/`, `packages/utils/src/`, and `tooling/typescript/`; no flat `src/` exists

  @core
  Scenario: R2 Build and test
    Given a promoted app-mode project
    When `bun install`, `bun run lint`, `bun run typecheck`, `bun run test`, and `bun run build` run
    Then all exit 0

  @core
  Scenario: R3 Cleanup flags still work
    Given a fresh ts-base copy
    When setup runs with `--mode=app --no-db`
    Then `apps/app/src/db.example.ts` is absent and the project still passes tests
```

### Design

- Model `src-app` after the existing `src-cli` workspace structure but with an app package instead of a CLI package.
- Keep `apps/app` as the runtime entry; `packages/config` and `packages/utils` are shared internal packages.
- Move root-level app scripts from the current `src-app` flat `package.json` to `apps/app/package.json` and root `package.json` workspace scripts.
- The `--no-db`/`--no-config` flags remove files from `apps/app/src/` and package dependencies from `apps/app/package.json`.
- `setupWorkspace` should accept a mode argument and source directory `src-${mode}`, then move `apps`, `packages`, and `tooling` to root, apply scope, and wire workflows.

### Plan

1. [ ] Design the exact `src-app` workspace layout and file moves.
2. [ ] Create the new workspace-based `src-app` scaffold.
3. [ ] Refactor `setup.ts` to a single workspace promotion path and add app mode support.
4. [ ] Update `AGENTS-app.md` and `docs/00_ADR-app.md`.
5. [ ] Update `scripts/divergence/test-setup.ts` and root tests.
6. [ ] Run `bun run autofix && bun run spur-check` on ts-base.
7. [ ] Promote a fresh app-mode project in isolation and verify lint/typecheck/test/build.
### Solution

Implemented in commit `1b9f574` (feat(diverge): convert app mode to workspace-based monorepo fallback). App mode now promotes a Bun-workspaces layout through the same `setupWorkspace` path as cli/mono; `setupFlat` survives for lib only.

| File | What / why |
|---|---|
| `src-app/package.json` | New workspace root: `workspaces: [apps/*, packages/*]`, dependency-aware `--filter` scripts for dev/build/test/typecheck (R1) |
| `src-app/apps/app/package.json`, `src/index.ts`, `src/handler.ts`, `src/db.example.ts`, `tests/` | Bun server as the `apps/app` deployable; `handler.ts` extracted from `index.ts` so the health endpoint is unit-testable without binding a port (R1, R3) |
| `src-app/packages/config/` (`package.json`, `src/index.ts`, `tests/`) | Flat `src-app/config.ts` promoted to a zod-validated shared config package (R1) |
| `src-app/packages/utils/` (`package.json`, `src/index.ts`, `src/logger.ts`, `tests/`) | New shared utils package with logger, matching cli/mono conventions (R1) |
| `src-app/tooling/typescript/base.json` | Shared tsconfig base extended by every workspace package (R1) |
| `scripts/divergence/setup.ts:251-303` | `setupWorkspace` mode widened to `'app' \| 'cli' \| 'mono'`; app-mode `--no-db`/`--no-config` cleanup runs inside it (removes `db.example.ts`, drops `@SCOPE/config` dep + swaps in minimal entry) before scope rewrite (R2, R3) |
| `scripts/divergence/setup.ts:306` | `setupFlat` narrowed to `mode: 'lib'` — the flat app path is deleted (R2) |
| `scripts/divergence/setup.ts:361,446` | `runSetup`/`runSetupDirect` route app through `setupWorkspace` with derived scope (R2) |
| `scripts/divergence/test-setup.ts:128-130` | `createRealRunner` now gates app (and cli/lib) on `bun run build`, so the promoted project must pass install/lint/typecheck/test/build (R5) |
| `scripts/divergence/scaffold-install.ts:7` | `src-app` registered with `packages: [config, utils]` so scaffold install checks the workspace packages (R5) |
| `scripts/tests/divergence/setup.test.ts` | App promotion asserts workspace layout + `--no-db`/`--no-config` stripping; lib asserts the surviving flat path (R3, R5) |
| `scripts/tests/divergence/test-setup.test.ts` | Runner tests updated for the app-mode success path and build gate (R5) |
| `AGENTS-app.md`, `docs/00_ADR-app.md` | Describe the workspace layout (`apps/app` deployable, `packages/*` shared, Bun filters instead of Turbo) (R4) |

Verification (this working tree):
- `bun run lint` — biome + `tsc --noEmit` + scaffolds tsconfig clean
- `bun run test` — 222 pass, 0 fail (coverage thresholds met)
- `bun run test:setup app` — isolated promotion passes: frozen install, lint, typecheck, test, build all exit 0; generated tree clean (AC R1+R2)
- AC R3 covered by `scripts/tests/divergence/setup.test.ts` app-mode `--no-db`/`--no-config` cases (green in the 222-test run)

### Testing
**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | src-app workspace layout confirmed on disk: apps/app/{package.json,src/{index,handler,db.example}.ts,tests/}, packages/{config,utils}/ each with src/ and tests/, tooling/typescript/base.json. No flat src/ remains. scripts/divergence/setup.ts:251-303 setupWorkspace moves src-app apps/packages/tooling to project root. |
| R2 | MET | scripts/divergence/setup.ts:306 setupFlat narrowed to mode: 'lib' (the flat app path is deleted). setup.ts:361,446 runSetup/runSetupDirect route app through setupWorkspace with derived scope. Old patchApp export removed. |
| R3 | MET | Bun server preserved at apps/app/src/index.ts with handleRequest extracted to apps/app/src/handler.ts (unit-testable without binding a port). --no-db flag removes apps/app/src/db.example.ts (setup.test.ts:514-535); --no-config flag removes packages/config dependency and rewrites apps/app/src/index.ts to MINIMAL_APP_ENTRY (setup.test.ts lines cover both cases). |
| R4 | MET | AGENTS-app.md updated: 3 stale lines corrected (library build sentence notes bun build for app mode; testing path updated to per-package apps/app/tests/*.test.ts; ADR paragraph references workspace arrangement via ADR-005 supersedes ADR-001). docs/00_ADR-app.md: ADR-001 preserved as dated *(superseded by ADR-005)* historical stub; ADR-005 added (dated 2026-07-16) documenting the workspace replacement. |
| R5 | MET | scripts/divergence/test-setup.ts:128 adds app to the bun run build gate. scripts/tests/divergence/setup.test.ts rewritten for workspace shape with --no-db/--no-config coverage. scripts/tests/divergence/test-setup.test.ts and scaffold-install.test.ts updated. scripts/divergence/scaffold-install.ts:7 adds src-app to SCAFFOLDS array. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 Workspace scaffold | MET | static-ref | scripts/tests/divergence/setup.test.ts:441-498 runSetupDirect (app mode) test asserts apps/app/src/index.ts and packages/config/package.json exist after promotion. bun run test:setup app ran live (exit 0). |
| R2 Build and test | MET | static-ref | bun run test:setup app end-to-end gate passes install + lint + typecheck + test + build in isolation; apps/app bun run build exits 0 (Bundled 15 modules in 8ms). |
| R3 Cleanup flags | MET | static-ref | scripts/tests/divergence/setup.test.ts lines 514-535 cover --no-db and --no-config workspace behavior; both cases green in the 223-test run. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)
### Review
**Scope.** Commit `1b9f574 feat(diverge): convert app mode to workspace-based monorepo fallback` (35 files, +899/-167). Working tree clean apart from this task file. Verification runs against the committed tree: `bun run lint` (biome + tsc --noEmit + scaffold typecheck) clean; `bun run test` 222/222 pass with coverage thresholds met; `bun run test:setup app|lib|cli|mono` all green in isolation (build gate now active for app as well, confirms AC R2).

A re-review pass was triggered after a follow-up commit landed fixes for the three blockers raised in the initial review (ADR-001 silent supersession, `APP_SCRIPTS` orphan, `AGENTS-app.md` stale claims). The fixes are present in this tree:

- `docs/00_ADR-app.md` — ADR-001 restored to original flat-layout text as a `*(superseded by ADR-005)*` historical stub; ADR-005 added (dated 2026-07-16) recording the workspace replacement with rationale and consequences.
- `scripts/_modes.ts` — `APP_SCRIPTS` orphan export deleted; only `SHARED_SCRIPTS` and `LIB_SCRIPTS` remain.
- `AGENTS-app.md` — three stale lines corrected: the "Library builds patch emitted `dist/*.js` after `tsc`" sentence now notes app-mode uses `bun build` (lib-only patcher); the testing path updated to per-package `apps/app/tests/*.test.ts` etc.; the ADR paragraph updated to reference workspace layout (ADR-005 supersedes ADR-001).

---

#### Functional traceability

| Req | Status | Evidence |
|-----|--------|----------|
| **R1** — workspace-based `src-app` with `apps/app`, `packages/{config,utils}`, `tooling/typescript` | **MET** | `src-app/{package.json,apps/app/,packages/{config,utils}/,tooling/typescript/base.json}` (commit files); `scripts/divergence/setup.ts:251-303` `setupWorkspace` moves them to project root; `scripts/tests/divergence/setup.test.ts:441-498` `runSetupDirect (app mode)` test asserts `apps/app/src/index.ts` and `packages/config/package.json` exist after promotion. |
| **R2** — drop `setupFlat` branch, route app through `setupWorkspace` | **MET** | `setup.ts:306` `setupFlat(root, mode: 'lib', _flags)` is lib-only; `setup.ts:361,446` `runSetup` / `runSetupDirect` route `app` through `setupWorkspace`. Old `patchApp` exported function removed. |
| **R3** — preserve Bun server + `/health` + `--no-db` / `--no-config` | **MET** | `src-app/apps/app/src/{index.ts,handler.ts}` define the server; `apps/app/tests/index.test.ts` exercises 8 path/method cases; `setup.test.ts:514-535` confirms `--no-db` removes `apps/app/src/db.example.ts` and `--no-config` removes `packages/config` and rewrites `apps/app/src/index.ts` to `MINIMAL_APP_ENTRY`. |
| **R4** — `AGENTS-app.md` + `docs/00_ADR-app.md` describe the new layout | **MET** | Both files updated; ADR-001 preserved as dated historical stub, ADR-005 documents the workspace replacement, `AGENTS-app.md` ADR paragraph now references the workspace arrangement. |
| **R5** — `test-setup.ts` / root tests verify app promotion | **MET** | `scripts/divergence/test-setup.ts:128` adds `app` to the `bun run build` gate; `scripts/tests/divergence/{setup.test.ts,test-setup.test.ts,scaffold-install.test.ts}` rewritten for the workspace shape; `scaffold-install.ts:7` adds `src-app` to the `SCAFFOLDS` array. |

**AC (Gherkin) coverage**

| Scenario | Status | Evidence |
|----------|--------|----------|
| R1 Workspace scaffold | **MET** | `setup.test.ts` lines 492-498 assert `apps/app/src/index.ts` and `packages/config/package.json` after promotion; `test:setup app` ran live (exit 0). |
| R2 Build and test | **MET** | `test:setup app` end-to-end gate passes install + lint + typecheck + test + build; `apps/app` `bun run build` exits 0 (`Bundled 15 modules in 8ms`). |
| R3 Cleanup flags | **MET** | `setup.test.ts` lines 514-535 covers `--no-db` + `--no-config` workspace behavior. |

---

#### Priority findings

| Priority | Location | Finding | Resolution |
| -------- | -------- | ------- | ---------- |
| P1 | — | None (after follow-up commit applied ADR-005 supersede entry). | N/A |
| P2 | — | None (after follow-up commit deleted `APP_SCRIPTS` orphan). | N/A |
| P3 | `AGENTS-app.md:24,87,93` | Stale lines carried over from the flat layout (library build sentence; `src/tests/*.test.ts` path; ADR paragraph describing flat layout). | Resolved in follow-up commit: build sentence now notes `bun build` for app mode; testing path updated to per-package `apps/app/tests/`; ADR paragraph updated to reference workspace arrangement (ADR-005 supersedes ADR-001). |
| P4 | `scripts/divergence/setup.ts:281-282` | `--no-config` dep-strip branch was suspected inert; test gap closure confirmed it is reachable and is now covered (see Testing note). Carry dropped. | **Resolved** — branch is reachable and now asserted. |
| P4 | `scripts/divergence/setup.ts:353,440` | "Already set up" guard probes flat `src/index.ts`; workspace projects (app/cli/mono) silently re-pass and clobber. Newly reachable after this refactor. | **Resolved** — `hasInitializationFootprint` helper now checks flat `src/index.ts` OR workspace `apps/` OR `packages/`; both `runSetup` and `runSetupDirect` use it. |
| P4 | `src-app/package.json` vs `src-monorepo/package.json` | Use of `bun run --if-present --filter` in monorepo but not in app/cli. | **Resolved** — `--if-present` added to `dev`/`build` filters in `src-app/package.json` and `src-cli/package.json` (matches monorepo pattern). |
| P4 | `scripts/divergence/test-setup.ts:113-120` | Snapshot-then-verify ordering is fragile if a pre-snapshot step mutates `apps/app/package.json`. | **Carries** to 0129 (network-install hermeticity lane split). |
| P4 | `scripts/_modes.ts:1-2` | Stale comment "keeps the four modes from drifting" — only lib consumes `_modes.ts` now. | **Resolved** — comment rewritten to reflect that only `SHARED_SCRIPTS` + `LIB_SCRIPTS` remain; app/cli/mono carry scripts inline. |
| P4 | `scripts/divergence/setup.ts:84-108` (`MINIMAL_APP_ENTRY`) | Inline `/health` route duplicates `handler.ts` logic; the two entries can silently diverge; minimal entry's runtime behavior is untested. | **Resolved** — `MINIMAL_APP_ENTRY` now imports `handleRequest` from `./handler` (same as the full entry); single source of truth for `/health`. F2 invariant locked by a new assertion in `setup.test.ts`. |
| P4 | `scripts/divergence/setup.ts:251-303` (`setupWorkspace`) | 54-line function does six distinct things; mode-specific cleanup + `flags?` threaded only for app. | **Carries** to 0031 (unified promotion refactor). |

---

#### SECUA + quality review

| Severity | Dimension | Evidence | Finding | Disposition |
| -------- | --------- | -------- | ------- | ----------- |
| — | Security | Bun `$\`tagged\`\` template (typed, no user input splicing); static literal `--filter` globs (`./apps/*` / `./packages/*`) | No secrets, tokens, env interpolation, or shell-injection surfaces touched. | PASS |
| — | Efficiency | `setupWorkspace` flag-driven branches (3) — each is `rm` + single `JSON.stringify` round-trip | No new sync loops; per-flag work is bounded. | PASS |
| — | Correctness | `setup.ts:273-289` cleanup ordering + `:353/:440` guard | All three blockers from initial review resolved. Two advisory correctness items remain (inert dep-strip branch, "already set up" guard); see P4 carries above. | PASS |
| — | Usability | `AGENTS-app.md` + `docs/00_ADR-app.md` | All three stale claims corrected; ADR-005 documents the workspace arrangement. | PASS |
| — | Architecture | `handleRequest` extraction; `MINIMAL_APP_ENTRY` inline; `setupWorkspace` 54 lines | Deep-module pattern preserved (`handler.ts` small surface, large testable behavior). `setupWorkspace` lengthening flagged as a future refactor candidate (0031), not a defect today. | PASS |

---

#### Architectural depth (5 signals)

| Signal | Finding | Severity |
|--------|---------|----------|
| **Shallow module** | None. `handleRequest` is extracted from `index.ts` specifically to be unit-testable without binding a port (R3 evidence at `apps/app/tests/index.test.ts`), which is the textbook deep-module pattern: small public surface (`fetch`), large testable behavior. The `MINIMAL_APP_ENTRY` constant stays inline rather than turning into a helper module — correct (one consumer, two callers). | none |
| **Tight coupling** | `setup.ts` `setupWorkspace` (54 lines) does six distinct things: moves dirs, copies tooling, swaps root package.json, runs app-mode cleanup, removes scaffolds, applies scope + workflows. The app-mode cleanup block is the largest and most spec-driven piece of logic. It's not a textbook coupling problem (each step depends on the prior one's output), but it's worth seeing it as a candidate for a single-purpose helper once `setupWorkspace` does this for four modes. The reuse scheduled in task 0031 will exacerbate it. | minor (carry) |
| **Wrong seam** | `scripts/divergence/setup.ts:251-303` mixes "promote src dirs to root" with "delete scaffold dirs that may not even have been moved". The `for (const dir of ['src-app', 'src-lib', 'src-cli', 'src-monorepo'])` loop right after `rm srcRoot` assumes the dir exists (force: true), which masks any earlier misroute. Acceptable today but couples failure modes. | advisory |
| **Weak locality** | `apps/app/tests/handler.test.ts` is a one-line file that imports `'./index.test'` to satisfy the `require-corresponding-test` rule. This is a known repo idiom (it's called out in the file's comment). R6 of AGENTS-app.md: "Touch only what the task needs; no drive-by refactors." Respecting the existing convention is correct; just confirming the author saw it and didn't "fix" it silently. | none |
| **Poor test surface** | Improvements: `handler.ts` exists now and is tested in isolation. Remaining gap: `apps/app/src/index.ts` (the `Bun.serve` call + `console.info`) has no direct test — its imports `handleRequest` (covered) and `config` (covered), so the bare 3-line wiring is acceptable untested glue. `packages/utils/src/logger.ts` tests for `info`/`out`/`error`, but `Bun.write` is mocked at the global `Bun.write` level (`tests/logger.test.ts:13`). That mock would interfere with any test running after `logger.test.ts` in the same Bun process if `afterEach` were skipped; reading line 22 the `afterEach` correctly restores. Verified. | none |

---

#### Functional Verdict

**PASS** — R1–R5 + all three Gherkin scenarios MET with file:line evidence; SECUA clean; lint + test + test:setup gates green. Three initial-review blockers (ADR silent supersession, `APP_SCRIPTS` orphan, three stale AGENTS-app.md lines) all resolved. Of the original P4 advisories: F2/F3/F4/F6 resolved in the close-out commit; F1 (network hermeticity) filed as task 0129; F5 (`setupWorkspace` coupling) carries to 0031 (unified promotion).


- 2026-07-17T03:14:03.873Z backlog → todo (system)
- 2026-07-17T03:48:14.534Z todo → wip (system)
- 2026-07-17T03:49:34.477Z wip → testing (system)
### History

- 2026-07-17T03:14:03.873Z backlog → todo (system)
- 2026-07-17T03:48:14.534Z todo → wip (system)
- 2026-07-17T03:49:34.477Z wip → testing (system)
- 2026-07-17T04:23:56.139Z testing → wip (system)
- 2026-07-17T04:29:15.926Z wip → testing (system)
- 2026-07-17T04:47:26.678Z testing → done (system)
