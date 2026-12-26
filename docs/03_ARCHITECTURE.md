---
doc: 03_ARCHITECTURE
owns: HOW — module boundaries, data flow, runtime model, invariants, the rationale behind a decision
authority: derived
version: 1.0.0
derived_from: [00_ADR, 01_PRD]
owner: maintainers
updated_at: 2026-12-26
read_before: cross-module, seam, or schema work
edit_rules: 99 §6.4
sync: [T1]
---

# Architecture Overview

## System Shape

`ts-base` has three major surfaces:

1. **Template scaffolds** — app, lib, cli, and mono source trees promoted by setup.
2. **Project tooling** — Bun scripts that initialize, verify, and converge project experience.
3. **Agent capability source** — canonical `.claude` skills and commands, exposed to other agents through symlinks or generated adapters.

## Divergence Flow

```text
package.json
scripts/divergence/setup.ts
src-app (workspace) | src-lib (workspace) | src-cli (workspace) | src-monorepo (workspace)
AGENTS-<mode>.md
docs/00_ADR-<mode>.md
        |
        v
generated single-mode project
```

`scripts/divergence/setup.ts` selects a mode, preflights every setup-owned source input and destination collision before touching a live path, prepares the promoted tree in a sibling staging directory, and publishes the path-level diff onto the project root with reverse-order restoration on a recoverable failure. It swaps the mode-specific agent contract and ADR into place, moves workflows, removes unused scaffolds, and deletes template-only setup scripts. All four modes promote a workspace layout; library mode publishes the single `packages/lib` package. The selected scaffold's `bun.lock` is transformed (`promoteLockfile` over `Bun.JSONC.parse`): workspace names, workspace dependency keys and workspace locators are rewritten for the project scope, and app `--no-config` drops the `packages/config` workspace with its dependency edge and locator, while external package resolutions and integrity metadata stay unchanged so the first `bun install --frozen-lockfile` succeeds. See ADR-007.

Setup checks the live tree against the staging baseline before publishing and journals each replacement before writing it. If restoration fails, setup retains the remaining backups in the sibling staging directory and reports their path.

The selected workspace manifest and its lockfile carry the dependency catalog together. Promotion preserves the catalog and its references when rewriting workspace identities, including when app setup removes the config workspace. The template root has its own dependency graph. See ADR-008.

## Convergence Flow

```text
source project
    |
    v
discover candidates
    |
    v
classify: generic | mode-specific | ts-libs-candidate | project-specific | sensitive | unknown
    |
    v
review artifact
    |
    v
explicit approval
    |
    v
apply canonical .claude content and adapters
```

Convergence is dry-run by default. Apply mode requires explicit candidate IDs and blocks sensitive candidates regardless of approval input. Apply writes an approved copy only after verifying the classified source snapshot, rendered output, and reviewed destination state; missing or mismatched evidence blocks that candidate with a rescan diagnostic, and a destination already equal to the approved output is skipped without writing. Mode-specific candidates are written with a `supported-modes` frontmatter annotation, and apply refreshes the `.agents/skills` adaptor symlink; `scripts/divergence/setup.ts` later prunes annotated capabilities that do not support the chosen mode.

## CLI Boundary

New convergence tooling uses one entrypoint:

```text
scripts/ts-base.ts
└── converge
    ├── scan
    ├── review
    └── apply
```

The CLI entrypoint owns argument parsing and output. Testable modules own discovery, classification, review rendering, and applying approved changes.

## Module Boundary

```text
scripts/
  ts-base.ts
  agent-convergence/
    types.ts
    paths.ts
    discovery.ts
    classify.ts
    review.ts
    apply.ts
  divergence/
    setup.ts
    clean.ts
    scaffold-install.ts
    test-setup.ts
    test-setup-executor.ts
    first-use-probes.ts
```

- `types.ts` defines the stable review schema.
- `paths.ts` resolves project-root-safe paths.
- `discovery.ts` scans known agent capability locations.
- `classify.ts` applies deterministic safety and ownership heuristics.
- `review.ts` writes and renders review artifacts.
- `apply.ts` writes only explicitly approved candidates.
- `divergence/setup.ts` preflights and publishes the staged workspace promotion, including the lockfile transform.
- `divergence/test-setup.ts` and `test-setup-executor.ts` drive generated projects through the public setup command.
- `divergence/first-use-probes.ts` verifies the packed library consumer and the monorepo Vite `/rpc` proxy.

## Ownership Boundary

### `ts-base`

- Setup flow and mode scaffolds.
- Agent skills and slash commands.
- Template-level conventions.
- Convergence review/apply workflow.
- Documentation contracts.

### `ts-libs`

- Runtime abstractions.
- Pure utilities.
- Framework-agnostic reusable components.
- Shared validation helpers.
- Reusable CLI primitives.
- Workflow/rule engines and agent-runner libraries.

## Quality Boundary

`bun run lint` and `bun run test` are the base gate. `bun run spur-check` is the architecture/workflow quality harness for changes that affect project direction, convergence, or reusable rules.

## Security Boundary

Convergence treats source projects as untrusted input:

- Do not execute source-project commands.
- Do not import `.env*`, credentials, tokens, key files, or private endpoints.
- Do not follow symlinks that escape the source project unless explicitly allowed by future design.
- Do not write outside the `ts-base` project root during convergence.
