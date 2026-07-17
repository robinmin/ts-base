// Shared script blocks emitted into the promoted package.json. `SHARED_SCRIPTS`
// is the common base; `LIB_SCRIPTS` layers the lib-mode build + dist-smoke steps
// on top. App/cli/mono carry their scripts inline in their scaffold package.json
// since their workspace filters (apps/*, packages/*) drive the script graph
// directly — defining those here would re-route scripts away from the filter.

const SHARED_SCRIPTS = {
    prepare: 'lefthook install',
    test: 'NODE_ENV=test bun test --coverage --coverage-dir=.coverage --reporter=dots',
    'test:full': 'NODE_ENV=test bun test --update-snapshots --coverage --coverage-dir=.coverage',
    typecheck: 'tsc --noEmit',
    lint: 'biome check . && bun run typecheck',
    format: 'biome check . --write',
    autofix: 'bun run format && bun run typecheck',
    check: 'bun run lint && bun run test',
};

/** Default package.json scripts block for lib-mode projects. */
export const LIB_SCRIPTS = {
    ...SHARED_SCRIPTS,
    build: 'tsc -p tsconfig.build.json && bun scripts/fix-dist-esm-extensions.ts dist',
    'smoke:dist': 'bun scripts/smoke-dist-imports.ts',
    check: 'bun run lint && bun run build && bun run smoke:dist && bun run test',
};
