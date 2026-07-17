---
template: feature-impl
schema_version: 1
name: "Convert lib mode to a workspace-based monorepo fallback"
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
updated_at: "2026-07-17T17:00:59.033Z"
---

## 0030. Convert lib mode to a workspace-based monorepo fallback

### Background

Current `src-lib` is a flat publishable-library scaffold. Converting it to a workspace-based fallback makes the divergence path consistent with app/cli/mono and reduces setup complexity.

### Requirements

R1. Replace the flat `src-lib` scaffold with a workspace-based `src-lib` containing a single publishable package `packages/lib` and shared `tooling/typescript`.
R2. Preserve library-specific behavior: `exports`, `types`, `browser`, `sideEffects`, `files`, `peerDependencies.typescript`, release-please config, jsr config, build (`tsc` + ESM extension fixer), and `smoke:dist`.
R3. Use the unified workspace promotion path introduced in task 0029.
R4. Update `AGENTS-lib.md` and `docs/00_ADR-lib.md`.
R5. Update setup tests to verify lib mode promotion.

### Acceptance Criteria

```gherkin
Feature: Lib mode workspace fallback

  @core
  Scenario: R1 Workspace scaffold
    Given a fresh ts-base copy
    When setup runs with `--mode=lib`
    Then the promoted project has `packages/lib/src/`, `packages/lib/tests/`, and `tooling/typescript/`; no flat `src/` exists

  @core
  Scenario: R2 Library build and smoke
    Given a promoted lib-mode project
    When `bun run build` and `bun run smoke:dist` run
    Then both exit 0

  @core
  Scenario: R3 Tests pass
    Given a promoted lib-mode project
    When `bun run lint`, `bun run typecheck`, and `bun run test` run
    Then all exit 0
```

### Design

- Move current `src-lib/{index,internal,browser,types}.ts` and `tests/` into `src-lib/packages/lib/src/` and `src-lib/packages/lib/tests/`.
- Keep `release-please-config.json`, `.release-please-manifest.json`, `jsr.json` at the workspace root (they describe the single package).
- Root `package.json` becomes a workspace root that proxies scripts to `packages/lib`.
- `packages/lib/package.json` carries the publishable metadata: `exports`, `types`, `browser`, `sideEffects`, `files`, `peerDependencies`.
- Build scripts (`tsc` + `scripts/fix-dist-esm-extensions.ts`) live at the package level; root scripts filter through Bun workspace `--filter`.
- The unified `setupWorkspace` path moves `packages` and `tooling` to root; there is no `apps/` directory for lib mode.

### Plan
1. [x] Design the exact `src-lib` workspace layout (root vs package scripts, build scripts location).
2. [x] Create the new workspace-based `src-lib` scaffold.
3. [x] Update `AGENTS-lib.md` and `docs/00_ADR-lib.md`.
4. [x] Update setup tests for lib mode.
5. [x] Run `bun run autofix && bun run spur-check` on ts-base.
6. [x] Promote a fresh lib-mode project in isolation and verify build, smoke, lint, typecheck, test.
7. [x] Unit-testing pass (`/sp:dev-unit 0030`) — close the wiring gap on the new lib gate.

**Testing pass (2026-07-17)**

`verifyPromotedLib` was well covered in isolation (4 tests), but nothing exercised its **wiring**:
`createRealRunner`'s `if (mode === 'lib')` routing (`test-setup.ts:149`) was uncovered by the fast
suite — lines 145-156 — leaving it verified only by the expensive `bun run test:setup` lane.

Added to `scripts/tests/divergence/test-setup.test.ts`, reusing the mono test's stub-script fixture
pattern (no real toolchain, ~460ms for both):

| Test | What it pins |
|---|---|
| `passes quality gates for a valid lib scaffold` | Lib promotes and clears every gate end-to-end through the real runner. |
| `routes lib mode through the dist-artifact gate, not the plain build branch` | **Load-bearing.** Lib must reach `verifyPromotedLib`'s artifact check, not the cli/app plain-`build` branch — the latter is satisfied by a vacuous exit-0 filter and silently skips `smoke:dist`. |

The fixture needs a `.gitignore` carrying `dist`: `build` emits `packages/lib/dist/` after the
runner's baseline commit, so without it the final git-dirty check trips. Mirrors the real repo's
`.gitignore:102`, which the runner rsyncs in.

**Evidence (run this turn)**

| Gate | Result |
|---|---|
| `bun run lint` | ✅ exit 0 |
| `bun test --coverage` | ✅ exit 0 — 221 pass (was 219), 0 fail |
| `bun run spur-check` | ✅ exit 0 — 17 rules evaluated, all passed |
| `scripts/divergence/test-setup.ts` coverage | 90.48% → **97.62%** lines, 100% funcs |
| Mutation check | Rerouting lib into the `cli\|\|app` branch makes the wiring test fail; the happy-path test still passes — so the negative control, not the positive, is what catches the regression. Mutation reverted (file diffed identical to pre-mutation snapshot). |

Remaining uncovered in `test-setup.ts`: 151-152 — the cli/app plain-`build` branch, outside lib
mode's scope. `setup.ts` unchanged at 94.44% funcs / 91.16% lines, both above the 90/90 bar.
### Solution
Lib mode now promotes a Bun-workspaces layout through the same `setupWorkspace` path as app/cli/mono. The flat promotion path is deleted: `setupWorkspace` is the single promotion function for all four modes, closing feature B's "remove the separate `setupFlat` path" goal.

> ⚠️ **Open risk — the generated lib project's publish job is now wrong.** `.github/workflows-lib/release-please.yml` reads `./package.json` for the version and runs `npm publish` / `jsr publish` from the repo root. The root is now a **private workspace root**; the publishable package is `packages/lib`. The publish job needs `cd packages/lib` (or `--cwd`) before it will publish the right thing. **Not fixed here** — workflow edits need explicit approval, and no R1–R5 requirement names the workflow. R1–R5 are met; this is a consequence of the layout change that must land before a lib project can cut a release. See "Follow-ups" below.

**Scaffold — `src-lib/` flat → workspace**

| File | What / why |
|---|---|
| `src-lib/package.json` (new) | Private workspace root (`workspaces: ["packages/*"]`) proxying `build`/`test`/`typecheck`/`smoke:dist` through Bun `--filter`. Mirrors `src-app`'s root. |
| `src-lib/packages/lib/package.json` (new) | Carries the publishable metadata R2 requires: `exports` (`.` + `./browser`), `types`, `browser`, `sideEffects: false`, `files: ["dist"]`, `peerDependencies.typescript` `>=5.4 <7`. |
| `src-lib/packages/lib/src/{index,internal,browser,types}.ts` | Moved from `src-lib/*.ts` via `git mv` (content unchanged) — the ADR-001 three-entry split is preserved. |
| `src-lib/packages/lib/tests/*.test.ts` | Moved from `src-lib/tests/`; imports repointed `../x` → `../src/x` to match the `src-app` convention. |
| `src-lib/packages/lib/tsconfig.json` (new) | Extends `../../tooling/typescript/base.json`, includes `src` + `tests`. |
| `src-lib/packages/lib/tsconfig.build.json` (new) | Replaces the deleted root `tsconfig.build.json`; same emit options, now package-scoped. |
| `src-lib/tooling/typescript/base.json` (new) | Shared tsconfig base, copied from `src-app` (real file, not a symlink). |
| `src-lib/release-please-config.json`, `.release-please-manifest.json` | Repointed from `"."` → `"packages/lib"` — the root is private and never published, so release-please must version the nested package. |
| `src-lib/jsr.json` | `exports` repointed into `./packages/lib/src/`. |

**Promotion — `scripts/divergence/setup.ts`**

| Anchor | What / why |
|---|---|
| `setup.ts:210` `SRC_DIRS` | Mode → scaffold-dir map, replacing the nested ternary; lib joins app/cli/mono. |
| `setup.ts:217` `setupWorkspace` | Widened `'app'\|'cli'\|'mono'` → `Mode`. Moves only `packages` for lib (no `apps` — lib ships no deployable). |
| `setup.ts:107` `writeLibExtras` | Rewritten: reads release/jsr configs from `srcRoot` (not the promoted `src/`) and pins `packages/lib/package.json` to the template version, so the manifest and the package agree. Signature `(root, srcRoot, version, scope)`. |
| `setup.ts:125` `promoteLibBuildScripts` | Moves the dist build tools into `packages/lib/scripts/`. Required, not cosmetic: `smoke-dist-imports.ts` resolves `dist/` relative to its own parent dir, so at the root it would look for a `dist/` the package build never emits. |
| `setup.ts:351,417` `removable` | Mode conditional collapsed — every mode now drops the root build-tool copies (lib moved them). |
| `setup.ts` (deleted) | `setupFlat`, `patchLib`, `promoteTsconfig` — all dead once lib promotes as a workspace. Routing in `runSetup`/`runSetupDirect` is now an unconditional `setupWorkspace` call. |
| `scripts/_modes.ts` (deleted) | Held only `LIB_SCRIPTS`/`SHARED_SCRIPTS`, consumed only by `patchLib`. Lib's scripts now live inline in the scaffold `package.json`, matching app/cli/mono. |
| `tsconfig.{app,lib,build}.json` (deleted) | Only consumers were `promoteTsconfig` / flat `LIB_SCRIPTS.build`. Packages carry their own tsconfigs extending `tooling/`. |

**Gate — `scripts/divergence/test-setup.ts`**

| Anchor | What / why |
|---|---|
| `test-setup.ts:108` `verifyPromotedLib` | New lib gate: `build` → assert `packages/lib/dist/{index,browser}.{js,d.ts}` exist → `smoke:dist`. Closes AC R2, which the old runner never exercised (it ran `build` but never `smoke:dist`). |
| `test-setup.ts:105` `LIB_DIST_ARTIFACTS` | The artifact assertion exists because root `build`/`smoke:dist` proxy through `--if-present --filter`, which **exits 0 when the filter matches nothing** — without it a mis-wired filter passes vacuously and ships an empty package. Verified by negative control: renaming one expected artifact makes the gate fail as intended. |

**Tests**

| File | What / why |
|---|---|
| `scripts/tests/divergence/setup.test.ts` | `patchLib` + `promoteTsconfig` suites deleted with their subjects. `writeLibExtras` suite rewritten for the new signature, incl. manifest-vs-package version agreement. Lib `runSetupDirect` suite rewritten: asserts workspace promotion + **no flat `src/`**, build tools land in `packages/lib/scripts/`, release configs promoted/scoped/version-pinned, root is a private workspace root keeping the project name. |
| `scripts/tests/divergence/test-setup.test.ts` | 4 new `verifyPromotedLib` tests, incl. the load-bearing one: a build that exits 0 but emits nothing must be rejected. |
| both files | Fixtures dropped `_modes.ts` / `tsconfig.{app,lib}.json` writes — those template files no longer exist. |

**Docs (R4 + same-commit sync)**

| File | What / why |
|---|---|
| `AGENTS-lib.md` | Project/layout section rewritten for the workspace; entry-point, fixer, test, and `internal.ts` paths repointed under `packages/lib/`. |
| `docs/00_ADR-lib.md` | **ADR-005 added** (dated 2026-07-17) recording the workspace decision + consequences. ADR-001/002 paths repointed; ADR-004 records that the release configs sit at the workspace root but target `packages/lib`, and that the manifest and package version must agree. |
| `docs/00_ADR-app.md` | Corrected the now-false "`setupFlat` is lib-only" consequence with a dated update pointing at task 0030. |
| `AGENTS.md`, `README.md` | Lib described as a workspace; mode table, script/gate lines, test-path line, and the deleted `_modes.ts` entry updated. |

**Verification (run this turn)**

| Gate | Result |
|---|---|
| `bun run lint` (Biome + `tsc --noEmit` + `typecheck:scaffolds`) | ✅ clean |
| `bun run test` | ✅ exit 0 — 219 pass, 0 fail, no file under the 90/90 threshold |
| `bun run spur-check` | ✅ exit 0 — both rules passed |
| `bun run test:setup` (all 4 modes, real promotion → install → format → lint → typecheck → test → build → smoke:dist → clean git) | ✅ app / lib / cli / mono all OK |
| `verifyPromotedLib` negative control | ✅ fails on a missing artifact, so the green run is not vacuous |

**Follow-ups (not in this task's scope)**

1. **`.github/workflows-lib/release-please.yml` publish cwd** — must target `packages/lib`; blocks releases from a generated lib project. Needs workflow-edit approval.
2. **`.github/workflows-lib/ci.yml` runs `bun run size`** — no `size` script or `size-limit` config exists in any mode. **Pre-existing** (`patchLib` already deleted `size-limit`), not introduced here. `AGENTS-lib.md`'s gate #4 and ADR-004 both still assert this gate; either implement the size budget or drop the claims.
3. **Bun per-file coverage threshold** — empirically `bun run test` exits 1 when a single file drops under 90% even with the aggregate at 97.93%/99.74%, contradicting `AGENTS.md`'s "Bun does not yet enforce per-file thresholds". Observed on Bun 1.3.14; I could not confirm the mechanism against Bun's docs, so the claim is left unedited.
### Testing
**Verdict: PASS**

**Per-Requirement Traceability**

| Req | Status | Evidence |
|-----|--------|----------|
| R1 | MET | `src-lib/package.json:4-27`; `src-lib/packages/lib/package.json:1-35`; `scripts/divergence/setup.ts:217-271`; `scripts/tests/divergence/setup.test.ts:571-585` |
| R2 | MET | `src-lib/packages/lib/package.json:6-30`; `src-lib/release-please-config.json:1-13`; `.github/workflows-lib/release-please.yml:18-59`; `bun run test:setup lib` exit 0 verifies build artifacts and `smoke:dist` in the promoted project |
| R3 | MET | `scripts/divergence/setup.ts:217-238`; `scripts/divergence/setup.ts:311-338`; generated-lib verification: `[lib] OK` |
| R4 | MET | `AGENTS-lib.md:76-113`; `docs/00_ADR-lib.md:47-65` document the workspace, package-local coverage, and nested-package release boundaries |
| R5 | MET | `scripts/tests/divergence/setup.test.ts:313-335,571-585`; `scripts/tests/divergence/test-setup.test.ts:506-545`; full suite: 225 pass, 0 fail |

**Acceptance Criteria Verification**

| AC | Status | Evidence Type | Evidence |
|----|--------|---------------|----------|
| R1: promoted lib uses `packages/lib` + `tooling/typescript` with no flat `src/` | MET | command | `bun run test:setup lib` exit 0; promotion assertions at `scripts/tests/divergence/setup.test.ts:571-585` |
| R2: generated `bun run build` and `bun run smoke:dist` exit 0 | MET | command | `bun run test:setup lib` exit 0; artifact/smoke gates at `scripts/divergence/test-setup.ts:134-147` |
| R3: generated `bun run lint`, `bun run typecheck`, and `bun run test` exit 0 | MET | command | `bun run test:setup lib` exit 0; the real runner executes all three before `[lib] OK` |

**Design Conformance**

| Check | Status | Evidence |
|-------|--------|----------|
| design-conformance | pass | All approved claims DONE: sources/tests/scripts live under `packages/lib`; release configs and `jsr.json` stay at root; root scripts proxy workspace commands; unified `setupWorkspace` promotes lib without `apps/`; package build retains ESM fixer + smoke import. |
| scope-creep | pass | Fixes are limited to the task's release, workspace coverage, generated verification, and authoritative lib documentation surfaces. |
| evidence-rule-pass | pass | Every behavior-bearing AC has fresh command evidence from the generated lib project. |

**SECUA Review (`--focus all`)**

- Blocker/major findings: none after the bounded fix pass.
- Security: Spur secret/unsafe-command/env-file rules passed; no credential material added.
- Efficiency: no runtime production path or dependency added.
- Correctness: package-scoped release output, npm working directory, JSR version sync, and package-local coverage thresholds are regression-tested.
- Usability: generated verification fails with contextual paths when the coverage config is absent, invalid, or weak.
- Architecture: implementation matches ADR-004/ADR-005 and keeps root orchestration separate from the publishable package.
- Minor pre-existing advisory: the generated lib `size` gate still has no matching script/config; this does not block task 0030's stated requirements or AC.

**Fresh Verification Evidence (2026-07-17)**

| Command | Result |
|---------|--------|
| `bun run spur-check` | exit 0; lint/typecheck clean; 15 pre-check rules + 2 post-check rules passed; 225 tests passed, 0 failed; 99.85% functions / 98.37% lines |
| `bun run test:setup lib` | exit 0; generated workspace setup, install, lint, typecheck, test, build, artifact checks, and `smoke:dist` completed; `[lib] OK` |
| workflow/config syntax checks | exit 0; release workflow parsed as YAML and release/package configs parsed as JSON |
| `git diff --check` | exit 0 |

Coverage: 99.85% functions / 98.37% lines in the repository suite; generated lib enforces 90% line and function thresholds from `packages/lib/bunfig.toml`.
### Review
**Scope.** Working-tree diff (0030 is uncommitted): `scripts/divergence/{setup.ts,test-setup.ts}`, `scripts/tests/divergence/*.test.ts`, the `src-lib/` flat→workspace conversion, `AGENTS{,-lib}.md`, `README.md`, `docs/00_ADR-{app,lib}.md`. Dimensions: functional + SECUA + architecture.

**Gates re-run this turn** (independently, not transcribed from the task's own claims): `bun run lint` (biome + `tsc --noEmit` + `typecheck:scaffolds`) exit 0 · `bun run test` exit 0, 221 pass / 0 fail. Both match the task's stated evidence.

#### Priority findings

| Priority | Location | Finding | Resolution |
| -------- | -------- | ------- | ---------- |
| P1 | — | None. R1/R3/R4/R5 are unambiguously MET; the scaffold conversion itself is correct and well-tested. | N/A |
| P2 | `.github/workflows-lib/release-please.yml:44,46,56` | **Generated lib project cannot publish, and the disclosed fix is under-scoped.** `VERSION=$(bun --print "require('./package.json').version")` reads the promoted root, which is now `private: true` with **no `version` field** (verified: `{"name":"@SCOPE/root","private":true}`) → `VERSION` is `undefined` and `npm publish` runs against a private root. Task follow-up 1 proposes `cd packages/lib`; **that is insufficient** — `jsr.json` lives at the workspace *root* with exports resolving into `./packages/lib/src/` (`src-lib/jsr.json:4-6`), so `cd packages/lib && bunx jsr publish` finds no `jsr.json`. npm now needs cwd=`packages/lib`; jsr needs cwd=root. Separately, release-please bumps `packages/lib/package.json` + manifest but never `jsr.json`'s `version` (no `extra-files`), so JSR would publish the setup-pinned version forever — *pre-existing* drift, but the cwd split makes it newly load-bearing. | **Open** — drives the R2 PARTIAL. Needs workflow-edit approval; must fix both publishers, not just npm. |
| P2 | `bunfig.toml` (promoted root) vs `src-lib/package.json:12` | **The 90/90 coverage gate is silently vacuous in every promoted workspace project.** `coverageThreshold` lives only at the promoted root, but root `test` is `bun run --filter './packages/*' test`, which runs with cwd = the *package* dir. **Bun does not walk up parent dirs for `bunfig.toml`.** Verified on Bun 1.3.14 against a tree mirroring the promoted lib shape: `bun run --filter './packages/*' cwd` → `.../packages/lib` (confirms package cwd); root `bun run test` with threshold `0.99` and actual coverage **50%** → **exit 0** (gate never fires); same tree with `bunfig.toml` copied into `packages/lib/` → **exit 1** (gate fires). This is the *same vacuous-gate class* the task correctly hunted with `LIB_DIST_ARTIFACTS` (`test-setup.ts:105`) — a filter-proxied command exiting 0 without doing the work — one layer up, on coverage. **Regression for lib mode:** the flat layout ran `bun test` at the root where `bunfig.toml` lives, so the threshold applied. `AGENTS-lib.md:98` explicitly promises the gate. No scaffold ships a package-level `bunfig.toml` (verified across all four `src-*` trees), so app/cli/mono inherit this from 0029. `verifyPromotedLib` cannot catch it — `bun run test` exits 0 either way. | **Open** — undisclosed. Suggested: ship `bunfig.toml` per scaffold package, plus a 0030-style negative control (a deliberately uncovered function must fail the promoted `test`). |
| P3 | `scripts/divergence/setup.ts:110-113` vs `:122-125` | **`writeLibExtras` mixes a robust and a brittle version-pin in one function.** `:122-125` parses JSON and assigns (`libPkg.version = version`) — correct. `:110-113` pins the manifest and `jsr.json` via `replaceAll('0.0.0', version)`, coupling to a magic literal. If a scaffold's pinned version ever moves off `0.0.0`, the replace silently no-ops and the promoted manifest keeps the scaffold version — producing exactly the manifest-vs-package disagreement `ADR-004` says must never happen, with no guard and no test to catch it (all fixtures use `0.0.0`, so they pass either way). | **Open** — prefer parse-and-set for all three, matching what the same function already does for the package. |
| P3 | `AGENTS.md` (Testing), `AGENTS-lib.md:98` | **Task follow-up 3 resolved: the per-file coverage claim is factually wrong.** The task left this open ("could not confirm the mechanism against Bun's docs"). Confirmed empirically on Bun 1.3.14 with a clean control — 20 fully-covered files + one file at 50% funcs: reported aggregate `All files 97.62%` (**above** the 0.9 bar) yet **exit 1**, because `src/bad.ts` sits at 50%. **Bun enforces `coverageThreshold` per-file, not on the aggregate.** So "Bun does not yet enforce per-file thresholds; treat per-file as an aspirational target" and `AGENTS-lib.md:98`'s "in aggregate" are both wrong. Note also Bun's `All files` row is an *unweighted mean of per-file percentages*, not total-covered/total-statements — worth stating, since it reads like a weighted aggregate. | **Open** — evidence now exists to correct both claims; the task deliberately left them unedited pending confirmation. |
| P3 | `.github/workflows-lib/ci.yml:34`, `AGENTS-lib.md:90`, `docs/00_ADR-lib.md:33,53` | **Task follow-up 2 confirmed: generated lib CI is red on first push.** `ci.yml` runs `bun run size`; no `size` script or `size-limit` config exists in any mode (verified: zero matches across all `*.json`). Three docs still assert the gate. | **Pre-existing**, correctly disclosed. Either implement the budget or drop all three claims. |
| P4 | `scripts/divergence/setup.ts:340-360` vs `:405-425` | **`runSetup` and `runSetupDirect` duplicate their whole post-promotion tail** verbatim (capability pruning, symlink wiring, lockfile drop, `removable` + `LIB_BUILD_SCRIPTS` cleanup, `rmdir scripts`). 0030 had to edit **both** copies identically — the exact drift signature this duplication creates. | **Pre-existing / out of scope.** Candidate: extract `finalizeProject(root, mode)` so the next mode change is a one-site edit. |

#### Functional traceability

| Req | Status | Evidence |
|-----|--------|----------|
| **R1** — workspace `src-lib` with `packages/lib` + `tooling/typescript` | **MET** | `src-lib/packages/lib/src/{index,internal,browser,types}.ts`, `src-lib/packages/lib/tests/*.test.ts`, `src-lib/tooling/typescript/base.json`; no flat `src-lib/*.ts` remains. `scripts/tests/divergence/setup.test.ts:543` asserts no flat `src/` after promotion. |
| **R2** — preserve lib behavior | **PARTIAL** | Preserved: `exports` (`.` + `./browser`), `types`, `browser`, `sideEffects: false`, `files: ["dist"]`, `peerDependencies.typescript` `>=5.4 <7` (`src-lib/packages/lib/package.json:6-38`); build `tsc -p tsconfig.build.json` + `fix-dist-esm-extensions.ts` and `smoke:dist` (`:26-27`); `jsr.json` repointed; release configs repointed `"."` → `"packages/lib"`. **Missing sub-condition:** the release configs are repointed but their consumer cannot publish — see P2 (publish). |
| **R3** — unified workspace promotion path (0029) | **MET** | `setup.ts:210` `SRC_DIRS` map replaces the nested ternary; `setup.ts:217` `setupWorkspace` widened to `Mode`, moving only `packages` for lib; unconditional calls at `setup.ts:316,389`. `setupFlat`/`patchLib`/`promoteTsconfig`/`scripts/_modes.ts` fully absent from source (remaining refs are intentional dated history in `docs/00_ADR-{app,lib}.md` and the feature doc). |
| **R4** — update `AGENTS-lib.md` + `docs/00_ADR-lib.md` | **MET** | `docs/00_ADR-lib.md:57` ADR-005 (dated 2026-07-17) records the workspace decision + consequences; ADR-001/002/004 paths repointed under `packages/lib/`. `AGENTS-lib.md:10-18,71,97,112` layout, entry-point, fixer, test, and `internal.ts` paths repointed. `docs/00_ADR-app.md:67` carries a dated correction of the now-false "`setupFlat` is lib-only" consequence. No stale flat-path refs remain. |
| **R5** — setup tests verify lib promotion | **MET** | `scripts/tests/divergence/setup.test.ts:473,543,558` (lib `runSetupDirect`: workspace promotion, no flat `src/`, build tools land in `packages/lib/scripts/`), `:246,289` (`writeLibExtras` incl. manifest-vs-package version agreement); `scripts/tests/divergence/test-setup.test.ts:346,353,476,521` (`verifyPromotedLib` + the load-bearing routing test). |

**AC (Gherkin) coverage**

| Scenario | Status | Evidence |
|----------|--------|----------|
| R1 Workspace scaffold | **MET** | `setup.test.ts:543` asserts `packages/lib/` promoted and no flat `src/`. |
| R2 Library build and smoke | **MET** | `test-setup.ts:108` `verifyPromotedLib` runs `build` → asserts `packages/lib/dist/{index,browser}.{js,d.ts}` → `smoke:dist`. Artifact assertion is load-bearing: root `build`/`smoke:dist` proxy through `--if-present --filter`, which exits 0 on an empty match. |
| R3 Tests pass | **MET (with caveat)** | `lint`/`typecheck`/`test` gates run in `createRealRunner` (`test-setup.ts:145-148`). **Caveat:** the promoted `test` gate does not enforce coverage — see P2 (coverage). The AC says "exit 0", which holds; the gate is simply weaker than `AGENTS-lib.md:98` claims. |

**Functional Verdict: PARTIAL** — R2's enumerated "release-please config" is half-migrated. This is a scoping judgment: read as "the config *files* are correct", R2 is MET; read as "library release *behavior* is preserved", it is not. Either way the action is identical — the P2 publish finding must land before a generated lib project can cut a release.

#### SECUA

| Severity | Dimension | Evidence | Finding | Disposition |
| -------- | --------- | -------- | ------- | ----------- |
| — | Security | Bun `$` tagged templates (typed, no user-input splicing); static literal `--filter` globs; promotion is local FS work on template-controlled paths | No secrets, tokens, env interpolation, or shell-injection surface touched. | PASS |
| P2 | Correctness | `release-please.yml:44,46,56`; `bunfig.toml` locality | Two majors: publish pipeline broken (disclosed, under-scoped fix) and the coverage gate vacuous in promoted projects (undisclosed). | **BLOCKED** |
| P3 | Correctness | `setup.ts:110-113` | `replaceAll('0.0.0', …)` magic-literal coupling with no guard; inconsistent with the parse-and-set used at `:122-125` in the same function. | Advisory |
| — | Efficiency | `writeLibExtras` (3 bounded file round-trips); `promoteLibBuildScripts` (2 `mv`s) | No new loops; per-mode work is bounded. | PASS |
| — | Usability | `test-setup.ts:116` | `verifyPromotedLib`'s error ("is the workspace filter wired?") names the actual failure mode rather than restating the assertion. Good. | PASS |
| P4 | Architecture | `setup.ts:340-360` vs `:405-425` | `runSetup`/`runSetupDirect` tail duplication (pre-existing). | Advisory |

#### Architecture

| Signal | Finding | Severity |
|--------|---------|----------|
| **Shallow module** | None. `verifyPromotedLib` (`test-setup.ts:108`) has a small surface (`tmp` → throws) over real behavior: build, artifact assertion, smoke. Correct depth. | none |
| **Wrong seam** | **`jsr.json` at the workspace root is now the wrong seam.** The publishable unit moved to `packages/lib`, but `jsr.json` stayed at root pointing *into* it. That split is what makes the P2 publish fix non-trivial (npm needs cwd=`packages/lib`, jsr needs cwd=root) and what strands `jsr.json`'s version outside release-please's reach. The task's Design says the release configs sit at root "because they describe the single package" — sound for release-please (which takes a path key), but `jsr.json` is *itself* the manifest jsr publishes, so it belongs with the package. | major (drives P2) |
| **Weak locality** | `bunfig.toml` at the promoted root is remote from the `bun test` invocations it governs (which run in `packages/lib`). Bun's no-parent-walk resolution turns that distance into a silently disabled gate — locality here is not stylistic, it is load-bearing. | major (drives P2) |
| **Tight coupling** | `promoteLibBuildScripts` (`setup.ts:126`) correctly *reduces* coupling: it colocates the dist tools with the `dist/` they resolve against, and its comment earns its keep by explaining why that is load-bearing (`smoke-dist-imports.ts` resolves `dist/` relative to its own parent) rather than restating the code. | none |
| **Poor test surface** | The `LIB_DIST_ARTIFACTS` negative control (`test-setup.ts:105`) and the mutation check in the Testing pass are the right instinct — the author correctly identified that `--if-present --filter` gates can pass vacuously. P2 (coverage) is that same insight left one layer un-applied. | minor |

**Assessment.** The scaffold conversion is clean, well-tested, and honestly documented; the negative-control discipline is above the bar for this repo and caught a real vacuous gate. Both P2s concern the *blast radius* of moving the publishable unit down a level: the publish pipeline (disclosed but under-scoped) and the coverage gate (undisclosed, same failure class the author was already hunting). Neither is a defect in the conversion logic itself.
### History

- 2026-07-17T07:26:07.042Z backlog → todo (system)
- 2026-07-17T07:48:35.852Z todo → wip (system)
- 2026-07-17T07:49:13.760Z wip → testing (system)
- 2026-07-17T16:26:05.609Z testing → done (system)
