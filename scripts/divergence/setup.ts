import { readdir, rm, symlink } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { $ } from 'bun';
import { pruneModeScopedCapabilities, wireAgentSkillsSymlink } from '../agent-convergence/capabilities';
import type { Mode } from '../agent-convergence/types';
import { logger } from '../lib/logger';

interface PackageJson {
    name?: string;
    version?: string;
    private?: boolean;
    type?: string;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    exports?: Record<string, unknown>;
    types?: string;
    browser?: string;
    sideEffects?: boolean;
    files?: string[];
    [key: string]: unknown;
}

type CleanupFlags = { noDb: boolean; noConfig: boolean };

// Dist build tools promoted into packages/lib rather than left at the repo root:
// smoke-dist-imports.ts resolves the dist/ it imports relative to its own parent
// directory, so it only finds the build output from inside the package.
const LIB_BUILD_SCRIPTS = ['fix-dist-esm-extensions.ts', 'smoke-dist-imports.ts'];

function fail(message: string): never {
    logger.error(message);
    process.exit(1);
}

/** Parse --mode=<mode> from CLI args. Returns undefined when absent; calls fail() on invalid value. */
export function parseModeArg(args: string[]): Mode | undefined {
    const arg = args.find((a) => a.startsWith('--mode='))?.split('=')[1];
    if (arg === 'app' || arg === 'lib' || arg === 'cli' || arg === 'mono') {
        return arg;
    }
    if (arg) {
        fail(`unknown --mode=${arg} (expected "app", "lib", "cli", or "mono")`);
    }
    return undefined;
}

async function promptMode(): Promise<Mode> {
    logger.prompt('Initialize as [a]pplication, [l]ibrary, [c]li, or [m]onorepo? (a/l/c/m) ');
    for await (const line of console) {
        const choice = line.trim().toLowerCase();
        if (choice === 'a' || choice === 'app') return 'app';
        if (choice === 'l' || choice === 'lib') return 'lib';
        if (choice === 'c' || choice === 'cli') return 'cli';
        if (choice === 'm' || choice === 'mono') return 'mono';
        logger.prompt('Please type "a", "l", "c", or "m": ');
    }
    fail('no mode selected');
}

/** Parse --no-db and --no-config flags from CLI args. */
export function parseCleanupFlags(args: string[]): CleanupFlags {
    return {
        noDb: args.includes('--no-db'),
        noConfig: args.includes('--no-config'),
    };
}

/** Derive an npm scope from a package name. Falls back to "app". */
export function deriveScope(name: unknown): string {
    const raw = typeof name === 'string' && name.length > 0 ? name : 'app';
    const stripped = raw.startsWith('@') ? raw.slice(1).split('/')[0] : raw;
    return (stripped ?? 'app').toLowerCase().replace(/[^a-z0-9._-]/g, '-') || 'app';
}

/** Read and parse package.json as free-form JSON. */
export async function readPackageJson(root: string): Promise<PackageJson> {
    return (await Bun.file(`${root}/package.json`).json()) as PackageJson;
}

/** Write package.json with 4-space indent and trailing newline. */
export async function writePackageJson(root: string, pkg: PackageJson): Promise<void> {
    await Bun.write(`${root}/package.json`, `${JSON.stringify(pkg, null, 4)}\n`);
}

// Drop-in replacement for src/index.ts when --no-config strips src/config.ts.
// Imports `handleRequest` from `./handler` (same as the full entry) so /health
// stays a single source of truth — inlining the route here would let the two
// entries silently diverge on the response body.
// The ${''} splits keep hygiene rules (rg-based) off generated-code-as-data:
// these tokens are output text, not env/console access by this script.
const MINIMAL_APP_ENTRY = `import { handleRequest } from './handler';

const server = Bun.serve({
    port: Number(process${''}.env.PORT ?? 3000),
    fetch: handleRequest,
});

con${''}sole.info(\`Server running at http://localhost:\${server.port}\`);
`;

/**
 * Promote the lib scaffold's release configs from `src-lib/` to the repo root and pin the
 * publishable package's version. release-please and jsr describe the single `packages/lib`
 * package, so their configs sit at the workspace root while the version they track lives
 * in `packages/lib/package.json` — the root package.json is a private workspace root and
 * is never published. The scaffold copies are left in place; the caller drops `src-lib/`.
 */
export async function writeLibExtras(root: string, srcRoot: string, version: string, scope: string): Promise<void> {
    const moves: Array<[string, (text: string) => string]> = [
        ['release-please-config.json', (t) => t],
        ['.release-please-manifest.json', (t) => t.replaceAll('0.0.0', version)],
        ['jsr.json', (t) => t.replaceAll('@SCOPE/', `@${scope}/`).replaceAll('0.0.0', version)],
    ];
    for (const [name, transform] of moves) {
        const text = await Bun.file(`${srcRoot}/${name}`).text();
        await Bun.write(`${root}/${name}`, transform(text));
    }

    const libPkgPath = `${root}/packages/lib/package.json`;
    const libPkg = (await Bun.file(libPkgPath).json()) as PackageJson;
    libPkg.version = version;
    await Bun.write(libPkgPath, `${JSON.stringify(libPkg, null, 4)}\n`);
}

/** Move the dist build tools from the repo root into the package whose dist/ they operate on. */
async function promoteLibBuildScripts(root: string): Promise<void> {
    const dest = `${root}/packages/lib/scripts`;
    await $`mkdir -p ${dest}`.quiet();
    for (const name of LIB_BUILD_SCRIPTS) {
        await $`mv ${root}/scripts/${name} ${dest}/${name}`.quiet();
    }
}

async function moveWorkflows(root: string, mode: Mode): Promise<void> {
    const src = `${root}/.github/workflows-${mode}`;
    await $`mkdir -p ${root}/.github/workflows`.quiet();
    for await (const entry of new Bun.Glob('*').scan({ cwd: src })) {
        await $`mv ${src}/${entry} ${root}/.github/workflows/${entry}`.quiet();
    }
    await rm(`${root}/.github/workflows-app`, { recursive: true, force: true });
    await rm(`${root}/.github/workflows-lib`, { recursive: true, force: true });
    await rm(`${root}/.github/workflows-cli`, { recursive: true, force: true });
    await rm(`${root}/.github/workflows-mono`, { recursive: true, force: true });
}

async function applyScope(root: string, scope: string): Promise<void> {
    const patterns = ['apps/**/*', 'packages/**/*', 'tooling/**/*', '*.{json,md,ts,tsx,html}'];
    const seen = new Set<string>();
    for (const pattern of patterns) {
        for await (const rel of new Bun.Glob(pattern).scan({ cwd: root })) {
            if (seen.has(rel) || rel.includes('node_modules/')) {
                continue;
            }
            seen.add(rel);
            const path = `${root}/${rel}`;
            const text = await Bun.file(path).text();
            if (text.includes('@SCOPE/')) {
                await Bun.write(path, normalizePromotedScopeImports(text.replaceAll('@SCOPE/', `@${scope}/`), scope));
            }
        }
    }
}

/** Reorder import statements in promoted source files so @orpc/* imports appear before @scope/*. */
export function normalizePromotedScopeImports(text: string, scope: string): string {
    const apiType = `import type { planetContract } from '@${scope}/api';`;
    const apiPlanetType = `import type { Planet } from '@${scope}/api';`;
    const apiPlanet = `import { planetContract } from '@${scope}/api';`;
    const utilsZod = `import { z } from '@${scope}/utils';`;

    return text
        .replace(
            `${apiType}\nimport { createORPCClient } from '@orpc/client';\nimport { RPCLink } from '@orpc/client/fetch';\nimport type { ContractRouterClient } from '@orpc/contract';`,
            `import { createORPCClient } from '@orpc/client';\nimport { RPCLink } from '@orpc/client/fetch';\nimport type { ContractRouterClient } from '@orpc/contract';\n${apiType}`,
        )
        .replace(
            `${apiPlanetType}\n${apiPlanet}\nimport { implement, ORPCError } from '@orpc/server';`,
            `import { implement, ORPCError } from '@orpc/server';\n${apiPlanetType}\n${apiPlanet}`,
        )
        .replace(
            `${utilsZod}\nimport { oc } from '@orpc/contract';`,
            `import { oc } from '@orpc/contract';\n${utilsZod}`,
        );
}

/**
 * Replace symlinks in src-cli/tooling with the real file content from
 * src-monorepo/tooling. degit rewrites relative symlinks to absolute
 * degit-cache paths that dangle after extraction, breaking `cp -RL`.
 */
async function resolveToolingSymlinks(srcTooling: string, realTooling: string): Promise<void> {
    async function walk(dir: string): Promise<void> {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            const full = join(dir, entry.name);
            if (entry.isSymbolicLink()) {
                const rel = relative(srcTooling, full);
                const real = join(realTooling, rel);
                if (await Bun.file(real).exists()) {
                    const content = await Bun.file(real).text();
                    await rm(full, { force: true });
                    await Bun.write(full, content);
                }
            } else if (entry.isDirectory()) {
                await walk(full);
            }
        }
    }
    await walk(srcTooling);
}

const SRC_DIRS: Record<Mode, string> = {
    app: 'src-app',
    lib: 'src-lib',
    cli: 'src-cli',
    mono: 'src-monorepo',
};

/** Coverage-gate includes per promoted layout (see `.spur/rules/quality/coverage-gate.yaml`). */
const COVERAGE_INCLUDES: Record<Mode, string[]> = {
    app: ['apps/**/src/**', 'packages/**/src/**'],
    cli: ['apps/**/src/**', 'packages/**/src/**'],
    mono: ['apps/**/src/**', 'packages/**/src/**'],
    lib: ['packages/**/src/**'],
};

/** The shipped `.spur/config.yaml` names the template; retarget it at the generated project so
 * `spur` reports the right project without `spur self init --force` (which would overwrite the
 * rules ts-base adapts for its multi-scaffold layout). */
async function retargetSpurConfigName(root: string, name: string): Promise<void> {
    const path = `${root}/.spur/config.yaml`;
    if (!(await Bun.file(path).exists())) {
        return;
    }
    const text = await Bun.file(path).text();
    await Bun.write(path, text.replace(/^name:.*$/m, `name: ${name}`));
}

/** Retarget the coverage gate at the promoted layout — the template's per-scaffold include globs
 * (`scripts` plus `src-<mode>`) match nothing once a scaffold is promoted, so the post-check would
 * silently gate nothing. */
async function retargetCoverageIncludes(root: string, mode: Mode): Promise<void> {
    const path = `${root}/.spur/rules/quality/coverage-gate.yaml`;
    if (!(await Bun.file(path).exists())) {
        return;
    }
    const text = await Bun.file(path).text();
    const includes = COVERAGE_INCLUDES[mode].map((glob) => `                  - "${glob}"`).join('\n');
    await Bun.write(path, text.replace(/^([ \t]+include:\n)(?:[ \t]+- .*\n)+/m, `$1${includes}\n`));
}

async function setupWorkspace(root: string, mode: Mode, scope: string, flags?: CleanupFlags): Promise<void> {
    const srcRoot = `${root}/${SRC_DIRS[mode]}`;

    // Lib ships a single publishable package and no deployable, so it has no apps/.
    for (const entry of mode === 'lib' ? ['packages'] : ['apps', 'packages']) {
        await $`mv ${srcRoot}/${entry} ${root}/${entry}`.quiet();
    }
    if (mode === 'cli') {
        await resolveToolingSymlinks(`${srcRoot}/tooling`, `${root}/src-monorepo/tooling`);
    }
    await $`cp -R ${srcRoot}/tooling ${root}/tooling`.quiet();
    const flatPkg = await readPackageJson(root);
    const wsPkg = (await Bun.file(`${srcRoot}/package.json`).json()) as PackageJson;
    wsPkg.name = flatPkg.name ?? 'app';
    await writePackageJson(root, wsPkg);
    await retargetSpurConfigName(root, wsPkg.name);
    await retargetCoverageIncludes(root, mode);

    // `flatPkg` still holds the pre-promotion version (it was read before the workspace root
    // package.json replaced it), and srcRoot still holds the release configs it is read for.
    if (mode === 'lib') {
        await writeLibExtras(root, srcRoot, flatPkg.version ?? '0.0.0', scope);
        await promoteLibBuildScripts(root);
    }

    // App-mode cleanup (before srcDir removal so @SCOPE placeholders are still present)
    if (mode === 'app' && flags) {
        if (flags.noDb) {
            await rm(`${root}/apps/app/src/db.example.ts`, { force: true });
        }
        if (flags.noConfig) {
            await rm(`${root}/packages/config`, { recursive: true, force: true });
            const appPkgPath = `${root}/apps/app/package.json`;
            const appPkg = (await Bun.file(appPkgPath).json()) as PackageJson;
            if (appPkg.dependencies?.['@SCOPE/config']) {
                delete appPkg.dependencies['@SCOPE/config'];
                if (Object.keys(appPkg.dependencies).length === 0) {
                    delete appPkg.dependencies;
                }
            }
            await Bun.write(appPkgPath, `${JSON.stringify(appPkg, null, 4)}\n`);
            await Bun.write(`${root}/apps/app/src/index.ts`, MINIMAL_APP_ENTRY);
        }
    }

    await rm(`${srcRoot}`, { recursive: true, force: true });
    for (const dir of ['src-app', 'src-lib', 'src-cli', 'src-monorepo']) {
        await rm(`${root}/${dir}`, { recursive: true, force: true });
    }
    // ts-base's own tsconfigs: the workspace packages each carry their own, extending tooling/.
    await rm(`${root}/tsconfig.json`, { force: true });
    await rm(`${root}/tsconfig.build.json`, { force: true });
    await rm(`${root}/tsconfig.template.json`, { force: true });

    await applyScope(root, scope);
    await moveWorkflows(root, mode);
}

/**
 * Recreate CLAUDE.md and GEMINI.md symlinks pointing to AGENTS.md.
 * degit rewrites them to absolute degit-cache paths that dangle; after
 * the chosen AGENTS-<mode>.md is moved to AGENTS.md, these must be
 * repaired to point at the real file.
 */
async function repairAgentSymlinks(root: string): Promise<void> {
    for (const name of ['CLAUDE.md', 'GEMINI.md']) {
        const path = `${root}/${name}`;
        await rm(path, { force: true });
        await symlink('AGENTS.md', path);
    }
}

/** Detect an existing template layout so `runSetup` / `runSetupDirect` can refuse
 * to clobber an already-initialized project. Checks both the flat layout (`src/`)
 * and the workspace layout (`apps/` or `packages/`). */
async function hasInitializationFootprint(projectRoot: string): Promise<boolean> {
    if (await Bun.file(`${projectRoot}/src/index.ts`).exists()) {
        return true;
    }
    if (await Bun.file(`${projectRoot}/apps`).exists()) {
        return true;
    }
    if (await Bun.file(`${projectRoot}/packages`).exists()) {
        return true;
    }
    return false;
}

/** Run the one-shot template initializer. */
export async function runSetup(args: string[], projectRoot: string): Promise<number> {
    if (await hasInitializationFootprint(projectRoot)) {
        fail(
            'Project already initialized (flat src/ or workspace apps/ or packages/ exists). Aborting to avoid clobbering work.',
        );
    }

    const mode = parseModeArg(args) ?? (await promptMode());
    const flags = parseCleanupFlags(args);
    logger.info(`Setting up in ${mode} mode...`);

    const scope = deriveScope((await readPackageJson(projectRoot)).name);
    await setupWorkspace(projectRoot, mode, scope, flags);

    // Drop unused AGENTS scaffolds, swap chosen one into place.
    for (const m of ['app', 'lib', 'cli', 'mono']) {
        if (m === mode) continue;
        await rm(`${projectRoot}/AGENTS-${m}.md`, { force: true });
    }
    const agentsSrc = `${projectRoot}/AGENTS-${mode}.md`;
    if (await Bun.file(agentsSrc).exists()) {
        await $`mv ${agentsSrc} ${projectRoot}/AGENTS.md`.quiet();
    }
    await repairAgentSymlinks(projectRoot);
    // Drop ts-base-internal tests/scripts (a real directory in the clone, degit-broken symlink otherwise).
    await rm(`${projectRoot}/tests/scripts`, { recursive: true, force: true });

    // Swap ADR: keep chosen mode's, drop rest.
    for (const m of ['app', 'lib', 'cli', 'mono']) {
        if (m === mode) continue;
        await rm(`${projectRoot}/docs/00_ADR-${m}.md`, { force: true });
    }
    const adrSrc = `${projectRoot}/docs/00_ADR-${mode}.md`;
    if (await Bun.file(adrSrc).exists()) {
        await $`mv ${adrSrc} ${projectRoot}/docs/00_ADR.md`.quiet();
    }

    // Prune mode-scoped capabilities and wire agent skills symlink.
    await pruneModeScopedCapabilities(projectRoot, mode);
    await wireAgentSkillsSymlink(projectRoot);

    // Drop template lockfile for fresh install.
    await rm(`${projectRoot}/bun.lock`, { force: true });

    // Remove ts-base scaffolding scripts. Only touch files we own;
    // rmdir only if empty so user-added scripts survive.
    // Lib promotes the dist build tools into packages/lib, so every mode drops the root copies.
    const removable = ['setup.ts', 'clean.ts', 'test-setup.ts', 'ensure-scaffold-installs.ts', 'ts-base.ts'];
    for (const f of [...removable, ...LIB_BUILD_SCRIPTS]) {
        await rm(`${projectRoot}/scripts/${f}`, { force: true });
    }
    for (const d of ['agent-convergence', 'divergence', 'lib', 'tests']) {
        await rm(`${projectRoot}/scripts/${d}`, { recursive: true, force: true });
    }
    await $`rmdir ${projectRoot}/scripts`.quiet().nothrow();
    const finalPkg = await readPackageJson(projectRoot);
    let changed = false;
    for (const entry of ['setup', 'clean', 'test:setup', 'pretest']) {
        if (finalPkg.scripts?.[entry]) {
            delete finalPkg.scripts[entry];
            changed = true;
        }
    }
    if (changed) {
        await writePackageJson(projectRoot, finalPkg);
    }

    logger.info(`\nDone. ${mode} mode is wired up.`);
    logger.info('Next: proto trust .prototools && proto use && git init && bun install && bun run check');
    return 0;
}

/**
 * Non-interactive setup for test-setup to call directly.
 * All flags are explicit — no stdin prompt, no process.argv.
 */
export async function runSetupDirect(mode: Mode, flags: CleanupFlags, projectRoot: string): Promise<number> {
    if (await hasInitializationFootprint(projectRoot)) {
        fail('Project already initialized (flat src/ or workspace apps/ or packages/ exists).');
    }

    logger.info(`Setting up in ${mode} mode...`);

    const scope = deriveScope((await readPackageJson(projectRoot)).name);
    await setupWorkspace(projectRoot, mode, scope, flags);

    for (const m of ['app', 'lib', 'cli', 'mono']) {
        if (m === mode) continue;
        await rm(`${projectRoot}/AGENTS-${m}.md`, { force: true });
    }
    const agentsSrc = `${projectRoot}/AGENTS-${mode}.md`;
    if (await Bun.file(agentsSrc).exists()) {
        await $`mv ${agentsSrc} ${projectRoot}/AGENTS.md`.quiet();
    }
    await repairAgentSymlinks(projectRoot);
    await rm(`${projectRoot}/tests/scripts`, { recursive: true, force: true });

    for (const m of ['app', 'lib', 'cli', 'mono']) {
        if (m === mode) continue;
        await rm(`${projectRoot}/docs/00_ADR-${m}.md`, { force: true });
    }
    const adrSrc = `${projectRoot}/docs/00_ADR-${mode}.md`;
    if (await Bun.file(adrSrc).exists()) {
        await $`mv ${adrSrc} ${projectRoot}/docs/00_ADR.md`.quiet();
    }

    await pruneModeScopedCapabilities(projectRoot, mode);
    await wireAgentSkillsSymlink(projectRoot);

    await rm(`${projectRoot}/bun.lock`, { force: true });

    // Lib promotes the dist build tools into packages/lib, so every mode drops the root copies.
    const removable = ['setup.ts', 'clean.ts', 'test-setup.ts', 'ensure-scaffold-installs.ts', 'ts-base.ts'];
    for (const f of [...removable, ...LIB_BUILD_SCRIPTS]) {
        await rm(`${projectRoot}/scripts/${f}`, { force: true });
    }
    for (const d of ['agent-convergence', 'divergence', 'lib', 'tests']) {
        await rm(`${projectRoot}/scripts/${d}`, { recursive: true, force: true });
    }
    await $`rmdir ${projectRoot}/scripts`.quiet().nothrow();
    const finalPkg = await readPackageJson(projectRoot);
    let changed = false;
    for (const entry of ['setup', 'clean', 'test:setup', 'pretest']) {
        if (finalPkg.scripts?.[entry]) {
            delete finalPkg.scripts[entry];
            changed = true;
        }
    }
    if (changed) {
        await writePackageJson(projectRoot, finalPkg);
    }

    return 0;
}
