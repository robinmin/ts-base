# 00 — Architecture Decision Record (Library)

> **Status:** Accepted · **Date:** 2026-05-28 · **Scope:** project-wide, binding.
>
> This is the authoritative architecture decision record for the library. `AGENTS.md` points here; changes that contradict a decision below must supersede it with a new dated entry, not diverge silently.

## Context

A Bun + TypeScript + Biome **publishable library**. The design optimizes for runtime portability (Node, Bun, browser, edge), a small browser bundle, testable pure functions, and an automated dual-registry release.

---

## ADR-001 — Three-entry split with a runtime-agnostic core

**Decision.** The public surface is split across three entries (paths per ADR-005):

- `packages/lib/src/internal.ts` — the runtime-agnostic core (`add`, `greet`, `getRandomId`, `CoreOptions`). No `node:*`, no browser-only globals.
- `packages/lib/src/index.ts` — the Node/Bun entry; re-exports the core and adds Node-specific helpers (`getSecureRandomId` via `node:crypto`).
- `packages/lib/src/browser.ts` — the browser entry; re-exports the core and provides the same `getSecureRandomId` via Web Crypto (`crypto.getRandomValues`).

**Rationale.** Keeping platform APIs out of the core lets the same logic run unchanged anywhere, while letting consumers (and bundlers) pick the entry whose secure-random implementation matches their runtime. Each entry re-exports the core so consumers get one coherent API regardless of entry point.

**Consequences.** Any code touching a platform API (`node:*`, `crypto`, `btoa`, DOM) belongs in `index.ts` or `browser.ts`, **never** in `internal.ts`. New shared logic goes in the core; new platform-specific behavior must be implemented in both entries to keep parity.

---

## ADR-002 — `tsc` emit to `dist/`, dual Node + browser exports

**Decision.** The library is emitted with **tsc** to `packages/lib/dist/`, then `packages/lib/scripts/fix-dist-esm-extensions.ts` patches emitted runtime JS specifiers for Node-compatible ESM. `packages/lib/package.json` declares conditional `exports` mapping `.` → `dist/index.js` and `./browser` → `dist/browser.js`, with matching `.d.ts` types, `sideEffects: false`, and `files: ["dist"]`.

**Rationale.** `tsc` keeps library output transparent and debuggable while emitting both JS and declaration files with the dual-entry layout the export map needs. Source imports remain extensionless for authoring ergonomics; the build step owns the runtime ESM extension rewrite. `sideEffects: false` enables consumer tree-shaking. Publishing only `dist` keeps the package lean.

**Consequences.** The browser bundle is size-budgeted (see ADR-004). zod and other app-level dependencies are deliberately excluded from a library's deps. TypeScript is a `peerDependency` (`>=5.4 <7`), not a hard dep — consumers compile against their own.

---

## ADR-003 — Dependency-injected RNG for deterministic tests

**Decision.** `getRandomId(random = Math.random)` takes its randomness source as a parameter.

**Rationale.** Pure functions with injected non-determinism are testable without mocking globals. A test can pass a fixed `() => 0.5` and assert exact output, encoding the behavior under a known condition rather than the implementation.

**Consequences.** Any new non-deterministic primitive (time, randomness, IO) should follow the same injection pattern so the core stays unit-testable.

---

## ADR-004 — Automated release via release-please + npm + JSR

**Decision.** Versioning and publishing are automated through release-please, publishing to **both npm and JSR**. `release-please-config.json`, `.release-please-manifest.json`, and `jsr.json` are promoted to the repo root at setup; the workflow lives in `.github/workflows/release-please.yml`. Per ADR-005 the configs sit at the workspace root but **target `packages/lib`** — the manifest is keyed `packages/lib`, and `jsr.json` exports resolve into `packages/lib/src/`.

**Rationale.** Conventional Commits drive semver bumps and changelog generation with no manual version edits. Dual-registry publish reaches both the npm and the Deno/JSR ecosystems from one source. release-please must see the whole repo to read commit history, so its config belongs at the root even though the package it versions is nested.

**Consequences.** Commit discipline is load-bearing — `feat:`/`fix:` and `BREAKING CHANGE:` footers directly determine published versions. The manifest version and `packages/lib/package.json` version must agree, or the first release computes its bump from the wrong base — setup pins both at promotion time. release-please also updates root `jsr.json`; the workflow keys release detection to `packages/lib` and runs npm publication from that package rather than the private workspace root. The `size` gate must pass before release; exceeding it is an architectural signal, not a number to bump casually.

---

## ADR-005 — Workspace layout with a single publishable package

**Date:** 2026-07-17 · **Supersedes:** nothing (the flat layout predated this record).

**Decision.** Lib mode promotes a Bun-workspaces layout rather than a flat `src/` root: the published package lives in `packages/lib` (`src/`, `tests/`, `scripts/`, emitting `dist/`), shared tsconfig in `tooling/typescript`, and the repo root is a **private workspace root** that proxies `build`/`test`/`typecheck`/`smoke:dist` through Bun `--filter './packages/*'`. There is no `apps/` — lib ships no deployable. `scripts/divergence/setup.ts` promotes lib through the same `setupWorkspace` function as app/cli/mono; the flat `setupFlat` path is deleted.

**Rationale.** Lib was the last mode on a bespoke promotion path, which meant every divergence change had to be written and tested twice (`setupFlat` alongside `setupWorkspace`). Collapsing to one path removes that duplication and a class of "why does lib behave differently" drift, and it gives the library room to grow a second package without a re-layout. The workspace overhead is small because the divergence path is now shared rather than duplicated.

**Consequences.** The repo root is no longer the published package — publishing must target `packages/lib`, and anything reading `./package.json` for the version reads the private root instead. Package-local test settings such as coverage thresholds live in `packages/lib/bunfig.toml`, because workspace scripts execute in that package cwd. The dist build tools live in `packages/lib/scripts/` because `smoke-dist-imports.ts` resolves `dist/` relative to its own parent directory. Root scripts proxy through `--if-present`, which exits 0 when a filter matches nothing, so the generated-project gate asserts the `dist/` artifacts exist rather than trusting a green build.

---

## ADR-006 — TypeScript 7 supported by the library peer range

**Status:** Accepted · **Date:** 2026-11-07 · **Amends:** ADR-002.

**Decision.** Widen `packages/lib`'s TypeScript peer range from `>=5.4 <7` to `>=5.4 <8` and use TypeScript 7 in the scaffold toolchain. The `tsc` emit and dual-entry export contracts are unchanged.

**Why.** The generated project can use the current compiler without imposing that same major version on library consumers.

**Detail:** `src-lib/package.json`, `src-lib/packages/lib/package.json`, and generated-library build/smoke verification.

---

## Decisions deliberately deferred

- **Framework integrations / React bindings** — out of scope; a new entry + ADR if needed.
- **Runtime dependencies** — none today; adding one is a deliberate decision (affects bundle size and consumers).
