---
template: feature-impl
schema_version: 1
name: "Align CLI mode with the unified workspace promotion path"
description: ""
status: done
type: task
profile: standard
feature_id: B
parent_wbs: null
priority: P1
tags: []
dependencies: ["0029"]
created_at: "2026-07-16T12:55:00.000Z"
updated_at: "2026-07-17T18:06:56.128Z"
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
### Solution

CLI mode was **already** promoted through the unified `setupWorkspace` path — the cli scaffold
(`apps/cli`, `packages/utils`, `tooling/typescript`, `bun run --filter` root scripts) and the shared
promoter were folded in when app mode was converted (commit `1b9f574`) and confirmed by the lib
conversion (0030). So R1/R2/R3/R5 were satisfied by committed code before this task ran (evidence
below). The one live gap was **R4**: the cli scaffold had been de-turbo'd to Bun `--filter`
orchestration, but `AGENTS-cli.md` and `docs/00_ADR-cli.md` still documented **Turborepo**. This
task closes that drift, mirroring the app conversion's ADR-005 supersede pattern.

| File | Lines | What / Why |
|------|-------|------------|
| `docs/00_ADR-cli.md` | 13, 28–30 | Mark ADR-001 `*(superseded by ADR-005)*` + add a dated Historical stub — the constitution requires superseding a contradicted decision, not editing it silently (R4). |
| `docs/00_ADR-cli.md` | 63–79 | New **ADR-005 — Bun-workspace `--filter` orchestration (supersedes ADR-001)**: records that Turborepo is dropped, cli runs on dependency-aware `bun run --filter`, and promotes through the same `setupWorkspace` as app/lib/mono (R4; matches app ADR-005). |
| `AGENTS-cli.md` | 7–17 | Layout line "Turborepo + Bun-workspaces" → "Bun-workspaces … `bun run --filter`"; drop `turbo.json` from the tree (R4). |
| `AGENTS-cli.md` | 22 | Remove the `Build orchestration: Turborepo ^2.9` stack bullet — Bun workspaces need no separate orchestrator (R4). |
| `AGENTS-cli.md` | 78–84 | Commands block: `turbo run test/build/dev/typecheck` → workspace-aware `--filter` descriptions (R4). |
| `AGENTS-cli.md` | 91 | Verification-gate line: `turbo run typecheck` → the workspace `typecheck` filter (R4). |
| `AGENTS-cli.md` | 107 | ADR summary: "Turborepo + Bun-workspaces layout" → "Bun-workspaces layout with `bun run --filter` orchestration (ADR-005, supersedes ADR-001)" (R4). |

**Pre-satisfied requirements (no change needed this task):**

- **R1** — `src-cli/` already carries `apps/cli`, `packages/utils`, `tooling/typescript/base.json`, and a root `package.json` with `workspaces: ["apps/*","packages/*"]` and `bun run --filter` scripts (identical to `src-app`). No `turbo.json`, no `turbo` dependency.
- **R2** — `scripts/divergence/setup.ts` routes cli through the single `setupWorkspace` function; there is no `mode === 'cli' || mode === 'mono'` special branch (the only cli-specific step is `resolveToolingSymlinks`, a degit-artifact fixup, not a separate promotion path).
- **R3** — Commander CLI (`apps/cli`), shared `packages/utils`, build, and tests are unchanged.
- **R5** — `scripts/tests/divergence/setup.test.ts` `describe('runSetupDirect (cli mode)')` (end-to-end promotion + tooling-symlink/scope/agent-symlink resolution) and `test-setup.ts` `createRealRunner`'s `mode === 'cli' || mode === 'app'` verify branch already exercise cli promotion through the unified path.

**Verification (run this turn):**

- `bun run lint` → clean (biome + `tsc --noEmit` + `typecheck:scaffolds`), 144 files checked.
- `bun test scripts/tests/divergence/setup.test.ts -t "cli mode"` → 2 pass / 0 fail, 10 expect() calls.
- `git status --porcelain` → only `AGENTS-cli.md` and `docs/00_ADR-cli.md` changed for this task; the pre-existing uncommitted lib-mode work (0030 follow-up) was left untouched.

The full `bun run build` / `bun run test:setup cli` real-promotion smoke (AC Scenario R2) is the pipeline's verify/test gate, not the implement step; the doc-only change carries no runtime surface of its own.

### Testing
**Standalone force re-verification — 2026-07-17**

- Verdict: PASS
- Change scope: implementation commit `3203771` (`AGENTS-cli.md`, `docs/00_ADR-cli.md`, task record); current working tree was clean before verification.

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `src-cli/package.json:6-22` declares `apps/*` + `packages/*` workspaces and Bun `--filter` scripts; `src-cli/apps/cli`, `src-cli/packages/utils`, and `src-cli/tooling/typescript` exist; `bun run test:setup cli` exited 0. |
| R2 | MET | `scripts/divergence/setup.ts:217-238` defines the shared `setupWorkspace`; both setup entrypoints call it at `scripts/divergence/setup.ts:316,389`; CLI has only a tooling-symlink fixup inside that promoter. |
| R3 | MET | `src-cli/apps/cli/src/cli.ts:2` uses Commander; `src-cli/packages/utils` remains the shared package; fresh promoted-project install/lint/typecheck/test/build passed through `bun run test:setup cli`. |
| R4 | MET | `AGENTS-cli.md:7-22,74-91,102-109` documents Bun workspace filtering; `docs/00_ADR-cli.md:13-30,64-77` supersedes Turborepo ADR-001 with ADR-005. |
| R5 | MET | `scripts/tests/divergence/setup.test.ts:639-720` covers CLI promotion and fixups; `scripts/divergence/test-setup.ts:154-190` runs the real promoted-project verification matrix. |

**Acceptance Criteria Verification**

| AC | Status | Evidence Type | Evidence |
|----|--------|---------------|----------|
| Scenario: R1 Unified promotion | MET | command | `bun run test:setup cli` exited 0 with `[cli] OK`; static path: shared `setupWorkspace` at `scripts/divergence/setup.ts:217`, called for CLI at `:316,389`. |
| Scenario: R2 Build and test | MET | command | `bun run test:setup cli` exited 0; `scripts/divergence/test-setup.ts:154-190` shows the command performs frozen install, lint, typecheck, test, build, and clean-tree verification in the promoted temporary project. |

**Design Conformance**

| Check | Status | Evidence |
|-------|--------|----------|
| design-conformance | pass | 4/4 design claims DONE: existing workspace layout retained; shared promoter used; CLI tooling symlink resolution retained; mode-specific package sets accepted. |
| scope-creep | pass | Task implementation commit changes only the two required CLI documentation surfaces plus the task record. |
| evidence-rule-pass | pass | Both core Gherkin scenarios have fresh executable command evidence. |
| cli-golden-path-present | pass | `bun run test:setup cli` is the end-to-end generated CLI golden path and exited 0. |

**Fresh Gate Evidence**

| Gate | Status | Evidence |
|------|--------|----------|
| promoted-cli-smoke | pass | `bun run test:setup cli` exit 0; `[cli] OK`; `All 1 mode(s) passed.` |
| lint | pass | `bun run lint` exit 0; Biome checked 144 files; root and scaffold TypeScript checks passed. |
| tests | pass | `bun run test` exit 0; 225 pass, 0 fail, 429 assertions across 62 files. |
| coverage | pass | Aggregate 98.37% lines and 99.85% functions. |
| spur-check | pass | `bun run spur-check` exit 0; 15 pre-check rules and 2 post-check rules passed, including skipped-test and coverage gates. |
| template-root-build-contract | warn | Root `bun run build` exits 1 because the generator source package has no `build` script. This does not invalidate AC R2: the generated CLI project build ran and passed inside `bun run test:setup cli`; root `AGENTS.md:105` should be reconciled separately with the generator-root command surface. |

**SECUA Review**

- Blocker/major findings: none.
- Minor correctness/documentation finding: `docs/00_ADR-cli.md:68,74` says all workspace scripts use `--if-present`, while `src-cli/package.json:12-22` applies it only to `dev` and `build`. Per `--fix all`, minor findings are advisory and were not mutated.
- Security, efficiency, usability, and architecture: no task-scoped findings.
### Review
**Verdict: PASS (1 open LOW finding).** Doc-only change closing R4 Turborepo drift. R1/R2/R3/R5 "pre-satisfied by committed code" claims independently verified against the working tree and HEAD; AC certified by a fresh real-promotion smoke. Dimensions: functional + SECUA + architecture.

**Gates re-run this turn** (independently, not transcribed from the task's own claims): `bun run test:setup cli` exit 0 (`[cli] OK`, `All 1 mode(s) passed`) · `bun run lint` exit 0 (144 files, `tsc --noEmit` + `typecheck:scaffolds`).

#### Priority findings

| Priority | Location | Finding | Resolution |
| -------- | -------- | ------- | ---------- |
| P1 | — | None. R1/R2/R3/R5 pre-satisfied by committed code (verified); R4 — the delivered doc change — is correct, drift-free, and constitution-compliant. | N/A |
| P2 | — | None. | N/A |
| P3 | `docs/00_ADR-cli.md:68,74` | **ADR-005 overstates `--if-present` coverage.** The Decision and Consequences state `build`/`test`/`typecheck`/`dev` all run `bun run --if-present --filter …`, but `src-cli/package.json` applies `--if-present` only to `dev`/`build`; `test`/`typecheck` omit it so a missing script fails loud rather than being silently skipped. A binding ADR flattens a real fail-loud distinction. | **Open — `--fix all` write declined.** The Edit to `docs/00_ADR-cli.md` was not permission-granted this turn, so the one-line qualification is unapplied. Non-blocking (doc accuracy, LOW). Same wording likely mirrored in the app-mode ADR-005 — worth a follow-up sweep. |
| P4 | — | None. | N/A |

#### Functional traceability

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | `src-cli` carries `apps/cli` + `packages/utils` + `tooling/typescript`, root `workspaces: [apps/*, packages/*]`, no `turbo.json`/`turbo` dep (`src-cli/package.json:6-9`). |
| R2 | MET | `scripts/divergence/setup.ts:217` `setupWorkspace` is the single promoter for every mode (`:316,389`); cli's only special step is the `resolveToolingSymlinks` degit fixup (`:224-225`). |
| R3 | MET | Commander CLI, shared `packages/utils`, build, tests untouched; certified by `bun run test:setup cli`. |
| R4 | MET | `AGENTS-cli.md` turbo-clean; `docs/00_ADR-cli.md` ADR-001 superseded + ADR-005 added; residual `turbo` mentions correctly confined to the superseded/explanatory ADR text; `2026-05-28` origin date matches git first-commit. |
| R5 | MET | `setup.test.ts:639` cli-mode promotion test + `test-setup.ts:176` `cli||app` verify branch, both at HEAD. |

#### AC (Gherkin) coverage

| Scenario | Status | Evidence |
|----------|--------|----------|
| R1 Unified promotion | MET | Static: unified `setupWorkspace` (`setup.ts:217`). Test: `setup.test.ts:639` exercises cli promotion end-to-end. Command: `bun run test:setup cli` exit 0. |
| R2 Build and test | MET | `bun run test:setup cli` exit 0 — real runner (`test-setup.ts:154-190`) runs `bun install`/`lint`/`typecheck`/`test`/`build` in a promoted tmpdir and asserts a clean tree. |

#### Architecture

Supersede pattern is sound: ADR-001 marked `*(superseded by ADR-005)*` + dated Historical stub, new ADR-005 with `Supersedes:` header — mirrors the committed app-mode ADR-005 precedent. ADR-002/003/004 cross-references in ADR-005 all resolve. No architectural friction; doc-only change carries no runtime surface of its own.

_Verified via `/sp:dev-verify 0031 --auto --fix all` (functional + AC guard + SECUA + architecture)._
### History

- 2026-07-17T17:32:50.533Z backlog → todo (system)
- 2026-07-17T17:40:57.332Z todo → wip (system)
- 2026-07-17T17:42:08.600Z wip → testing (system)
- 2026-07-17T17:54:00.060Z testing → done (system)
