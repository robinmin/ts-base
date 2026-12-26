---
schema_version: 1
name: Make generated CI and release workflows usable on a fresh runner
status: todo
template: standard
created_at: 2026-12-26T06:40:18.410Z
updated_at: "2026-12-26T07:14:20.507Z"
priority: P1

estimate_hours: 5
---

## 0130. Make generated CI and release workflows usable on a fresh runner

### Background

All four generated root manifests run `lefthook install` during `prepare`. The five templates in `.github/workflows-{app,cli,lib,mono}/` install Bun and run frozen install without declaring Lefthook. A disposable generated lib project failed with exit 127 on a Bun-only PATH. All five templates pin 1.4.4 while `packageManager` pins 1.5.0. The template quick start uses plain `git init` and does not fix the branch name.

**Refine corrections (2026-12-25)**

- CLI, mono, and library CI already build. Only app CI is missing build.
- Library CI runs `bun run size` although no generated library manifest declares that script. Replace that dead step with the existing dist smoke gate.
- The local integration harness explicitly sets `PROTO_TRUSTED_PATHS`, so its green result cannot prove a fresh runner works.

### Requirements

- [ ] R1. All four generated manifests support frozen install on a runner with Bun and no Lefthook, while the documented local setup retains an explicit hook installation step.
- [ ] R2. Generated Actions select Bun from the root manifest, use reviewed action refs, and validate the library release build without a registry write during verification.
- [ ] R3. Every generated CI template covers install, lint, test, and build. CI and library release respect the generated repository's default branch contract.

Protected workflow edits require explicit operator approval before implementation. Live release, publishing, and root-template bootstrap changes are outside this task.

### Acceptance Criteria

- [ ] AC1 — Each generated mode runs its frozen install on a fresh runner without Lefthook or trusted local Proto configuration, while the documented developer hook command succeeds with Proto (req: R1).
- [ ] AC2 — The four CI templates and release template resolve the manifest Bun pin, and a disposable release-build rehearsal runs build, test, dist smoke, and local pack without registry credentials (req: R2).
- [ ] AC3 — CI covers a default branch named main or master, app CI invokes build, and the lib workflow invokes only scripts declared by the generated project (req: R3).

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-26T07:13:48.901Z

- Workflow template edits remain an operator authorization prerequisite.
- Root bootstrap stays with 0129. Packed-consumer test ownership stays with 0132.

### Design

Replace the four scaffold root `prepare` hooks with an explicit `hooks:install` developer command, preserving the template root's own hook policy. Update setup's next-step output and the generated onboarding docs. Pin verified releases `actions/checkout@v7.0.1`, `oven-sh/setup-bun@v2.2.0`, and `googleapis/release-please-action@v5.0.4`. Confirm runner compatibility and release output/input names against those releases. Use setup-bun's documented `packageManager` fallback after checkout. Verify the release install's registry input and preserve the existing npm and JSR credential boundary. Use unfiltered push and pull_request events for CI. For release, gate release execution to the repository's actual default branch and retain the existing path-scoped release decision. Keep runtime verification local and preserve existing publishing credentials and delivery policy. Use the generated library's existing `smoke:dist` script in the lib CI and release build gates.

### Plan

- [ ] Obtain protected-file approval. Reproduce the Bun-only install failure and inventory the five templates, their generated scripts, and action contracts (R1–R3).
- [ ] Update scaffold hooks, the setup next-step message, and docs/04_DESIGN.md. Verify the generated manifests in a minimal runner (R1).
- [ ] Update the five templates, retain working CLI/mono/library build steps, add app build, and replace lib's undeclared size step. Validate default branch conditions and action inputs (R2–R3).
- [ ] Run the four disposable CI command sequences and a non-publishing local library pack rehearsal (R2–R3).

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- [setup-bun version resolution](https://github.com/oven-sh/setup-bun#usage)
- [GitHub Actions event filters](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
- [release-please-action outputs](https://github.com/googleapis/release-please-action#outputs)

### History
