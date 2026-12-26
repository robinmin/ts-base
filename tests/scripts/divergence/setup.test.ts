import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { logger } from '../../../scripts/lib/logger';

const _silentWas = logger.silent;
beforeAll(() => {
    logger.silent = true;
});
afterAll(() => {
    logger.silent = _silentWas;
});

import { mkdir, mkdtemp, readdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';

/** Read + JSON.parse a file with the file path attached to any parse error,
 * so a fixture regression points at the file rather than at a bare SyntaxError. */
async function parseJsonFile(path: string): Promise<unknown> {
    const raw = await readFile(path, 'utf-8');
    try {
        return JSON.parse(raw);
    } catch (err) {
        throw new Error(`Failed to parse JSON at ${path}: ${(err as Error).message}`);
    }
}

import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
    deriveScope,
    parseCleanupFlags,
    parseModeArg,
    promoteLockfile,
    readPackageJson,
    writeLibExtras,
    writePackageJson,
} from '../../../scripts/divergence/setup';

// ============================================================================
// parseModeArg
// ============================================================================

describe('parseModeArg', () => {
    it('returns "app" for --mode=app', () => {
        expect(parseModeArg(['--mode=app'])).toBe('app');
    });

    it('returns "lib" for --mode=lib', () => {
        expect(parseModeArg(['--mode=lib'])).toBe('lib');
    });

    it('returns "cli" for --mode=cli', () => {
        expect(parseModeArg(['--mode=cli'])).toBe('cli');
    });

    it('returns "mono" for --mode=mono', () => {
        expect(parseModeArg(['--mode=mono'])).toBe('mono');
    });

    it('returns undefined when no --mode flag', () => {
        expect(parseModeArg([])).toBeUndefined();
        expect(parseModeArg(['--other', 'value'])).toBeUndefined();
    });

    it('returns undefined when --mode is missing value', () => {
        expect(parseModeArg(['--mode='])).toBeUndefined();
    });

    it('finds --mode= among other flags', () => {
        expect(parseModeArg(['--no-db', '--mode=lib', '--no-config'])).toBe('lib');
    });
});

// ============================================================================
// parseCleanupFlags
// ============================================================================

describe('parseCleanupFlags', () => {
    it('returns both false by default', () => {
        const flags = parseCleanupFlags([]);
        expect(flags.noDb).toBe(false);
        expect(flags.noConfig).toBe(false);
    });

    it('returns noDb=true when --no-db present', () => {
        const flags = parseCleanupFlags(['--no-db']);
        expect(flags.noDb).toBe(true);
        expect(flags.noConfig).toBe(false);
    });

    it('returns noConfig=true when --no-config present', () => {
        const flags = parseCleanupFlags(['--no-config']);
        expect(flags.noDb).toBe(false);
        expect(flags.noConfig).toBe(true);
    });

    it('returns both when both flags present', () => {
        const flags = parseCleanupFlags(['--no-db', '--no-config']);
        expect(flags.noDb).toBe(true);
        expect(flags.noConfig).toBe(true);
    });
});

// ============================================================================
// deriveScope
// ============================================================================

describe('deriveScope', () => {
    it('returns "app" for undefined', () => {
        expect(deriveScope(undefined)).toBe('app');
    });

    it('returns "app" for null', () => {
        expect(deriveScope(null)).toBe('app');
    });

    it('returns "app" for empty string', () => {
        expect(deriveScope('')).toBe('app');
    });

    it('returns "app" for a number', () => {
        expect(deriveScope(42)).toBe('app');
    });

    it('strips @scope prefix', () => {
        expect(deriveScope('@myorg/my-app')).toBe('myorg');
    });

    it('strips @scope and takes only first part', () => {
        expect(deriveScope('@scope/pkg')).toBe('scope');
    });

    it('keeps bare name', () => {
        expect(deriveScope('my-project')).toBe('my-project');
    });

    it('lowercases', () => {
        expect(deriveScope('MyProject')).toBe('myproject');
    });

    it('replaces invalid chars with hyphens', () => {
        expect(deriveScope('hello world!')).toBe('hello-world-');
    });

    it('replaces all invalid chars — non-empty result kept', () => {
        expect(deriveScope('!!!')).toBe('---');
    });
});

// ============================================================================
// promoteLockfile
// ============================================================================

/** Minimal scaffold lockfile text shared by the promotion fixtures. */
function scaffoldLockText(version: 1 | 2 = 1, extra = ''): string {
    return `{\n  "lockfileVersion": ${version},\n  "configVersion": 1,\n  "workspaces": {\n    "": { "name": "@SCOPE/root" },\n    "apps/app": { "name": "@SCOPE/app", "dependencies": { "@SCOPE/config": "workspace:*" } },\n    "packages/config": { "name": "@SCOPE/config" }\n${extra}  },\n  "packages": {\n    "@SCOPE/app": ["@SCOPE/app@workspace:apps/app"],\n    "@SCOPE/config": ["@SCOPE/config@workspace:packages/config"],\n    "zod": ["zod@4.6.7", "", {}, "sha512-abc"]\n  }\n}\n`;
}

describe('promoteLockfile', () => {
    it('preserves lockfile version and external package tuples while rewriting workspace identity', () => {
        const text = `{\n  "lockfileVersion": 2,\n  "workspaces": {\n    "": { "name": "@SCOPE/root" },\n    "packages/lib": { "name": "@SCOPE/lib", "dependencies": { "@SCOPE/utils": "workspace:*" } }\n  },\n  "packages": {\n    "@SCOPE/lib": ["@SCOPE/lib@workspace:packages/lib"],\n    "@SCOPE/utils": ["@SCOPE/utils@workspace:packages/utils"],\n    "external": ["external@1.0.0", "https://registry", {}, "sha512-external"]\n  }\n}\n`;

        const lock = JSON.parse(promoteLockfile(text, { name: '@aaa/starter', scope: 'aaa' })) as {
            lockfileVersion: number;
            workspaces: Record<string, { name: string; dependencies?: Record<string, string> }>;
            packages: Record<string, unknown>;
        };

        expect(lock.lockfileVersion).toBe(2);
        expect(lock.workspaces['']?.name).toBe('@aaa/starter');
        expect(lock.workspaces['packages/lib']?.name).toBe('@aaa/lib');
        expect(lock.workspaces['packages/lib']?.dependencies).toEqual({ '@aaa/utils': 'workspace:*' });
        expect(lock.packages['@aaa/lib']).toEqual(['@aaa/lib@workspace:packages/lib']);
        expect(Object.keys(lock.packages)).toContain('@aaa/utils');
        // External tuple bytes (resolution + integrity) are untouched.
        expect(lock.packages.external).toEqual(['external@1.0.0', 'https://registry', {}, 'sha512-external']);
        expect(JSON.stringify(lock)).not.toContain('@SCOPE/');
    });

    it('removes a dropped workspace entry, its dependency edge and its locator', () => {
        const lock = JSON.parse(
            promoteLockfile(scaffoldLockText(1), {
                name: 'demo',
                scope: 'demo',
                removeWorkspaces: ['packages/config'],
            }),
        ) as {
            workspaces: Record<string, { dependencies?: Record<string, string> }>;
            packages: Record<string, unknown>;
        };

        expect(Object.keys(lock.workspaces)).toEqual(['', 'apps/app']);
        expect(lock.workspaces['apps/app']?.dependencies).toBeUndefined();
        expect(lock.packages['@demo/config']).toBeUndefined();
        expect(lock.packages['@demo/app']).toEqual(['@demo/app@workspace:apps/app']);
        expect(lock.packages.zod).toEqual(['zod@4.6.7', '', {}, 'sha512-abc']);
    });

    it('keeps workspace dependency edges for retained workspaces', () => {
        const text = scaffoldLockText(1);
        const lock = JSON.parse(promoteLockfile(text, { name: 'demo', scope: 'demo' })) as {
            workspaces: Record<string, { dependencies?: Record<string, string> }>;
        };
        expect(lock.workspaces['apps/app']?.dependencies).toEqual({ '@demo/config': 'workspace:*' });
    });
});

// ============================================================================
// readPackageJson / writePackageJson (integration — temp dir)
// ============================================================================

describe('readPackageJson / writePackageJson', () => {
    const tmpRoots: string[] = [];

    async function tempDir(): Promise<string> {
        const t = await mkdtemp(join(tmpdir(), 'setup-test-'));
        tmpRoots.push(t);
        return t;
    }

    afterAll(async () => {
        await Promise.all(tmpRoots.map((t) => rm(t, { recursive: true, force: true })));
    });

    it('reads and writes package.json round-trip', async () => {
        const root = await tempDir();
        const original = { name: 'test-pkg', version: '1.0.0', private: true };
        await writeFile(join(root, 'package.json'), JSON.stringify(original));

        const pkg = await readPackageJson(root);
        expect(pkg.name).toBe('test-pkg');
        expect(pkg.version).toBe('1.0.0');
        expect(pkg.private).toBe(true);

        pkg.version = '2.0.0';
        await writePackageJson(root, pkg);

        const roundTripped = await readPackageJson(root);
        expect(roundTripped.version).toBe('2.0.0');
        expect(roundTripped.name).toBe('test-pkg');
    });

    it('writePackageJson formats with 4-space indent and trailing newline', async () => {
        const root = await tempDir();
        await writePackageJson(root, { name: 'fmt-test' });
        const raw = await readFile(join(root, 'package.json'), 'utf-8');
        expect(raw).toBe('{\n    "name": "fmt-test"\n}\n');
    });
});

// ============================================================================
// writeLibExtras (integration — temp dir)
// ============================================================================

describe('writeLibExtras', () => {
    const tmpRoots: string[] = [];

    async function tempDir(): Promise<string> {
        const t = await mkdtemp(join(tmpdir(), 'setup-test-libextras-'));
        tmpRoots.push(t);
        return t;
    }

    afterAll(async () => {
        await Promise.all(tmpRoots.map((t) => rm(t, { recursive: true, force: true })));
    });

    /** Mirror the shape setupWorkspace hands writeLibExtras: scaffold configs still in
     * src-lib/, packages/ already promoted to the root. Returns the srcRoot path. */
    async function scaffold(root: string): Promise<string> {
        const srcRoot = join(root, 'src-lib');
        await mkdir(srcRoot, { recursive: true });
        await mkdir(join(root, 'packages', 'lib'), { recursive: true });
        await writeFile(join(srcRoot, 'release-please-config.json'), '{"packages":{"packages/lib":{}}}');
        await writeFile(join(srcRoot, '.release-please-manifest.json'), '{"packages/lib":"0.0.0"}');
        await writeFile(join(srcRoot, 'jsr.json'), '{"name":"@SCOPE/mylib","version":"0.0.0"}');
        await writeFile(
            join(root, 'packages', 'lib', 'package.json'),
            JSON.stringify({ name: '@SCOPE/lib', version: '0.0.0' }),
        );
        return srcRoot;
    }

    it('promotes release configs to the workspace root with scope + version substitution', async () => {
        const root = await tempDir();
        const srcRoot = await scaffold(root);

        await writeLibExtras(root, srcRoot, '2.5.1', 'myorg');

        // release-please-config.json promoted unchanged — it already targets packages/lib
        expect(await parseJsonFile(join(root, 'release-please-config.json'))).toEqual({
            packages: { 'packages/lib': {} },
        });
        expect(await parseJsonFile(join(root, '.release-please-manifest.json'))).toEqual({ 'packages/lib': '2.5.1' });
        expect(await parseJsonFile(join(root, 'jsr.json'))).toEqual({ name: '@myorg/mylib', version: '2.5.1' });
    });

    it('pins packages/lib to the promoted version so release-please tracks the published package', async () => {
        const root = await tempDir();
        const srcRoot = await scaffold(root);

        await writeLibExtras(root, srcRoot, '2.5.1', 'myorg');

        // The manifest is release-please's record of what packages/lib is currently at; if the
        // two disagree the first release computes its bump from the wrong base version.
        const manifest = (await parseJsonFile(join(root, '.release-please-manifest.json'))) as Record<string, string>;
        const libPkg = (await parseJsonFile(join(root, 'packages', 'lib', 'package.json'))) as { version: string };
        expect(libPkg.version).toBe('2.5.1');
        expect(manifest['packages/lib']).toBe(libPkg.version);
    });

    it('defaults to 0.0.0 when the template package.json carries no version', async () => {
        const root = await tempDir();
        const srcRoot = await scaffold(root);

        await writeLibExtras(root, srcRoot, '0.0.0', 'myorg');

        expect(await parseJsonFile(join(root, '.release-please-manifest.json'))).toEqual({ 'packages/lib': '0.0.0' });
    });
});

describe('lib release scaffold', () => {
    const projectRoot = join(import.meta.dir, '..', '..', '..');

    it('versions root jsr.json with the packages/lib release', async () => {
        const config = (await parseJsonFile(join(projectRoot, 'src-lib', 'release-please-config.json'))) as {
            'extra-files': Array<{ type: string; path: string; jsonpath: string }>;
        };

        expect(config['extra-files']).toContainEqual({
            type: 'json',
            path: 'jsr.json',
            jsonpath: '$.version',
        });
    });

    it('publishes the nested package only when packages/lib was released', async () => {
        const workflow = await readFile(join(projectRoot, '.github', 'workflows-lib', 'release-please.yml'), 'utf-8');

        expect(workflow).toContain("steps.rp.outputs['packages/lib--release_created']");
        expect(workflow).toContain('working-directory: packages/lib');
        expect(workflow).toContain('run: bunx jsr publish');

        // npm must publish from packages/lib; jsr must stay at root (where jsr.json lives).
        const stepBlock = (name: string): string =>
            workflow.match(new RegExp(`- name: ${name}\\n([\\s\\S]*?)(?=\\n {6}- name:|\\n*$)`))?.[1] ?? '';
        const npmBlock = stepBlock('publish to npm');
        const jsrBlock = stepBlock('publish to JSR');
        expect(npmBlock).toMatch(/working-directory:\s*packages\/lib/);
        expect(jsrBlock).toMatch(/run:\s*bunx jsr publish/);
        expect(jsrBlock).not.toMatch(/working-directory:/);
    });
});

// ============================================================================
// runSetupDirect — integration test with minimal scaffold
// ============================================================================

import { runSetupDirect } from '../../../scripts/divergence/setup';

describe('runSetupDirect (app mode)', () => {
    const tmpRoots: string[] = [];

    async function tempDir(): Promise<string> {
        const t = await mkdtemp(join(tmpdir(), 'setup-direct-'));
        tmpRoots.push(t);
        return t;
    }

    afterAll(async () => {
        await Promise.all(tmpRoots.map((t) => rm(t, { recursive: true, force: true })));
    });

    /** Create the minimal file tree runSetupDirect needs for app workspace mode. */
    async function scaffoldApp(root: string): Promise<void> {
        // Workspace scaffold
        await mkdir(join(root, 'src-app', 'apps', 'app', 'src'), { recursive: true });
        await mkdir(join(root, 'src-app', 'packages', 'config'), { recursive: true });
        await mkdir(join(root, 'src-app', 'packages', 'utils'), { recursive: true });
        await mkdir(join(root, 'src-app', 'tooling'), { recursive: true });
        await writeFile(join(root, 'src-app', 'package.json'), JSON.stringify({ name: 'ws-root' }));
        await writeFile(join(root, 'src-app', 'bun.lock'), scaffoldLockText(1));
        await writeFile(join(root, 'src-app', 'apps', 'app', 'package.json'), JSON.stringify({ name: '@SCOPE/app' }));
        await writeFile(join(root, 'src-app', 'apps', 'app', 'src', 'index.ts'), '// app entry\n');
        await writeFile(
            join(root, 'src-app', 'packages', 'config', 'package.json'),
            JSON.stringify({ name: '@SCOPE/config' }),
        );
        // Drop scaffolds (must exist for rm)
        await mkdir(join(root, 'src-lib'));
        await mkdir(join(root, 'src-cli'));
        await mkdir(join(root, 'src-monorepo'));
        // package.json with name needed for deriveScope + capabilities
        await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'my-test-app' }));
        // tsconfig variants
        await writeFile(join(root, 'tsconfig.template.json'), '{}');
        // Workflow dirs
        await mkdir(join(root, '.github'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await mkdir(join(root, '.github', `workflows-${m}`), { recursive: true });
            await writeFile(join(root, '.github', `workflows-${m}`, 'ci.yml'), `# ${m} ci\n`);
        }
        // AGENTS files
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, `AGENTS-${m}.md`), `# AGENTS ${m}\n`);
        }
        // ADR files
        await mkdir(join(root, 'docs'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, 'docs', `00_ADR-${m}.md`), `# ADR ${m}\n`);
        }
        // bun.lock (will be deleted)
        await writeFile(join(root, 'bun.lock'), '');
        // Scripts dir with removable files
        await mkdir(join(root, 'scripts'), { recursive: true });
        for (const s of ['setup.ts', 'clean.ts', 'test-setup.ts', 'ensure-scaffold-installs.ts']) {
            await writeFile(join(root, 'scripts', s), `// ${s}\n`);
        }
        // Agent capabilities dir
        await mkdir(join(root, '.claude', 'skills', 'example'), { recursive: true });
        await writeFile(join(root, '.claude', 'skills', 'example', 'SKILL.md'), '# Example\n');
    }

    it('runs app-mode setup end to end (workspace promotion)', async () => {
        const root = await tempDir();
        await scaffoldApp(root);

        const code = await runSetupDirect('app', { noDb: false, noConfig: false }, root);
        expect(code).toBe(0);

        // Workspace promoted — check workspace structure
        expect(await Bun.file(join(root, 'apps', 'app', 'src', 'index.ts')).exists()).toBe(true);
        expect(await Bun.file(join(root, 'packages', 'config', 'package.json')).exists()).toBe(true);
        // Scaffold dirs removed
        expect(await Bun.file(join(root, 'src-app')).exists()).toBe(false);
        expect(await Bun.file(join(root, 'src-lib')).exists()).toBe(false);
        // AGENTS.md swapped
        expect(await Bun.file(join(root, 'AGENTS.md')).exists()).toBe(true);
        expect(await Bun.file(join(root, 'AGENTS-app.md')).exists()).toBe(false);
        // ADR swapped
        expect(await Bun.file(join(root, 'docs', '00_ADR.md')).exists()).toBe(true);
        // bun.lock replaced by the transformed scaffold lockfile
        const promotedLock = JSON.parse(await readFile(join(root, 'bun.lock'), 'utf-8')) as {
            workspaces: Record<string, { name: string }>;
        };
        expect(promotedLock.workspaces['']?.name).toBe('my-test-app');
    });

    it('runs app-mode with --no-db and --no-config flags (workspace)', async () => {
        const root = await tempDir();
        await scaffoldApp(root);
        // Mirror the real scaffold: apps/app depends on both @SCOPE/config and @SCOPE/utils,
        // so --no-config must strip only the config dep and keep the rest.
        await writeFile(
            join(root, 'src-app', 'apps', 'app', 'package.json'),
            JSON.stringify({
                name: '@SCOPE/app',
                dependencies: { '@SCOPE/config': 'workspace:*', '@SCOPE/utils': 'workspace:*' },
            }),
        );
        await writeFile(join(root, 'src-app', 'apps', 'app', 'src', 'db.example.ts'), '// db example\n');
        await mkdir(join(root, 'src-app', 'apps', 'app', 'tests'), { recursive: true });
        await writeFile(
            join(root, 'src-app', 'apps', 'app', 'tests', 'db.example.test.ts'),
            "import '../src/db.example';\n",
        );
        // Add config package content
        await writeFile(
            join(root, 'src-app', 'packages', 'config', 'package.json'),
            JSON.stringify({ name: '@SCOPE/config', dependencies: { zod: '^3' } }),
        );

        const code = await runSetupDirect('app', { noDb: true, noConfig: true }, root);
        expect(code).toBe(0);

        // db.example.ts removed
        expect(await Bun.file(join(root, 'apps', 'app', 'src', 'db.example.ts')).exists()).toBe(false);
        expect(await Bun.file(join(root, 'apps', 'app', 'tests', 'db.example.test.ts')).exists()).toBe(false);
        // config package removed
        expect(await Bun.file(join(root, 'packages', 'config')).exists()).toBe(false);
        // config dependency stripped from apps/app, other workspace deps retained
        // (keys are scope-rewritten by applyScope, so match by suffix rather than literal @SCOPE/*)
        const appPkg = (await Bun.file(join(root, 'apps', 'app', 'package.json')).json()) as {
            dependencies?: Record<string, string>;
        };
        const appDeps = appPkg.dependencies ?? {};
        expect(Object.keys(appDeps).some((k) => k.endsWith('/config'))).toBe(false);
        const utilsKey = Object.keys(appDeps).find((k) => k.endsWith('/utils'));
        expect(utilsKey).toBeDefined();
        expect(appDeps[utilsKey as string]).toBe('workspace:*');
        // The lockfile graph drops the config workspace, its edge and its locator.
        const promotedLock = JSON.parse(await readFile(join(root, 'bun.lock'), 'utf-8')) as {
            workspaces: Record<string, { dependencies?: Record<string, string> }>;
            packages: Record<string, unknown>;
        };
        expect(Object.keys(promotedLock.workspaces)).not.toContain('packages/config');
        expect(promotedLock.workspaces['apps/app']?.dependencies).toBeUndefined();
        expect(Object.keys(promotedLock.packages).some((k) => k.endsWith('/config'))).toBe(false);
        expect(promotedLock.packages.zod).toEqual(['zod@4.6.7', '', {}, 'sha512-abc']);
        // app entry rewritten to minimal (no config import)
        const appIndex = await Bun.file(join(root, 'apps', 'app', 'src', 'index.ts')).text();
        expect(appIndex).not.toContain('config');
        // F2 invariant: minimal entry still imports handleRequest from handler.ts
        // instead of inlining a duplicate /health route.
        expect(appIndex).toContain("import { handleRequest } from './handler'");
        expect(appIndex).toContain('fetch: handleRequest');
    });

    it('--no-config removes the dependencies object when config was the only app dependency', async () => {
        const root = await tempDir();
        await scaffoldApp(root);
        // apps/app depends on nothing but @SCOPE/config — stripping it must leave no empty
        // `dependencies: {}` object behind in the promoted package.json.
        await writeFile(
            join(root, 'src-app', 'apps', 'app', 'package.json'),
            JSON.stringify({ name: '@SCOPE/app', dependencies: { '@SCOPE/config': 'workspace:*' } }),
        );

        const code = await runSetupDirect('app', { noDb: false, noConfig: true }, root);
        expect(code).toBe(0);

        const appPkg = (await Bun.file(join(root, 'apps', 'app', 'package.json')).json()) as {
            dependencies?: Record<string, string>;
        };
        expect(appPkg.dependencies).toBeUndefined();
    });
});

// ============================================================================
// runSetupDirect — lib mode
// ============================================================================

describe('runSetupDirect (lib mode)', () => {
    const tmpRoots: string[] = [];

    async function tempDir(): Promise<string> {
        const t = await mkdtemp(join(tmpdir(), 'setup-lib-'));
        tmpRoots.push(t);
        return t;
    }

    afterAll(async () => {
        await Promise.all(tmpRoots.map((t) => rm(t, { recursive: true, force: true })));
    });

    /** Minimal mirror of the src-lib workspace scaffold: a single publishable
     * packages/lib plus shared tooling, and no apps/ (lib ships no deployable). */
    async function scaffoldLib(root: string): Promise<void> {
        await mkdir(join(root, 'src-lib', 'packages', 'lib', 'src'), { recursive: true });
        await mkdir(join(root, 'src-lib', 'packages', 'lib', 'tests'), { recursive: true });
        await mkdir(join(root, 'src-lib', 'tooling', 'typescript'), { recursive: true });
        await writeFile(
            join(root, 'src-lib', 'package.json'),
            JSON.stringify({ name: '@SCOPE/root', private: true, workspaces: ['packages/*'] }),
        );
        await writeFile(join(root, 'src-lib', 'bun.lock'), scaffoldLockText(2));
        await writeFile(
            join(root, 'src-lib', 'packages', 'lib', 'package.json'),
            JSON.stringify({ name: '@SCOPE/lib', version: '0.0.0' }),
        );
        await writeFile(join(root, 'src-lib', 'packages', 'lib', 'src', 'index.ts'), 'export {};\n');
        await writeFile(join(root, 'src-lib', 'packages', 'lib', 'src', 'internal.ts'), 'export {};\n');
        await writeFile(join(root, 'src-lib', 'packages', 'lib', 'tests', 'internal.test.ts'), '// test\n');
        await writeFile(
            join(root, 'src-lib', 'packages', 'lib', 'bunfig.toml'),
            '[test]\ncoverageThreshold = { lines = 0.9, functions = 0.9 }\n',
        );
        await writeFile(join(root, 'src-lib', 'tooling', 'typescript', 'base.json'), '{"compilerOptions":{}}');
        // Release configs live at the scaffold root and are promoted to the repo root.
        await writeFile(join(root, 'src-lib', 'release-please-config.json'), '{"packages":{"packages/lib":{}}}');
        await writeFile(join(root, 'src-lib', '.release-please-manifest.json'), '{"packages/lib":"0.0.0"}');
        await writeFile(join(root, 'src-lib', 'jsr.json'), '{"name":"@SCOPE/lib","version":"0.0.0"}');
        // Drop scaffolds
        await mkdir(join(root, 'src-app'));
        await mkdir(join(root, 'src-cli'));
        await mkdir(join(root, 'src-monorepo'));
        await writeFile(join(root, 'package.json'), JSON.stringify({ name: '@test/lib', version: '1.4.0' }));
        await writeFile(join(root, 'tsconfig.json'), '{}');
        await writeFile(join(root, 'tsconfig.template.json'), '{}');
        await mkdir(join(root, '.github'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await mkdir(join(root, '.github', `workflows-${m}`), { recursive: true });
            await writeFile(join(root, '.github', `workflows-${m}`, 'ci.yml'), `# ${m}\n`);
        }
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, `AGENTS-${m}.md`), `# AGENTS ${m}\n`);
        }
        await mkdir(join(root, 'docs'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, 'docs', `00_ADR-${m}.md`), `# ADR ${m}\n`);
        }
        await writeFile(join(root, 'bun.lock'), '');
        await mkdir(join(root, 'scripts'), { recursive: true });
        for (const s of [
            'setup.ts',
            'clean.ts',
            'test-setup.ts',
            'ensure-scaffold-installs.ts',
            'fix-dist-esm-extensions.ts',
            'smoke-dist-imports.ts',
        ]) {
            await writeFile(join(root, 'scripts', s), `// ${s}\n`);
        }
        await mkdir(join(root, '.claude', 'skills', 'example'), { recursive: true });
        await writeFile(join(root, '.claude', 'skills', 'example', 'SKILL.md'), '# Example\n');
    }

    it('promotes the lib workspace and leaves no flat src/ behind', async () => {
        const root = await tempDir();
        await scaffoldLib(root);

        const code = await runSetupDirect('lib', { noDb: false, noConfig: false }, root);
        expect(code).toBe(0);

        expect(await Bun.file(join(root, 'packages', 'lib', 'src', 'index.ts')).exists()).toBe(true);
        expect(await Bun.file(join(root, 'packages', 'lib', 'tests', 'internal.test.ts')).exists()).toBe(true);
        expect(await Bun.file(join(root, 'packages', 'lib', 'bunfig.toml')).exists()).toBe(true);
        expect(await Bun.file(join(root, 'tooling', 'typescript', 'base.json')).exists()).toBe(true);
        // The flat layout is retired: promotion must not leave a src/ root behind.
        expect(await Bun.file(join(root, 'src', 'index.ts')).exists()).toBe(false);
        expect(await Bun.file(join(root, 'src-lib')).exists()).toBe(false);
    });

    it('moves the dist build tools into packages/lib, where their dist/ lives', async () => {
        const root = await tempDir();
        await scaffoldLib(root);

        await runSetupDirect('lib', { noDb: false, noConfig: false }, root);

        // smoke-dist-imports.ts resolves dist/ relative to its own parent dir, so leaving it
        // at the repo root would make it look for a dist/ that the package build never emits.
        for (const s of ['fix-dist-esm-extensions.ts', 'smoke-dist-imports.ts']) {
            expect(await Bun.file(join(root, 'packages', 'lib', 'scripts', s)).exists()).toBe(true);
            expect(await Bun.file(join(root, 'scripts', s)).exists()).toBe(false);
        }
    });

    it('promotes release + jsr configs to the workspace root, scoped and version-pinned', async () => {
        const root = await tempDir();
        await scaffoldLib(root);

        await runSetupDirect('lib', { noDb: false, noConfig: false }, root);

        expect(await parseJsonFile(join(root, 'release-please-config.json'))).toEqual({
            packages: { 'packages/lib': {} },
        });
        // The template's version carries onto the publishable package, and release-please's
        // manifest must agree with it or the first release bumps from the wrong base.
        expect(await parseJsonFile(join(root, '.release-please-manifest.json'))).toEqual({ 'packages/lib': '1.4.0' });
        expect(await parseJsonFile(join(root, 'jsr.json'))).toEqual({ name: '@test/lib', version: '1.4.0' });
        const libPkg = (await parseJsonFile(join(root, 'packages', 'lib', 'package.json'))) as { version: string };
        expect(libPkg.version).toBe('1.4.0');
    });

    it('makes the repo root a private workspace root that keeps the project name', async () => {
        const root = await tempDir();
        await scaffoldLib(root);

        await runSetupDirect('lib', { noDb: false, noConfig: false }, root);

        const rootPkg = (await parseJsonFile(join(root, 'package.json'))) as {
            name: string;
            private: boolean;
            workspaces: string[];
        };
        expect(rootPkg.name).toBe('@test/lib');
        expect(rootPkg.private).toBe(true);
        expect(rootPkg.workspaces).toEqual(['packages/*']);
    });
});

// ============================================================================
// runSetupDirect — cli mode (workspace)
// ============================================================================

describe('runSetupDirect (cli mode)', () => {
    const tmpRoots: string[] = [];

    async function tempDir(): Promise<string> {
        const t = await mkdtemp(join(tmpdir(), 'setup-cli-'));
        tmpRoots.push(t);
        return t;
    }

    afterAll(async () => {
        await Promise.all(tmpRoots.map((t) => rm(t, { recursive: true, force: true })));
    });

    async function scaffoldCli(root: string): Promise<void> {
        // Workspace structure under src-cli/
        await mkdir(join(root, 'src-cli', 'apps', 'cli'), { recursive: true });
        await mkdir(join(root, 'src-cli', 'packages', 'utils'), { recursive: true });
        await mkdir(join(root, 'src-cli', 'tooling'), { recursive: true });
        await writeFile(join(root, 'src-cli', 'package.json'), JSON.stringify({ name: 'cli-root' }));
        // Other scaffolds for rm
        await mkdir(join(root, 'src-app'));
        await writeFile(join(root, 'src-cli', 'apps', 'cli', 'index.ts'), 'export {};');
        await writeFile(join(root, 'src-cli', 'packages', 'utils', 'index.ts'), 'export {};');
        await writeFile(join(root, 'package.json'), JSON.stringify({ name: '@test/cli' }));
        await writeFile(
            join(root, 'src-cli', 'package.json'),
            JSON.stringify({ name: 'cli-root', scripts: { setup: 'bun run setup', pretest: 'bun run pretest' } }),
        );
        await writeFile(join(root, 'src-cli', 'bun.lock'), scaffoldLockText(1));
        await mkdir(join(root, '.github'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await mkdir(join(root, '.github', `workflows-${m}`), { recursive: true });
            await writeFile(join(root, '.github', `workflows-${m}`, 'ci.yml'), `# ${m}\n`);
        }
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, `AGENTS-${m}.md`), `# AGENTS ${m}\n`);
        }
        await mkdir(join(root, 'docs'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, 'docs', `00_ADR-${m}.md`), `# ADR ${m}\n`);
        }
        await writeFile(join(root, 'bun.lock'), '');
        await mkdir(join(root, 'scripts'), { recursive: true });
        for (const s of [
            'setup.ts',
            'clean.ts',
            'test-setup.ts',
            'ensure-scaffold-installs.ts',
            'fix-dist-esm-extensions.ts',
            'smoke-dist-imports.ts',
        ]) {
            await writeFile(join(root, 'scripts', s), `// ${s}\n`);
        }
        await mkdir(join(root, '.claude', 'skills', 'example'), { recursive: true });
        await writeFile(join(root, '.claude', 'skills', 'example', 'SKILL.md'), '# Example\n');
    }

    it('retargets the shipped Spur config at the promoted project name', async () => {
        const root = await tempDir();
        await scaffoldCli(root);
        await mkdir(join(root, '.spur'), { recursive: true });
        await writeFile(join(root, '.spur', 'config.yaml'), 'version: "1.2"\nname: ts-base\n');
        await mkdir(join(root, '.spur', 'rules', 'quality'), { recursive: true });
        await writeFile(
            join(root, '.spur', 'rules', 'quality', 'coverage-gate.yaml'),
            'rules:\n    - id: coverage-gate\n      evaluator:\n          config:\n              include:\n                  - "scripts/**"\n                  - "src-*/**/src/**"\n',
        );

        const code = await runSetupDirect('cli', { noDb: false, noConfig: false }, root);
        expect(code).toBe(0);

        const config = await Bun.file(join(root, '.spur', 'config.yaml')).text();
        expect(Bun.YAML.parse(config)).toMatchObject({ name: '@test/cli' });
        expect(config).not.toContain('ts-base');

        // Coverage gate must watch the promoted layout, not the deleted scaffolds.
        const coverageRule = await Bun.file(join(root, '.spur', 'rules', 'quality', 'coverage-gate.yaml')).text();
        expect(coverageRule).toContain('"apps/**/src/**"');
        expect(coverageRule).toContain('"packages/**/src/**"');
        expect(coverageRule).not.toContain('src-*/**/src/**');
    });

    it('runs cli-mode setup end to end', async () => {
        const root = await tempDir();
        await scaffoldCli(root);

        const code = await runSetupDirect('cli', { noDb: false, noConfig: false }, root);
        expect(code).toBe(0);

        // Workspace promoted — check files inside packages and apps
        expect(await Bun.file(join(root, 'packages', 'utils', 'index.ts')).exists()).toBe(true);
        expect(await Bun.file(join(root, 'apps', 'cli', 'index.ts')).exists()).toBe(true);
        // src-cli removed after promotion
        expect(await Bun.file(join(root, 'src-cli')).exists()).toBe(false);
        const promotedPkg = (await parseJsonFile(join(root, 'package.json'))) as { scripts?: Record<string, string> };
        expect(promotedPkg.scripts?.setup).toBeUndefined();
        expect(promotedPkg.scripts?.pretest).toBeUndefined();
    });

    it('resolves tooling symlinks, applies scope, repairs agent symlinks, drops tests/scripts', async () => {
        const root = await tempDir();
        await scaffoldCli(root);

        // Fixture: src-monorepo/tooling with real file (target of symlink resolution)
        await mkdir(join(root, 'src-monorepo', 'tooling', 'typescript'), { recursive: true });
        await writeFile(join(root, 'src-monorepo', 'tooling', 'typescript', 'base.json'), '{"compilerOptions":{}}');

        // Fixture: symlink in src-cli/tooling → src-monorepo/tooling
        await mkdir(join(root, 'src-cli', 'tooling', 'typescript'), { recursive: true });
        await symlink(
            join('..', '..', '..', 'src-monorepo', 'tooling', 'typescript', 'base.json'),
            join(root, 'src-cli', 'tooling', 'typescript', 'base.json'),
        );

        // Fixture: file with @SCOPE/ to exercise applyScope → normalizePromotedScopeImports
        await writeFile(
            join(root, 'src-cli', 'packages', 'utils', 'scooped.ts'),
            'import { z } from "@SCOPE/utils";\n',
        );

        // Fixture: CLAUDE.md / GEMINI.md as dangling symlinks (simulating degit)
        await symlink('/nonexistent/degit/cache/AGENTS.md', join(root, 'CLAUDE.md'));
        await symlink('/nonexistent/degit/cache/AGENTS.md', join(root, 'GEMINI.md'));

        // Fixture: tests/scripts as the real directory a git clone produces (not a symlink)
        await mkdir(join(root, 'tests', 'scripts'), { recursive: true });
        await writeFile(join(root, 'tests', 'scripts', 'placeholder.ts'), '// ts-base internal\n');

        const code = await runSetupDirect('cli', { noDb: false, noConfig: false }, root);
        expect(code).toBe(0);

        // Tooling symlink resolved to real file content
        const toolingBase = await Bun.file(join(root, 'tooling', 'typescript', 'base.json')).text();
        expect(toolingBase).toBe('{"compilerOptions":{}}');

        // @SCOPE/ replaced with @test/ in the scooped file
        const scoopedContent = await Bun.file(join(root, 'packages', 'utils', 'scooped.ts')).text();
        expect(scoopedContent).toContain('@test/utils');
        expect(scoopedContent).not.toContain('@SCOPE/');

        // Agent symlinks repaired to point to AGENTS.md
        const claudeTarget = await readFile(join(root, 'CLAUDE.md'), 'utf-8');
        expect(claudeTarget).toContain('AGENTS cli');

        // tests/scripts directory removed
        expect(await Bun.file(join(root, 'tests', 'scripts', 'placeholder.ts')).exists()).toBe(false);
    });
});

// ============================================================================
// promotion preflight and recovery
// ============================================================================

/** Canonical snapshot of a fixture tree: paths, file bytes and symlink targets. */
async function snapshotFixture(root: string): Promise<string> {
    const rows: string[] = [];
    async function walk(abs: string, rel: string): Promise<void> {
        const entries = (await readdir(abs, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            const childRel = rel ? `${rel}/${entry.name}` : entry.name;
            const childAbs = join(abs, entry.name);
            if (entry.isSymbolicLink()) {
                rows.push(`${childRel} -> ${await readlink(childAbs)}`);
            } else if (entry.isDirectory()) {
                rows.push(`${childRel}/`);
                await walk(childAbs, childRel);
            } else if (entry.isFile()) {
                rows.push(`${childRel} = ${await readFile(childAbs, 'utf-8')}`);
            }
        }
    }
    await walk(root, '');
    return rows.join('\n');
}

describe('promotion preflight and recovery', () => {
    const tmpRoots: string[] = [];

    async function tempDir(): Promise<string> {
        const t = await mkdtemp(join(tmpdir(), 'setup-promotion-'));
        tmpRoots.push(t);
        return t;
    }

    afterAll(async () => {
        await Promise.all(tmpRoots.map((t) => rm(t, { recursive: true, force: true })));
    });

    async function appFixture(): Promise<string> {
        const root = await tempDir();
        await mkdir(join(root, 'src-app', 'apps', 'app', 'src'), { recursive: true });
        await mkdir(join(root, 'src-app', 'packages', 'config'), { recursive: true });
        await mkdir(join(root, 'src-app', 'packages', 'utils'), { recursive: true });
        await mkdir(join(root, 'src-app', 'tooling'), { recursive: true });
        await writeFile(join(root, 'src-app', 'package.json'), JSON.stringify({ name: 'ws-root' }));
        await writeFile(join(root, 'src-app', 'bun.lock'), scaffoldLockText(1));
        await writeFile(join(root, 'src-app', 'apps', 'app', 'package.json'), JSON.stringify({ name: '@SCOPE/app' }));
        await writeFile(join(root, 'src-app', 'apps', 'app', 'src', 'index.ts'), '// app entry\n');
        await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'fixture-app' }));
        await mkdir(join(root, '.github'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await mkdir(join(root, '.github', `workflows-${m}`), { recursive: true });
            await writeFile(join(root, '.github', `workflows-${m}`, 'ci.yml'), `# ${m}\n`);
            await writeFile(join(root, `AGENTS-${m}.md`), `# AGENTS ${m}\n`);
        }
        await mkdir(join(root, 'docs'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, 'docs', `00_ADR-${m}.md`), `# ADR ${m}\n`);
        }
        await mkdir(join(root, 'scripts'), { recursive: true });
        for (const s of ['setup.ts', 'clean.ts', 'test-setup.ts', 'ensure-scaffold-installs.ts']) {
            await writeFile(join(root, 'scripts', s), `// ${s}\n`);
        }
        await mkdir(join(root, '.claude', 'skills', 'example'), { recursive: true });
        await writeFile(join(root, '.claude', 'skills', 'example', 'SKILL.md'), '# Example\n');
        // Dangling symlinks prove restoration keeps their targets intact.
        await symlink('/nonexistent/degit/cache/AGENTS.md', join(root, 'CLAUDE.md'));
        await symlink('/nonexistent/degit/cache/AGENTS.md', join(root, 'GEMINI.md'));
        return root;
    }

    async function stagingLeftovers(root: string): Promise<string[]> {
        const prefix = `.${root.split('/').at(-1)}-setup-stage-`;
        return (await readdir(dirname(root))).filter((name) => name.startsWith(prefix));
    }

    it('leaves the fixture intact when a scaffold input is missing', async () => {
        const root = await appFixture();
        await rm(join(root, 'src-app', 'packages'), { recursive: true, force: true });
        const before = await snapshotFixture(root);

        expect(await runSetupDirect('app', { noDb: false, noConfig: false }, root)).toBe(1);
        expect(await snapshotFixture(root)).toBe(before);
        expect(await stagingLeftovers(root)).toEqual([]);
    });

    it('protects a custom workflow using the template filename', async () => {
        const root = await appFixture();
        await mkdir(join(root, '.github', 'workflows'), { recursive: true });
        await writeFile(join(root, '.github', 'workflows', 'template-ci.yml'), 'name: custom\n');
        const before = await snapshotFixture(root);

        expect(await runSetupDirect('app', { noDb: false, noConfig: false }, root)).toBe(1);
        expect(await snapshotFixture(root)).toEqual(before);
    });

    it('leaves the fixture intact when a setup destination already exists', async () => {
        const root = await appFixture();
        await mkdir(join(root, '.github', 'workflows'), { recursive: true });
        await writeFile(join(root, '.github', 'workflows', 'existing.yml'), 'name: existing\n');
        const before = await snapshotFixture(root);

        expect(await runSetupDirect('app', { noDb: false, noConfig: false }, root)).toBe(1);
        expect(await snapshotFixture(root)).toBe(before);
    });

    it('preserves a project edit made after staging starts', async () => {
        const root = await appFixture();
        const expected = 'new user work\n';

        const code = await runSetupDirect('app', { noDb: false, noConfig: false }, root, {
            beforeCommit: () => writeFile(join(root, 'AGENTS.md'), expected),
        });

        expect(code).toBe(1);
        expect(await Bun.file(join(root, 'AGENTS.md')).text()).toBe(expected);
        expect(await Bun.file(join(root, 'src-app', 'package.json')).exists()).toBe(true);
    });

    it('restores the fixture after an injected mid-apply failure and succeeds on retry', async () => {
        const root = await appFixture();
        const before = await snapshotFixture(root);

        let originalWasBackedUp = false;
        const failed = await runSetupDirect('app', { noDb: false, noConfig: false }, root, {
            beforePublish: async (rel) => {
                if (rel === 'package.json') {
                    originalWasBackedUp = !(await Bun.file(join(root, rel)).exists());
                    throw new Error('injected publish failure');
                }
            },
        });
        expect(failed).toBe(1);
        expect(originalWasBackedUp).toBe(true);
        expect(await snapshotFixture(root)).toBe(before);
        expect(await stagingLeftovers(root)).toEqual([]);

        expect(await runSetupDirect('app', { noDb: false, noConfig: false }, root)).toBe(0);
        expect(await Bun.file(join(root, 'apps', 'app', 'src', 'index.ts')).exists()).toBe(true);
        expect(await Bun.file(join(root, 'src-app')).exists()).toBe(false);
        expect((await readPackageJson(root)).name).toBe('fixture-app');
    });
});

// ============================================================================
// runSetup — CLI entry point with args
// ============================================================================

import { runSetup } from '../../../scripts/divergence/setup';

describe('runSetup (CLI entry)', () => {
    const tmpRoots: string[] = [];

    async function tempDir(): Promise<string> {
        const t = await mkdtemp(join(tmpdir(), 'setup-run-'));
        tmpRoots.push(t);
        return t;
    }

    afterAll(async () => {
        await Promise.all(tmpRoots.map((t) => rm(t, { recursive: true, force: true })));
    });

    it('runs full setup via CLI args for app mode (workspace)', async () => {
        const root = await tempDir();
        // Workspace app scaffold
        await mkdir(join(root, 'src-app', 'apps', 'app', 'src'), { recursive: true });
        await mkdir(join(root, 'src-app', 'packages', 'config'), { recursive: true });
        await mkdir(join(root, 'src-app', 'packages', 'utils'), { recursive: true });
        await mkdir(join(root, 'src-app', 'tooling'), { recursive: true });
        await writeFile(
            join(root, 'src-app', 'package.json'),
            JSON.stringify({ name: 'ws-root', scripts: { setup: 'bun run setup', pretest: 'bun run pretest' } }),
        );
        await writeFile(join(root, 'src-app', 'bun.lock'), scaffoldLockText(1));
        await writeFile(join(root, 'src-app', 'apps', 'app', 'src', 'index.ts'), '// app\n');
        await mkdir(join(root, 'src-lib'));
        await mkdir(join(root, 'src-cli'));
        await mkdir(join(root, 'src-monorepo'));
        await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'my-app' }));
        await writeFile(join(root, 'tsconfig.template.json'), '{}');
        await mkdir(join(root, '.github'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await mkdir(join(root, '.github', `workflows-${m}`), { recursive: true });
            await writeFile(join(root, '.github', `workflows-${m}`, 'ci.yml'), `# ${m}\n`);
        }
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, `AGENTS-${m}.md`), `# AGENTS ${m}\n`);
        }
        await mkdir(join(root, 'docs'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, 'docs', `00_ADR-${m}.md`), `# ADR ${m}\n`);
        }
        await writeFile(join(root, 'bun.lock'), '');
        await mkdir(join(root, 'scripts'), { recursive: true });
        for (const s of ['setup.ts', 'clean.ts', 'test-setup.ts', 'ensure-scaffold-installs.ts']) {
            await writeFile(join(root, 'scripts', s), `// ${s}\n`);
        }
        await mkdir(join(root, '.claude', 'skills', 'example'), { recursive: true });
        await writeFile(join(root, '.claude', 'skills', 'example', 'SKILL.md'), '# Example\n');

        const code = await runSetup(['--mode=app', '--no-db'], root);
        expect(code).toBe(0);
        // Workspace promoted - apps/app/src/index.ts exists, not flat src/
        expect(await Bun.file(join(root, 'apps', 'app', 'src', 'index.ts')).exists()).toBe(true);
        const promotedPkg = (await parseJsonFile(join(root, 'package.json'))) as { scripts?: Record<string, string> };
        expect(promotedPkg.scripts?.setup).toBeUndefined();
        expect(promotedPkg.scripts?.pretest).toBeUndefined();
    });
});
