# AGENTS.md

Guidance for AI coding agents working in this repository. `CLAUDE.md` and `GEMINI.md` symlink here.

## Project

Bun + TypeScript + Biome library. Bun-workspaces layout with a single publishable package:

```
packages/lib/          the published package — src/, tests/, scripts/, dist/
tooling/typescript/    shared tsconfig base every package extends
```

The repo root is a **private workspace root**: it is never published, and proxies `build`/`test`/
`typecheck` to the packages through Bun `--filter`. `packages/lib/package.json` carries the
publishable metadata (`exports`, `types`, `browser`, `sideEffects`, `files`, `peerDependencies`).

- **Entry points:** `packages/lib/src/internal.ts` (runtime-agnostic core), `packages/lib/src/index.ts` (Node/Bun, uses `node:crypto`), `packages/lib/src/browser.ts` (browser, uses Web Crypto). Built with `tsc` to `packages/lib/dist/`, then patched by the Bun dist ESM extension fixer.
- **Package manager / test runner:** Bun `1.5.0`. No npm/pnpm/yarn.
- **Language / compiler:** TypeScript `~7.1.2`, strict mode.
- **Lint + format:** Biome `2.6.12`. No ESLint, no Prettier.
- **Dependencies:** edit external versions in the root `package.json` catalog, then run `bun install` at the root and commit `bun.lock`. Use `catalog:` in private workspaces, `workspace:*` for local links, and explicit semver for peer ranges.
- **Tool versions:** pinned in `.prototools` via [proto](https://moonrepo.dev/proto). Run `proto trust .prototools` then `proto use` to install.
- **Git hooks:** Lefthook — run `bun run hooks:install` after `bun install` to wire them. **Conventional commits:** cocogitto (`cog`).
- **Release:** release-please + npm + JSR (`.github/workflows/release-please.yml`).

Never introduce a new runtime, package manager, linter, or formatter.

## Documentation map

Each doc owns exactly **one question** about the system and is the single source of truth for it.
A fact lives in **one** doc; other docs link to it, never restate it. Read the doc that governs
your change before editing code; edit the **authoritative** doc for the topic, never patch a
symptom in a derived one.

**Conflict rule:** lower number wins. `00_ADR` is binding and overrides all others on *decisions*;
`01_PRD` is authoritative on *scope*. On conflict, fix the authoritative doc and flag the drift.
`docs/99_PROJECT_CONSTITUTION.md` is authoritative on *process* — how these files are
maintained (edit rules, sync triggers, drift audits, writing rules). It holds no project content,
so the two axes never collide. Read it before editing any doc below. Each numbered doc carries
its contract as YAML frontmatter (constitution §4.3).

| Doc | Owns the question | Authority | Read / edit when |
|-----|-------------------|-----------|------------------|
| `docs/00_ADR.md` | **WHY** — which cross-cutting decision was made, and the one-line reason | **Authoritative** (wins all) | Read before any structural change; add a dated entry before diverging from a decision |
| `docs/01_PRD.md` | **WHAT** — product vision, users, scope (in / out / deferred) | **Authoritative on scope** | Read before adding a command/feature; edit when scope changes |
| `docs/02_ROADMAP.md` | **WHEN** — phases, current vs deferred, sequencing | Derived | Read to place work in a phase; edit when phase status changes |
| `docs/03_ARCHITECTURE.md` | **HOW** — module boundaries, data flow, runtime model, invariants, the *rationale* behind a decision | Derived (ADR wins) | Read before cross-module/seam/schema work; edit when boundaries or mechanisms change |
| `docs/04_DESIGN.md` | **SURFACE** — concrete shapes: every CLI command, flag, config key, env var, table, DTO | Derived | Read/edit when changing a command, flag, env var, or schema |
| `docs/05_FEATURES.md` | **STATUS** — feature decomposition + state (✅ done / 🔶 partial / ⏳ planned / 💤 deferred) | Derived | Read to find a feature's state; edit when a feature's status changes |
| `docs/99_PROJECT_CONSTITUTION.md` | **PROCESS** — how the files above are maintained: edit rules, same-commit sync triggers, drift audits, lessons | **Authoritative on process** | Read before editing any doc above; lessons machine-appendable per its §8 |
| `AGENTS.md` (this file) | **ENTRY** — stack, commands, gates, conventions + this doc map | Derived (from 99 + 00/01/04) | Read first every session; factual blocks regenerated from code, never from memory |

**Routing — put each fact in its owning doc, link from the rest:**

- Decision + one-line reason → `00`. Rationale/consequences in depth → `03`.
- Scope (in/out/deferred) → `01`. Mechanism / data flow / invariants → `03`.
- Command/flag/config/schema/DTO shapes → `04`. Phase timing → `02`. Feature status → `05`.
- If you're writing *how it's built* or *why* inside `00`/`01`/`02`, it belongs in `03`/`04`.

A code change that contradicts `00_ADR.md` requires adding a new dated ADR entry that supersedes the
old one **first** — never silently diverge. Any new cross-cutting choice (new app/package, transport
swap, auth boundary, DB swap) gets a new ADR entry pointing to its `03`/`04` detail. A change that
touches a command/config/schema keeps `04_DESIGN.md` in sync in the **same commit**.

## Code style (enforced by `biome.json`)

- 4-space indent, `lineWidth` 120.
- **Single quotes**, semicolons always, trailing commas everywhere.
- `interface` for object shapes, `type` for unions/intersections.
- Imports/exports are auto-sorted by Biome — don't hand-order them.
- `any` is an **error** (`noExplicitAny`). Narrow the type; if unavoidable, justify with `// biome-ignore`.
- TS source imports use extensionless relative specifiers (e.g. `import { x } from './foo'`). `packages/lib/scripts/fix-dist-esm-extensions.ts` patches emitted `dist/*.js` specifiers for Node-compatible ESM.

## Commands

```bash
bun run bump-ver <version>  # manual only, see docs/04_DESIGN.md before use
bun run drop-tags <version> # delete the local release tag for that package
bun run lint       # biome check + tsc --noEmit  (the gate)
bun run hooks:install # wire Lefthook git hooks explicitly
bun run typecheck  # tsc --noEmit only
bun run format     # biome check --write          (autofix)
bun run autofix    # format then type-check
bun run test       # one universal coverage run across every workspace (dots)
bun run test:full  # same run with snapshot updates (text reporter)
bun run spur-check # quiet gate: dots + rule summary (--no-logo)
bun run spur-check:full  # verbose gate: logo + per-rule progress
bun run build      # tsc emit to dist/ + Bun ESM extension fixer
bun run smoke:dist # import built Node/browser entries
```

## Verification gate (all must pass before "done")

1. `bun run lint` clean — Biome **and** `tsc --noEmit`.
2. `bun run test` passes; no test skipped, `.skip`'d, or commented out to go green.
3. `bun run build` succeeds.
4. `bun run smoke:dist` succeeds against the emitted `packages/lib/dist/`.
5. `git status` shows only intentional changes.

If a check fails, fix the root cause. **Never** bypass with `--no-verify`, `--force`, or new `biome-ignore` suppressions added solely to silence the gate.

## Testing

- Tests live in `tests/` next to the code they cover (`packages/lib/tests/*.test.ts`), using `bun:test`.
- `bun run test` runs the suite once from the root across every workspace and writes the single
  `.coverage/lcov.info` the Spur coverage gate reads.
- Coverage requires **line >= 90% and function >= 90%** per file: the root run enforces the root
  `bunfig.toml` threshold, and each package `bunfig.toml` mirrors it for package-local runs and
  ignores `../**` so a workspace dependency's uncovered code cannot fail the depending package.
- Names describe behavior under a condition; assertions tie to the requirement, not the implementation. Inject dependencies (e.g. the RNG in `getRandomId`) to keep tests deterministic.

## Architecture decision record (binding)

`docs/00_ADR.md` is the **authoritative architecture decision record** for this project. It captures the decisions that define the library's shape — the three-entry split (`internal.ts` runtime-agnostic core, `index.ts` Node, `browser.ts` browser), the `tsc` build to `dist/` plus ESM extension fixer, the dual npm + JSR release flow, the dependency-injected RNG for testability. Treat it as a constraint, not a suggestion:

- Read it before any non-trivial change to the entry-point split, the runtime-agnostic boundary, or the bundling/release config.
- Changes that contradict a recorded decision require updating the ADR first (add a new dated entry that supersedes the old one) — never silently diverge.
- New cross-cutting architectural choices (a new entry point, an added runtime dependency, a new export surface) get a new ADR entry in the same file.

## Conventions & boundaries

- Conventional Commits required (`feat:`, `fix:`, `docs:`, `chore:`, ...). Breaking changes go in a `BREAKING CHANGE:` footer; release-please drives versioning.
- Keep `packages/lib/src/internal.ts` runtime-agnostic — no `node:*` or browser-only APIs there. Put Node-only code in `index.ts`, browser-only in `browser.ts`.
- `vendors/` is reference-only — **never modify** files there.
- Never commit secrets, `.env*`, or credentials. Never edit `.github/workflows/` without approval.
- Surgical changes only: touch what the task needs; no drive-by refactors, no speculative abstractions, no comments that restate what the code already says.
