---
schema_version: 1
name: Bind convergence approval to reviewed content and destination
status: todo
template: standard
created_at: 2026-12-26T06:40:18.411Z
updated_at: "2026-12-26T07:13:56.971Z"
priority: P2

estimate_hours: 6
---

## 0133. Bind convergence approval to reviewed content and destination

### Background

The convergence scanner classifies discovered content and builds copy proposals in `review.ts`. Existing proposals record destination and create/update/skip, without a content identity or an expected destination version. `apply.ts` re-reads and reclassifies source, then writes content with line-ending normalization and optional mode frontmatter. Code-only candidates already carry a source digest and are never copied.

**Refine corrections (2026-12-25)**

- Scope the audit to human-approved copy proposals and bytes written after transformation. Preserve the separate review-only code flow.
- Synthesize approval evidence from the same source snapshot used to classify the proposal. Reading it separately at review time would preserve the ambiguity this task fixes.

### Requirements

- [ ] R1. For approved copy proposals, bind the classified source snapshot, canonical destination, and destination's reviewed state to the write.
- [ ] R2. Refuse a write for stale or legacy evidence with a rerun-scan message. Preserve blocked and review-only candidate policy and the existing review/apply CLI flags.
- [ ] R3. Keep independent approved candidates eligible when one candidate is stale. Reapplying an already-completed copy leaves file bytes unchanged.

Scope excludes signing review artifacts, new approval user interfaces, new policy categories, and whole-batch rollback.

### Acceptance Criteria

- [ ] AC1 — An unchanged approved create or update writes exactly the reviewed output for generic and mode-specific candidates to the canonical destination (req: R1).
- [ ] AC2 — When the source, canonical destination, or prior destination state differs from the proposal, or when copy evidence is missing, the affected path stays unchanged and the CLI identifies the candidate and rescan action (req: R2).
- [ ] AC3 — Reapplying an already-applied proposal is a no-op; unaffected approvals can complete and blocked, unapproved, and review-only candidates remain unwritable (req: R3).

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-26T07:13:56.043Z

- Review artifacts are local operator evidence, with authenticity outside this task.
- Legacy artifacts remain readable in the review command. Applying their copy proposals requires a fresh scan.

### Design

Extend copy proposals in `types.ts` with optional `copyEvidence` containing `sourceDigest`, `outputDigest`, and `expectedDestinationDigest` (null for absent). Treat absent evidence as legacy at apply only. Build it from the classified scan snapshot in `scripts/ts-base.ts` and `review.ts`. Share the existing newline and supported-mode transformation between proposal and apply, and share canonical destination derivation with discovery. Reuse the existing digest convention. Apply checks source containment and the canonical destination at the write boundary, reuses the verified source snapshot for the actual write, rechecks destination identity just before publishing, and treats a destination already equal to approved output as an idempotent skip only after the source and proposal match. Report stale candidates using the existing blocked exit semantics plus an actionable diagnostic. Keep source contents out of the persisted evidence and rely on regular file writes constrained to project-owned candidate locations.

### Plan

- [ ] Add failing disposable-fixture assertions to `tests/scripts/agent-convergence/{review,apply}.test.ts` for changed source, changed destination, and legacy review evidence (R1–R2).
- [ ] Share copy preparation with the review path, persist copy evidence, and validate it before each apply write. Keep the current classification and mode gates (R1–R3).
- [ ] Verify idempotence, mixed batches, and CLI diagnostics through `tests/scripts/ts-base.test.ts`; update the convergence command/DTO contract in docs/04_DESIGN.md (R2–R3).

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- [ADR-001 and ADR-002](../00_ADR.md)
- [Convergence flow](../03_ARCHITECTURE.md#convergence-flow)

### History
