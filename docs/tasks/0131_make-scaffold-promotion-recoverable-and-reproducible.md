---
schema_version: 1
name: Make scaffold promotion recoverable and reproducible
status: todo
template: standard
created_at: 2026-12-26T06:40:18.411Z
updated_at: "2026-12-26T07:14:20.993Z"
priority: P2

estimate_hours: 10
---

## 0131. Make scaffold promotion recoverable and reproducible

### Background

In `scripts/divergence/setup.ts`, `setupWorkspace` moves workspace directories before later steps and removes the selected scaffold directory. Both setup entry points remove the template lock. The integration executor invokes `runSetupDirect`, adds a format pass before the baseline snapshot, and can therefore hide a public CLI first-run difference. The existing directory guard, YAML scalar fix, and clean preservation are already in the working tree.

**Refine corrections (2026-12-25)**

- A scratch public setup of `@aaa/starter` accepted a Bun 1.5.0 offline frozen install after transforming the selected monorepo lock's workspace identities and root name. A second scratch run of app with both cleanup flags also passed offline frozen install after deleting the config workspace record, its dependency edge, and its workspace locator. The remaining modes, flag permutations, failure recovery, and cross-platform behavior still require dedicated implementation tests.
- Keep the documented installed Biome format step in the shared first-run sequence. Remove the compensating hard-coded import reorderings and any test-only format step.

### Requirements

- [ ] R1. Preflight setup-owned source inputs and destination collisions before moving any live path. An injected apply failure restores the same project contents and allows a clean retry.
- [ ] R2. Generate a first frozen-installable lockfile from the selected scaffold with its remaining external package resolutions and integrity metadata preserved, including app flag combinations.
- [ ] R3. Exercise all four modes through the public setup command using the same installed Biome formatting sequence documented to consumers.

Keep the current CLI flags and mode layouts. This task owns the generated-project runner and retains generous coverage of setup. CI workflow policy, template bootstrap, and first-use probes belong to 0130, 0129, and 0132 respectively.

### Acceptance Criteria

- [ ] AC1 — Missing source input, a destination collision, and an injected recoverable mid-apply failure leave fixture paths, file bytes, and symlink targets intact. Retrying after removing the failure completes setup (req: R1).
- [ ] AC2 — All defaults plus app with `--no-db`, `--no-config`, and both flags have an initial lockfile and pass `bun install --frozen-lockfile`. Matching external package records preserve their resolutions and integrities (req: R2).
- [ ] AC3 — The public quick-start sequence generates a default and a scoped name, formats with installed Biome, and passes generated lint and build for all four modes. Git status remains clean after snapshot and verification (req: R3).

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-26T07:13:51.242Z

- Recovery covers errors in the current setup run. Process termination and power-loss recovery are outside scope.
- Use the generated project's installed Biome via the same documented command in onboarding and the test runner.

### Design

Keep one promotion implementation in `scripts/divergence/setup.ts`. Resolve mode inputs and a concrete setup-owned path list before mutation. Prepare promoted content in a sibling temp directory on the same filesystem. During publish record completed live-path changes, retain originals in that sibling until success, and restore in reverse order on recoverable failure. Include files setup already owns across manifests, tooling, workflows, agent files, and scoped content. Preserve unrelated user files.

Read the selected Bun text lockfile before scaffold cleanup. Parse it with `Bun.JSONC.parse` and preserve lockfile version, external tuples, and integrity fields. Rewrite the promoted root workspace name and workspace identities and references to match rewritten manifests. For app `--no-config`, remove the config workspace, its dependent workspace entry, and its workspace locator. Keep `--no-db` lock-neutral. Validate on v1 and v2 lockfiles with Bun 1.5.0. Avoid blanket string replacement of graph metadata when only workspace fields need changes.

Update `test-setup-executor.ts` and `test-setup.ts` to run `bun run setup --mode=<mode>` in the generated fixture. Route installed Biome formatting through the documented quick-start sequence before the baseline snapshot. Leave stable generated verification hooks for 0132.

### Plan

- [ ] Add cold tracked-file fixture checks for collisions and a forced apply failure, then implement setup preflight, staging, and reverse restoration (R1).
- [ ] Add lockfile transformation at the setup workspace boundary. Verify each mode and app flag combination through frozen installs and external resolution comparisons (R2).
- [ ] Remove hard-coded import sorting and duplicated promotion behavior, switch the generated runner to public setup, and keep docs and tests on the same formatter sequence (R3).
- [ ] Run full default and scoped generation, generated lint/build, and Bun test and integration gates. Update docs/03_ARCHITECTURE.md and docs/04_DESIGN.md (R1–R3).

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- [Divergence decisions](../00_ADR.md)
- [Bun text lockfiles](https://bun.com/docs/pm/lockfile)

### History
