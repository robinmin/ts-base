---
schema_version: 1
name: Make clean checkout verification self-contained
status: todo
template: standard
created_at: 2026-12-26T06:40:18.408Z
updated_at: "2026-12-26T07:13:47.511Z"
priority: P1

estimate_hours: 3
---

## 0129. Make clean checkout verification self-contained

### Background

A tracked-files-only checkout followed by root-only frozen install failed the default suite on unresolved Commander, Hono, and oRPC. `package.json` delegates pretest to `ensure-scaffold-installs`. `scripts/divergence/scaffold-install.ts` creates workspace aliases by default and installs app, CLI, and mono only in the integration lane. The lib scaffold adds no third-party imports to the template's normal lint and test entry points.

**Refine corrections (2026-12-25)**

- README documents a working root-install-plus-integration sequence. The remaining issue is a single bootstrap that prepares the checkout without running tests.
- Public setup and generated-mode build coverage belong to 0131. This task owns the template checkout and its independent acceptance check.

### Requirements

- [ ] R1. From a template checkout with the documented Proto prerequisites, `bun run bootstrap` performs a frozen root install and the existing frozen scaffold preparation, and returns nonzero if any install fails.
- [ ] R2. Verify a clean checkout can run root `bun run lint` and the default `bun run test` after bootstrap, with install activity excluded from that verification phase.

Scope excludes promoted project manifests, CI workflow edits, and ownership of the generated-mode check matrix.

### Acceptance Criteria

- [ ] AC1 — A disposable checkout containing tracked files and no node_modules runs `bun run bootstrap`; all required dependency graphs resolve, existing lockfiles remain byte-identical, and the command exits zero (req: R1).
- [ ] AC2 — A failed scaffold install makes bootstrap exit nonzero and names the failing scaffold; running bootstrap again after recovery succeeds (req: R1).
- [ ] AC3 — After bootstrap, a tracked-files-only fixture passes root lint and default tests with a failing registry endpoint and a process-level assertion that the default test path launches no package install (req: R2).

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-26T07:13:46.819Z

- The template keeps its existing trusted Proto and Lefthook prerequisite. Generated-runner hooks belong to 0130.
- The existing install-capable integration lane stays available. Its setup matrix belongs to 0131.

### Design

Add root `bootstrap` in `package.json` as a sequence of root `bun install --frozen-lockfile` followed by `TS_BASE_TEST_INTEGRATION=1 bun run scripts/ts-base.ts ensure-scaffold-installs`. Retain the existing install implementation and pretest lane split. The bootstrap is a template-root script and naturally disappears when setup replaces the root manifest. Keep runtime checks in the root test harness and retain the scaffold install callback tests for failure and retry behavior.

### Plan

- [ ] Capture the cold-checkout failure in a disposable tracked-files-only test fixture and record the trusted Proto prerequisite (R1–R2).
- [ ] Add the bootstrap orchestration and extend `tests/scripts/divergence/scaffold-install.test.ts` for failure propagation if the existing assertions leave a gap (R1).
- [ ] Run the fixture with pinned Bun, compare lockfiles before and after, then check lint and default tests with installs disallowed. Document the command in README, AGENTS, and docs/04_DESIGN.md (R2).

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

<!-- Links to design docs, ADRs, related tasks/features. -->

### History
