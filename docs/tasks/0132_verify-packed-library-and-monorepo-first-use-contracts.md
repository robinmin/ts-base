---
schema_version: 1
name: Verify packed library and monorepo first-use contracts
status: todo
template: standard
created_at: 2026-12-26T06:40:18.411Z
updated_at: "2026-12-26T07:13:54.580Z"
priority: P2

estimate_hours: 5
dependencies: ["0131"]
---

## 0132. Verify packed library and monorepo first-use contracts

### Background

The library's fixed declaration emit has passed a one-off NodeNext test against a locally packed tarball. The monorepo's Vite proxy has passed a one-off oRPC list through live Vite and Bun servers. `verifyPromotedLib` still checks direct dist artifacts and the JavaScript smoke. `verifyPromotedMonorepo` still finishes with build and Git status. Neither automated entry point covers the corresponding first-use probe.

**Refine corrections (2026-12-25)**

- Keep the two runtime fixes as verified baseline behavior and add integration coverage only.
- The HTTP probe verifies browser-origin routing through Vite. Browser automation is unnecessary for this contract.
- The probe hooks depend on 0131's final public setup runner. Recheck the final executor API and snapshot timing when 0131 lands.

### Requirements

- [ ] R1. The generated lib integration verifies named package imports for both exports from a local tarball in a separate NodeNext consumer.
- [ ] R2. The generated mono integration exercises its actual Vite configuration and a live Bun API via a same-origin oRPC request, with isolated addresses and reliable teardown.

Keep this work in install-capable integration. Production exports, Vite behavior, and test-lane policy remain outside scope.

### Acceptance Criteria

- [ ] AC1 — A disposable consumer installs the generated local tarball and typechecks both package exports with `tsc --noEmit --module NodeNext`. System Node imports both exports by package name, and a fixture with a broken declaration specifier fails the typecheck (req: R1).
- [ ] AC2 — Vite forwards `/rpc/list` to an ephemeral live Bun API using the generated config. The real web client decodes a contract-valid response, and missing proxy configuration fails the probe (req: R2).
- [ ] AC3 — Temporary consumers, long-running processes, and listeners are cleaned after success and forced failure, with no generated-project Git changes (req: R1, R2).

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-26T07:13:53.630Z

- Use the existing system Node prerequisite from `smoke:dist`, and the generated workspace's installed TypeScript.
- 0131 must stabilize the public promotion runner before these checks are wired. No test-only required project dependencies or browser runner.

### Design

Extend `verifyPromotedLib` after the existing build and dist smoke. Pack `packages/lib` with Bun into a temporary sibling, install it into an isolated consumer, and typecheck a small .mts file by package name. Run the runtime check with system Node using a .mjs entry. Extend `verifyPromotedMonorepo` after build via the real integration executor. Run Bun with an ephemeral loopback listener and load the actual Vite config. Assert its default /rpc target, then point that proxy at the isolated Bun port for the smoke. Reuse the generated web oRPC client with Vite's origin and JSON RPC path. Capture diagnostics and close both servers in a finally block with bounded timeouts.

### Plan

- [ ] After 0131, confirm the generated executor and its cleanup/snapshot contract.
- [ ] Add the temporary tarball and NodeNext consumer check next to the existing library verification. Verify runtime and declaration regression signals (R1).
- [ ] Add the Vite/Bun HTTP probe and exercise successful, missing-proxy, and failed-teardown scenarios as applicable (R2).
- [ ] Run both promoted checks from the explicit integration lane and verify cleanup and an unchanged Git snapshot (R1–R2).

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

<!-- Links to design docs, ADRs, related tasks/features. -->

### History
