---
schema_version: 1
name: Bind convergence approval to reviewed content and destination
status: done
template: standard
created_at: 2026-12-26T06:40:18.411Z
updated_at: "2026-12-26T19:54:44.763Z"
priority: P2

estimate_hours: 6
done_forced: "false"
done_reason: unforced close
---

## 0133. Bind convergence approval to reviewed content and destination

### Background

The convergence scanner classifies discovered content and builds copy proposals in `review.ts`. Existing proposals record destination and create/update/skip, without a content identity or an expected destination version. `apply.ts` re-reads and reclassifies source, then writes content with line-ending normalization and optional mode frontmatter. Code-only candidates already carry a source digest and are never copied.

**Refine corrections (2026-12-25)**

- Scope the audit to human-approved copy proposals and bytes written after transformation. Preserve the separate review-only code flow.
- Synthesize approval evidence from the same source snapshot used to classify the proposal. Reading it separately at review time would preserve the ambiguity this task fixes.

### Requirements

- [x] R1. For approved copy proposals, bind the classified source snapshot, canonical destination, and destination's reviewed state to the write.
- [x] R2. Refuse a write for stale or legacy evidence with a rerun-scan message. Preserve blocked and review-only candidate policy and the existing review/apply CLI flags.
- [x] R3. Keep independent approved candidates eligible when one candidate is stale. Reapplying an already-completed copy leaves file bytes unchanged.

Scope excludes signing review artifacts, new approval user interfaces, new policy categories, and whole-batch rollback.

### Acceptance Criteria

- [x] AC1 — An unchanged approved create or update writes exactly the reviewed output for generic and mode-specific candidates to the canonical destination (req: R1).
- [x] AC2 — When the source, canonical destination, or prior destination state differs from the proposal, or when copy evidence is missing, the affected path stays unchanged and the CLI identifies the candidate and rescan action (req: R2).
- [x] AC3 — Reapplying an already-applied proposal is a no-op; unaffected approvals can complete and blocked, unapproved, and review-only candidates remain unwritable (req: R3).

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-26T07:13:56.043Z

- Review artifacts are local operator evidence, with authenticity outside this task.
- Legacy artifacts remain readable in the review command. Applying their copy proposals requires a fresh scan.

### Design

Extend copy proposals in `types.ts` with optional `copyEvidence` containing `sourceDigest`, `outputDigest`, and `expectedDestinationDigest` (null for absent). Treat absent evidence as legacy at apply only. Build it from the classified scan snapshot in `scripts/ts-base.ts` and `review.ts`. Share the existing newline and supported-mode transformation between proposal and apply, and share canonical destination derivation with discovery. Reuse the existing digest convention. Apply checks source containment and the canonical destination at the write boundary, reuses the verified source snapshot for the actual write, rechecks destination identity just before publishing, and treats a destination already equal to approved output as an idempotent skip only after the source and proposal match. Report stale candidates using the existing blocked exit semantics plus an actionable diagnostic. Keep source contents out of the persisted evidence and rely on regular file writes constrained to project-owned candidate locations.

### Plan

- [x] Add failing disposable-fixture assertions to `tests/scripts/agent-convergence/{review,apply}.test.ts` for changed source, changed destination, and legacy review evidence (R1–R2).
- [x] Share copy preparation with the review path, persist copy evidence, and validate it before each apply write. Keep the current classification and mode gates (R1–R3).
- [x] Verify idempotence, mixed batches, and CLI diagnostics through `tests/scripts/ts-base.test.ts`; update the convergence command/DTO contract in docs/04_DESIGN.md (R2–R3).

### Solution

Goal: bind convergence apply writes to the reviewed source snapshot, rendered output, and destination state. Non-goals: artifact signing, new approval UI, new policy categories, whole-batch rollback. AC ids: AC1, AC2, AC3.

| File | Change |
| --- | --- |
| `scripts/agent-convergence/types.ts:55` | Adds `CopyEvidence` (`sourceDigest`, `outputDigest`, `expectedDestinationDigest`) to copy candidates and optional `diagnostics` on `ApplyResult`. |
| `scripts/agent-convergence/paths.ts:46` | `canonicalDestination` validates and normalizes the project-owned destination for the candidate's copy type, shared by review and apply. |
| `scripts/agent-convergence/review.ts:16-34` | Shared `digestText` and `renderCopyOutput` (trailing newline + mode-specific `supported-modes` annotation). |
| `scripts/agent-convergence/review.ts:37` | `proposeChange` builds evidence from the classified scan snapshot and records the reviewed destination digest. |
| `scripts/agent-convergence/review.ts:94` | `createReview` accepts the scan `sourceContents` snapshot and returns candidates carrying `copyEvidence`. |
| `scripts/agent-convergence/apply.ts:28` | Validates evidence before every write: source digest, live reclassification, canonical destination, rendered output digest, destination state and a pre-write recheck; idempotent skip when destination equals approved output; stale/legacy blocks push actionable `diagnostics`. |
| `scripts/ts-base.ts:140` | Builds the scan snapshot map and passes it to `createReview`; CLI apply prints diagnostics. |
| `tests/scripts/agent-convergence/review.test.ts:61` | Snapshot binding and rendered destination digest coverage. |
| `tests/scripts/agent-convergence/apply.test.ts:87-203` | Create/update exact output, mode-specific output, unchanged bytes idempotent skip, stale source/destination/legacy/canonical-destination blocks, mixed-batch independence, blocked/unapproved/review-only gates. |
| `tests/scripts/ts-base.test.ts:271-380` | CLI idempotent reapply, mixed-batch stale diagnostics, legacy review evidence exit 2 with rescan hint. |
| `docs/04_DESIGN.md:49` | Convergence command surface and `copyEvidence` DTO contract. |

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
| P4 | — | — | No findings (verify verdict PASS) |

### References

- [ADR-001 and ADR-002](../00_ADR.md)
- [Convergence flow](../03_ARCHITECTURE.md#convergence-flow)

### History

- 2026-12-26T19:18:01.527Z todo → wip (system)
- 2026-12-26T19:21:08.539Z wip → testing (system)
- 2026-12-26T19:21:09.165Z testing → done (system)

