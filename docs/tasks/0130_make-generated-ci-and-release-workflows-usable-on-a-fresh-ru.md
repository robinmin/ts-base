---
schema_version: 1
name: Make generated CI and release workflows usable on a fresh runner
status: done
template: standard
created_at: 2026-12-26T06:40:18.410Z
updated_at: "2026-12-26T19:54:32.206Z"
priority: P1

estimate_hours: 5
done_forced: "false"
done_reason: unforced close
---

## 0130. Make generated CI and release workflows usable on a fresh runner

### Background

All four generated root manifests run `lefthook install` during `prepare`. The five templates in `.github/workflows-{app,cli,lib,mono}/` install Bun and run frozen install without declaring Lefthook. A disposable generated lib project failed with exit 127 on a Bun-only PATH. All five templates pin 1.4.4 while `packageManager` pins 1.5.0. The template quick start uses plain `git init` and does not fix the branch name.

**Refine corrections (2026-12-25)**

- CLI, mono, and library CI already build. Only app CI is missing build.
- Library CI runs `bun run size` although no generated library manifest declares that script. Replace that dead step with the existing dist smoke gate.
- The local integration harness explicitly sets `PROTO_TRUSTED_PATHS`, so its green result cannot prove a fresh runner works.

### Requirements

- [x] R1. All four generated manifests support frozen install on a runner with Bun and no Lefthook, while the documented local setup retains an explicit hook installation step.
- [x] R2. Generated Actions select Bun from the root manifest, use reviewed action refs, and validate the library release build without a registry write during verification.
- [x] R3. Every generated CI template covers install, lint, test, and build. CI and library release respect the generated repository's default branch contract.

Protected workflow edits require explicit operator approval before implementation. Live release, publishing, and root-template bootstrap changes are outside this task.

### Acceptance Criteria

- [x] AC1 — Each generated mode runs its frozen install on a fresh runner without Lefthook or trusted local Proto configuration, while the documented developer hook command succeeds with Proto (req: R1).
- [x] AC2 — The four CI templates and release template resolve the manifest Bun pin, and a disposable release-build rehearsal runs build, test, dist smoke, and local pack without registry credentials (req: R2).
- [x] AC3 — CI covers a default branch named main or master, app CI invokes build, and the lib workflow invokes only scripts declared by the generated project (req: R3).

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-26T07:13:48.901Z

- Workflow template edits remain an operator authorization prerequisite.
- Root bootstrap stays with 0129. Packed-consumer test ownership stays with 0132.

### Design

Replace the four scaffold root `prepare` hooks with an explicit `hooks:install` developer command, preserving the template root's own hook policy. Update setup's next-step output and the generated onboarding docs. Pin verified releases `actions/checkout@v7.0.1`, `oven-sh/setup-bun@v2.2.0`, and `googleapis/release-please-action@v5.0.4`. Confirm runner compatibility and release output/input names against those releases. Use setup-bun's documented `packageManager` fallback after checkout. Verify the release install's registry input and preserve the existing npm and JSR credential boundary. Use unfiltered push and pull_request events for CI. For release, gate release execution to the repository's actual default branch and retain the existing path-scoped release decision. Keep runtime verification local and preserve existing publishing credentials and delivery policy. Use the generated library's existing `smoke:dist` script in the lib CI and release build gates.

### Plan

- [x] Obtain protected-file approval. Reproduce the Bun-only install failure and inventory the five templates, their generated scripts, and action contracts (R1–R3).
- [x] Update scaffold hooks, the setup next-step message, and docs/04_DESIGN.md. Verify the generated manifests in a minimal runner (R1).
- [x] Update the five templates, retain working CLI/mono/library build steps, add app build, and replace lib's undeclared size step. Validate default branch conditions and action inputs (R2–R3).
- [x] Run the four disposable CI command sequences and a non-publishing local library pack rehearsal (R2–R3).

### Solution

Goal: generated manifests and CI run on a fresh Bun-only runner, and the library release validates without a registry write. Non-goals: live release or publishing, root template bootstrap (0129), setup promotion flow changes (0131). AC ids: AC1, AC2, AC3.

| File | Change |
| --- | --- |
| `src-app/package.json:11`, `src-cli/package.json:11`, `src-lib/package.json:10`, `src-monorepo/package.json:11` | Replace the `prepare` hook with an explicit `hooks:install` command so `bun install` never needs Lefthook. |
| `AGENTS-app.md:14`, `AGENTS-cli.md:24`, `AGENTS-lib.md:23`, `AGENTS-mono.md:30` | Document `bun run hooks:install` in the hooks note and the Commands block. |
| `AGENTS-lib.md:95` | Replace the undeclared `size` gate item with `bun run smoke:dist`. |
| `scripts/divergence/setup.ts:406` | Add `bun run hooks:install` to setup's next-step line. |
| `README.md:40` | Quick start runs `bun run hooks:install` after `bun install`. |
| `.github/workflows-app/ci.yml:28` | Unfiltered events, pinned checkout/setup-bun, adds the missing build step. |
| `.github/workflows-cli/ci.yml:28` | Unfiltered events, pinned checkout/setup-bun, manifest-selected Bun. |
| `.github/workflows-lib/ci.yml:26-28` | Builds and runs `smoke:dist` instead of the undeclared `size` script. |
| `.github/workflows-mono/ci.yml:28` | Unfiltered events, pinned checkout/setup-bun. |
| `.github/workflows-lib/release-please.yml:18-43` | Default-branch gate, `release-please-action@v5.0.4`, pinned checkout/setup-bun, `smoke:dist` before publish. |
| `tests/scripts/divergence/scaffold-manifests.test.ts:18-65` | Contract tests for hook-free installs, CI pin/step coverage, default-branch release gate. |
| `docs/04_DESIGN.md:41-43` | Surface rows for `hooks:install`, generated CI and the library release. |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | ${spurBin:-spur} self exec check (PASS) |
| R2 | MET | ${spurBin:-spur} self exec check (PASS) |
| R3 | MET | ${spurBin:-spur} self exec check (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | ${spurBin:-spur} self exec check (PASS) |
| AC2 | MET | command | ${spurBin:-spur} self exec check (PASS) |
| AC3 | MET | command | ${spurBin:-spur} self exec check (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | setup-bun registry-url is supported but deprecated; workflow authorization needed for edit | — | .github/workflows-lib/release-please.yml:37 |

### References

- [setup-bun version resolution](https://github.com/oven-sh/setup-bun#usage)
- [GitHub Actions event filters](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- [release-please-action outputs](https://github.com/googleapis/release-please-action#outputs)

### History

- 2026-12-26T08:43:17.751Z todo → wip (system)
- 2026-12-26T18:47:17.371Z wip → testing (system)
- 2026-12-26T18:47:17.950Z testing → done (system)

