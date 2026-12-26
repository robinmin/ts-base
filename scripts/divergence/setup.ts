import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
    copyFile,
    lstat,
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    readlink,
    rename,
    rm,
    rmdir,
    symlink,
} from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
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

/** Injected hooks for deterministic promotion tests. */
export interface PromotionHooks {
    /** Runs after staging and before the live tree is checked for edits. */
    beforeCommit?: () => void | Promise<void>;
    /** Runs before publishing a path, after backing up the original for writes. */
    beforePublish?: (path: string, kind: PublishKind) => void | Promise<void>;
}

type PublishKind = 'delete-dir' | 'delete-file' | 'write';

class SetupError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SetupError';
    }
}

class SetupRecoveryError extends Error {}

// Native directories never participate in promotion; keep them out of the staging copy
// and the publish diff so build output and VCS state stay untouched.
const EXCLUDED_STAGE_DIRS = new Set(['node_modules', '.git', 'dist', '.coverage']);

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

/** Options for transforming the selected scaffold's Bun text lockfile into the promoted root lock. */
export interface PromoteLockOptions {
    /** Promoted root package name written to the root workspace entry. */
    name: string;
    /** npm scope replacing `@SCOPE/` in workspace names, dependency keys and workspace locators. */
    scope: string;
    /** Workspace keys removed from the graph (e.g. `packages/config` under app `--no-config`). */
    removeWorkspaces?: string[];
}

/**
 * Rewrite workspace identity inside a Bun text lockfile for the promoted project.
 * Lockfile version, external package tuples and integrity metadata are preserved; only
 * workspace names/dependency keys/workspace locators change.
 */
export function promoteLockfile(text: string, options: PromoteLockOptions): string {
    const lock = Bun.JSONC.parse(text) as Record<string, unknown>;
    const rename = (value: string): string =>
        value.startsWith('@SCOPE/') ? `@${options.scope}/${value.slice('@SCOPE/'.length)}` : value;
    const workspaces = lock.workspaces as Record<string, Record<string, unknown>>;
    if (!workspaces || typeof workspaces !== 'object') {
        throw new Error('Scaffold lockfile has no workspaces map');
    }

    const removedNames = new Set<string>();
    for (const workspaceKey of options.removeWorkspaces ?? []) {
        const entry = workspaces[workspaceKey];
        if (entry && typeof entry.name === 'string') {
            removedNames.add(rename(entry.name));
        }
        delete workspaces[workspaceKey];
    }

    for (const [workspaceKey, entry] of Object.entries(workspaces)) {
        if (typeof entry.name === 'string') {
            entry.name = workspaceKey === '' ? options.name : rename(entry.name);
        }
        for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
            const map = entry[field] as Record<string, string> | undefined;
            if (!map || typeof map !== 'object') {
                continue;
            }
            const next: Record<string, string> = {};
            for (const [dependency, spec] of Object.entries(map)) {
                const renamed = rename(dependency);
                if (removedNames.has(renamed)) {
                    continue;
                }
                next[renamed] = spec;
            }
            if (Object.keys(next).length === 0) {
                delete entry[field];
            } else {
                entry[field] = next;
            }
        }
    }

    const packages = lock.packages;
    if (packages && typeof packages === 'object') {
        const graph = packages as Record<string, unknown>;
        for (const key of Object.keys(graph)) {
            const renamedKey = rename(key);
            const value = graph[key];
            if (Array.isArray(value)) {
                for (let index = 0; index < value.length; index += 1) {
                    const element = value[index];
                    if (typeof element === 'string' && element.startsWith('@SCOPE/')) {
                        value[index] = rename(element);
                    }
                }
            }
            if (removedNames.has(renamedKey)) {
                delete graph[key];
                continue;
            }
            if (renamedKey !== key) {
                graph[renamedKey] = value;
                delete graph[key];
            }
        }
    }

    return `${JSON.stringify(lock, null, 2)}\n`;
}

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
    await rm(join(root, '.github/workflows/template-ci.yml'), { force: true });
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
                await Bun.write(path, text.replaceAll('@SCOPE/', `@${scope}/`));
            }
        }
    }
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
    await Bun.write(
        path,
        text.replace(/^name:.*$/m, () => `name: ${JSON.stringify(name)}`),
    );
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

/** Detect an existing template layout so setup can refuse to clobber an initialized project. */
function hasInitializationFootprint(projectRoot: string): boolean {
    return ['src/index.ts', 'apps', 'packages'].some((path) => existsSync(join(projectRoot, path)));
}

function workflowCollisions(projectRoot: string): string[] {
    const dir = '.github/workflows';
    const path = join(projectRoot, dir);
    if (!existsSync(path)) {
        return [];
    }
    const files = readdirSync(path, { withFileTypes: true });
    const [file] = files;
    if (
        files.length === 1 &&
        file?.isFile() &&
        file.name === 'template-ci.yml' &&
        readFileSync(join(path, file.name), 'utf8').startsWith('# Template-only workflow. Removed by bun run setup.')
    ) {
        return [];
    }
    return [dir];
}

/**
 * Validate every setup-owned source input and destination before any live path is touched.
 * A missing scaffold input or an existing destination fails closed with no mutation.
 */
export function preflightPromotion(projectRoot: string, mode: Mode): void {
    if (hasInitializationFootprint(projectRoot)) {
        throw new SetupError(
            'Project already initialized (flat src/ or workspace apps/ or packages/ exists). Aborting to avoid clobbering work.',
        );
    }
    const srcDir = SRC_DIRS[mode];
    const requiredInputs = [
        'package.json',
        `${srcDir}/package.json`,
        `${srcDir}/bun.lock`,
        `${srcDir}/tooling`,
        `.github/workflows-${mode}`,
        ...(mode === 'lib' ? [`${srcDir}/packages`] : [`${srcDir}/apps`, `${srcDir}/packages`]),
        ...(mode === 'lib'
            ? [`${srcDir}/release-please-config.json`, `${srcDir}/.release-please-manifest.json`, `${srcDir}/jsr.json`]
            : []),
    ];
    for (const path of requiredInputs) {
        if (!existsSync(join(projectRoot, path))) {
            throw new SetupError(`Missing setup input: ${path}`);
        }
    }
    const collisions = [
        'apps',
        'packages',
        'tooling',
        ...workflowCollisions(projectRoot),
        ...(mode === 'lib' ? ['release-please-config.json', '.release-please-manifest.json', 'jsr.json'] : []),
    ];
    for (const path of collisions) {
        if (existsSync(join(projectRoot, path))) {
            throw new SetupError(`Setup destination already exists: ${path}`);
        }
    }
}

async function copyStagedTree(srcRoot: string, destRoot: string): Promise<void> {
    await mkdir(destRoot, { recursive: true });
    for (const entry of await readdir(srcRoot, { withFileTypes: true })) {
        if (EXCLUDED_STAGE_DIRS.has(entry.name)) {
            continue;
        }
        const from = join(srcRoot, entry.name);
        const to = join(destRoot, entry.name);
        if (entry.isSymbolicLink()) {
            await symlink(await readlink(from), to);
        } else if (entry.isDirectory()) {
            await copyStagedTree(from, to);
        } else if (entry.isFile()) {
            await copyFile(from, to);
        }
    }
}

interface TreeEntry {
    kind: 'file' | 'symlink';
    data?: Buffer;
    target?: string;
}

interface TreeSnapshot {
    dirs: Set<string>;
    entries: Map<string, TreeEntry>;
}

async function snapshotTree(root: string): Promise<TreeSnapshot> {
    const dirs = new Set<string>();
    const entries = new Map<string, TreeEntry>();
    async function walk(abs: string, rel: string): Promise<void> {
        for (const entry of await readdir(abs, { withFileTypes: true })) {
            if (EXCLUDED_STAGE_DIRS.has(entry.name)) {
                continue;
            }
            const childRel = rel ? `${rel}/${entry.name}` : entry.name;
            const childAbs = join(abs, entry.name);
            if (entry.isSymbolicLink()) {
                entries.set(childRel, { kind: 'symlink', target: await readlink(childAbs) });
            } else if (entry.isDirectory()) {
                dirs.add(childRel);
                await walk(childAbs, childRel);
            } else if (entry.isFile()) {
                entries.set(childRel, { kind: 'file', data: await readFile(childAbs) });
            }
        }
    }
    await walk(root, '');
    return { dirs, entries };
}

interface PublishOp {
    kind: PublishKind;
    rel: string;
}

function planPublish(current: TreeSnapshot, staged: TreeSnapshot): PublishOp[] {
    const ops: PublishOp[] = [];
    const deletedDirs: string[] = [];
    for (const dir of [...current.dirs].sort()) {
        if (staged.dirs.has(dir)) {
            continue;
        }
        if (deletedDirs.some((parent) => dir === parent || dir.startsWith(`${parent}/`))) {
            continue;
        }
        ops.push({ kind: 'delete-dir', rel: dir });
        deletedDirs.push(dir);
    }
    const insideDeleted = (rel: string): boolean => deletedDirs.some((dir) => rel.startsWith(`${dir}/`));
    for (const rel of [...current.entries.keys()].sort()) {
        if (staged.entries.has(rel) || insideDeleted(rel)) {
            continue;
        }
        ops.push({ kind: 'delete-file', rel });
    }
    for (const rel of [...staged.entries.keys()].sort()) {
        const next = staged.entries.get(rel);
        const prev = current.entries.get(rel);
        if (!next) {
            continue;
        }
        const differs =
            !prev ||
            prev.kind !== next.kind ||
            (next.kind === 'symlink'
                ? prev.target !== next.target
                : !(prev.data as Buffer).equals(next.data as Buffer));
        if (differs) {
            ops.push({ kind: 'write', rel });
        }
    }
    return ops;
}

async function copyEntry(from: string, to: string): Promise<void> {
    const stat = await lstat(from);
    if (stat.isSymbolicLink()) {
        await symlink(await readlink(from), to);
    } else {
        await copyFile(from, to);
    }
}

/**
 * Publish a staged promoted tree onto the live project root. Every mutation is recorded and
 * originals are retained in the sibling staging directory until success; any failure restores
 * completed operations in reverse order and re-throws.
 */
async function publishStagedTree(
    workRoot: string,
    targetRoot: string,
    backupRoot: string,
    original: TreeSnapshot,
    hooks?: PromotionHooks,
): Promise<void> {
    const current = await snapshotTree(targetRoot);
    if (current.dirs.size !== original.dirs.size || planPublish(original, current).length > 0) {
        throw new SetupError('Project changed during setup. Review the changes and run setup again.');
    }
    const staged = await snapshotTree(workRoot);
    const ops = planPublish(current, staged);
    const applied: Array<{ op: PublishOp; backupPath?: string }> = [];
    const createdDirs: string[] = [];

    async function ensureParents(rel: string): Promise<void> {
        const parts = rel.split('/').slice(0, -1);
        let cur = targetRoot;
        for (const part of parts) {
            cur = join(cur, part);
            if (!existsSync(cur)) {
                await mkdir(cur);
                createdDirs.push(relative(targetRoot, cur));
            }
        }
    }

    try {
        for (const op of ops) {
            const dest = join(targetRoot, op.rel);
            if (op.kind !== 'write') {
                await hooks?.beforePublish?.(op.rel, op.kind);
                const backup = join(backupRoot, op.rel);
                await mkdir(dirname(backup), { recursive: true });
                await rename(dest, backup);
                applied.push({ op, backupPath: backup });
                continue;
            }
            const existed = await lstat(dest).then(
                () => true,
                () => false,
            );
            let backupPath: string | undefined;
            if (existed) {
                backupPath = join(backupRoot, op.rel);
                await mkdir(dirname(backupPath), { recursive: true });
                await rename(dest, backupPath);
            }
            applied.push({ op, backupPath });
            await hooks?.beforePublish?.(op.rel, op.kind);
            await ensureParents(op.rel);
            await copyEntry(join(workRoot, op.rel), dest);
        }
    } catch (error) {
        const recoveryErrors = [];
        for (const item of applied.reverse()) {
            try {
                const dest = join(targetRoot, item.op.rel);
                await rm(dest, { recursive: true, force: true });
                if (item.backupPath) {
                    await mkdir(dirname(dest), { recursive: true });
                    await rename(item.backupPath, dest);
                }
            } catch (recoveryError) {
                recoveryErrors.push(recoveryError);
            }
        }
        for (const dir of [...createdDirs].reverse()) {
            await rmdir(join(targetRoot, dir)).catch(() => {});
        }
        if (recoveryErrors.length > 0) {
            throw new SetupRecoveryError(`Setup recovery failed. Remaining backups are in ${backupRoot}`, {
                cause: new AggregateError([error, ...recoveryErrors]),
            });
        }
        throw error;
    }
}

async function promoteStagedProject(
    workRoot: string,
    mode: Mode,
    scope: string,
    flags: CleanupFlags,
    flatPkg: PackageJson,
): Promise<void> {
    const srcRoot = `${workRoot}/${SRC_DIRS[mode]}`;

    // Lib ships a single publishable package and no deployable, so it has no apps/.
    for (const entry of mode === 'lib' ? ['packages'] : ['apps', 'packages']) {
        await $`mv ${srcRoot}/${entry} ${workRoot}/${entry}`.quiet();
    }
    if (mode === 'cli') {
        await resolveToolingSymlinks(`${srcRoot}/tooling`, `${workRoot}/src-monorepo/tooling`);
    }
    await $`cp -R ${srcRoot}/tooling ${workRoot}/tooling`.quiet();

    const wsPkg = (await Bun.file(`${srcRoot}/package.json`).json()) as PackageJson;
    wsPkg.name = flatPkg.name ?? 'app';
    await writePackageJson(workRoot, wsPkg);

    // The selected scaffold's lockfile carries the real external resolutions and integrities;
    // rewrite only workspace identity so `bun install --frozen-lockfile` succeeds immediately.
    const lockText = await Bun.file(`${srcRoot}/bun.lock`).text();
    const promotedLock = promoteLockfile(lockText, {
        name: wsPkg.name,
        scope,
        removeWorkspaces: mode === 'app' && flags.noConfig ? ['packages/config'] : [],
    });
    await Bun.write(`${workRoot}/bun.lock`, promotedLock);

    await retargetSpurConfigName(workRoot, wsPkg.name);
    await retargetCoverageIncludes(workRoot, mode);

    if (mode === 'lib') {
        await writeLibExtras(workRoot, srcRoot, flatPkg.version ?? '0.0.0', scope);
        await promoteLibBuildScripts(workRoot);
    }

    // App-mode cleanup (before srcDir removal so @SCOPE placeholders are still present)
    if (mode === 'app' && flags) {
        if (flags.noDb) {
            await rm(`${workRoot}/apps/app/src/db.example.ts`, { force: true });
            await rm(`${workRoot}/apps/app/tests/db.example.test.ts`, { force: true });
        }
        if (flags.noConfig) {
            await rm(`${workRoot}/packages/config`, { recursive: true, force: true });
            const appPkgPath = `${workRoot}/apps/app/package.json`;
            const appPkg = (await Bun.file(appPkgPath).json()) as PackageJson;
            if (appPkg.dependencies?.['@SCOPE/config']) {
                delete appPkg.dependencies['@SCOPE/config'];
                if (Object.keys(appPkg.dependencies).length === 0) {
                    delete appPkg.dependencies;
                }
            }
            await Bun.write(appPkgPath, `${JSON.stringify(appPkg, null, 4)}\n`);
            await Bun.write(`${workRoot}/apps/app/src/index.ts`, MINIMAL_APP_ENTRY);
        }
    }

    await rm(`${srcRoot}`, { recursive: true, force: true });
    for (const dir of ['src-app', 'src-lib', 'src-cli', 'src-monorepo']) {
        await rm(`${workRoot}/${dir}`, { recursive: true, force: true });
    }
    // ts-base's own tsconfigs: the workspace packages each carry their own, extending tooling/.
    await rm(`${workRoot}/tsconfig.json`, { force: true });
    await rm(`${workRoot}/tsconfig.build.json`, { force: true });
    await rm(`${workRoot}/tsconfig.template.json`, { force: true });

    await applyScope(workRoot, scope);
    await moveWorkflows(workRoot, mode);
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

async function finalizePromotedProject(root: string, mode: Mode): Promise<void> {
    // Drop unused AGENTS scaffolds, swap chosen one into place.
    for (const m of ['app', 'lib', 'cli', 'mono']) {
        if (m === mode) continue;
        await rm(`${root}/AGENTS-${m}.md`, { force: true });
    }
    const agentsSrc = `${root}/AGENTS-${mode}.md`;
    if (await Bun.file(agentsSrc).exists()) {
        await $`mv ${agentsSrc} ${root}/AGENTS.md`.quiet();
    }
    await repairAgentSymlinks(root);
    // Drop ts-base-internal tests/scripts (a real directory in the clone, degit-broken symlink otherwise).
    await rm(`${root}/tests/scripts`, { recursive: true, force: true });

    // Swap ADR: keep chosen mode's, drop rest.
    for (const m of ['app', 'lib', 'cli', 'mono']) {
        if (m === mode) continue;
        await rm(`${root}/docs/00_ADR-${m}.md`, { force: true });
    }
    const adrSrc = `${root}/docs/00_ADR-${mode}.md`;
    if (await Bun.file(adrSrc).exists()) {
        await $`mv ${adrSrc} ${root}/docs/00_ADR.md`.quiet();
    }

    // Prune mode-scoped capabilities and wire agent skills symlink.
    await pruneModeScopedCapabilities(root, mode);
    await wireAgentSkillsSymlink(root);

    // Remove ts-base scaffolding scripts. Only touch files we own;
    // rmdir only if empty so user-added scripts survive.
    // Lib promotes the dist build tools into packages/lib, so every mode drops the root copies.
    const removable = ['setup.ts', 'clean.ts', 'test-setup.ts', 'ensure-scaffold-installs.ts', 'ts-base.ts'];
    for (const f of [...removable, ...LIB_BUILD_SCRIPTS]) {
        await rm(`${root}/scripts/${f}`, { force: true });
    }
    for (const d of ['agent-convergence', 'divergence', 'lib', 'tests']) {
        await rm(`${root}/scripts/${d}`, { recursive: true, force: true });
    }
    await $`rmdir ${root}/scripts`.quiet().nothrow();
    const finalPkg = await readPackageJson(root);
    let changed = false;
    for (const entry of ['setup', 'clean', 'test:setup', 'pretest']) {
        if (finalPkg.scripts?.[entry]) {
            delete finalPkg.scripts[entry];
            changed = true;
        }
    }
    if (changed) {
        await writePackageJson(root, finalPkg);
    }
}

/**
 * Promote a scaffold into the live project: preflight every input and destination, prepare the
 * complete promoted tree in a sibling staging directory on the same filesystem, then publish
 * path-level changes with reverse restoration on any apply failure.
 */
async function promoteProject(
    projectRoot: string,
    mode: Mode,
    scope: string,
    flags: CleanupFlags,
    hooks?: PromotionHooks,
): Promise<void> {
    preflightPromotion(projectRoot, mode);
    const flatPkg = await readPackageJson(projectRoot);
    const staging = await mkdtemp(join(dirname(projectRoot), `.${basename(projectRoot)}-setup-stage-`));
    const workRoot = join(staging, 'work');
    const backupRoot = join(staging, 'backup');
    let keepBackups = false;
    try {
        await copyStagedTree(projectRoot, workRoot);
        const original = await snapshotTree(workRoot);
        await promoteStagedProject(workRoot, mode, scope, flags, flatPkg);
        await finalizePromotedProject(workRoot, mode);
        await hooks?.beforeCommit?.();
        await publishStagedTree(workRoot, projectRoot, backupRoot, original, hooks);
    } catch (error) {
        keepBackups = error instanceof SetupRecoveryError;
        throw error;
    } finally {
        if (!keepBackups) await rm(staging, { recursive: true, force: true });
    }
}

/** Run the one-shot template initializer. */
export async function runSetup(args: string[], projectRoot: string): Promise<number> {
    if (hasInitializationFootprint(projectRoot)) {
        throw new SetupError(
            'Project already initialized (flat src/ or workspace apps/ or packages/ exists). Aborting to avoid clobbering work.',
        );
    }

    const mode = parseModeArg(args) ?? (await promptMode());
    const flags = parseCleanupFlags(args);
    logger.info(`Setting up in ${mode} mode...`);

    const scope = deriveScope((await readPackageJson(projectRoot)).name);
    await promoteProject(projectRoot, mode, scope, flags);

    logger.info(`\nDone. ${mode} mode is wired up.`);
    logger.info(
        'Next: proto trust .prototools && proto use && git init && bun install && bun run hooks:install && bun run check',
    );
    return 0;
}

/**
 * Non-interactive setup for test-setup to call directly.
 * All flags are explicit — no stdin prompt, no process.argv.
 */
export async function runSetupDirect(
    mode: Mode,
    flags: CleanupFlags,
    projectRoot: string,
    hooks?: PromotionHooks,
): Promise<number> {
    logger.info(`Setting up in ${mode} mode...`);
    try {
        const scope = deriveScope((await readPackageJson(projectRoot)).name);
        await promoteProject(projectRoot, mode, scope, flags, hooks);
    } catch (error) {
        if (error instanceof SetupError) {
            logger.error(error.message);
            return 1;
        }
        logger.error(error instanceof Error ? error.message : String(error));
        return 1;
    }
    return 0;
}
