# Spur Rules

Project-owned Spur 0.4.27 rule overlays for ts-base's scripts and four scaffold layouts.
Local files shadow the same relative paths in global/bundled catalogs. Additional catalog
rules can still join a category, so presets explicitly disable constraints that target
other architectures instead of relying on machine-global state.

## Categories

| Category | Directory | Purpose |
| --- | --- | --- |
| `typescript` | `typescript/` | Bun tooling, output boundaries, suppression bans, debugger and mock-leak checks |
| `structure` | `structure/` | Secrets/file safety, test placement, focused/skipped tests |
| `boundary` | `boundary/` | Bun-native SQL placement and repository-script environment access |
| `strict` | `strict/` | HTTP-client hygiene and local rule-file validation |
| `quality` | `quality/` | Per-file coverage and advisory TSDoc checks |
| `migration` | `migration/` | On-demand ripgrep-pattern dialect validation |

Source globs cover `scripts/`, `src-app/`, `src-cli/`, `src-lib/`, and `src-monorepo/`,
including nested `apps/*` and `packages/*` workspaces. Generated-project architecture
exceptions are documented beside the relevant rule.

## Presets

| Preset | When | Extends |
| --- | --- | --- |
| `recommended-pre-check` | Before tests | `typescript`, `structure`, `boundary`, `strict` |
| `recommended-post-check` | After tests | `quality` |
| `strict-check` | Strict rules only | `strict` |
| `rg-migration` | On demand | `migration` |

Validate the catalog with `spur rule validate --json` and inspect the resolved rules with
`spur rule list --preset <name> --json` before changing a gate.
