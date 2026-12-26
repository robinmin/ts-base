import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { getEnvVar } from '../../../scripts/lib/env';
import { logger } from '../../../scripts/lib/logger';

const _silentWas = logger.silent;
beforeAll(() => {
    logger.silent = true;
});
afterAll(() => {
    logger.silent = _silentWas;
});

import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import {
    assertNoMatches,
    createRealRunner,
    runGeneratedGate,
    runTestSetup,
    testEachMode,
    validateModes,
    verifyPromotedLib,
    verifyPromotedMonorepo,
} from '../../../scripts/divergence/test-setup';

const tmpRoots: string[] = [];
const integrationLane = getEnvVar('TS_BASE_TEST_INTEGRATION');
if (integrationLane !== undefined && integrationLane !== '0' && integrationLane !== '1') {
    throw new Error(`Invalid TS_BASE_TEST_INTEGRATION=${integrationLane}; expected 0 or 1`);
}
const RUN_INTEGRATION_TESTS = integrationLane === '1';
const registeredIntegrationCases: string[] = [];
const EXPECTED_INTEGRATION_CASES = [
    'propagates a quality-gate failure from a generated minimal scaffold',
    'passes quality gates for a valid monorepo scaffold',
    'passes quality gates for a valid lib scaffold',
    'routes lib mode through the dist-artifact gate, not the plain build branch',
    'throws when git status is dirty after promotion',
    'passes when temp dir has no @SCOPE/ placeholder',
    'fails when a generated-project gate fails',
];

function integrationTest(name: string, body: () => void | Promise<void>, timeout?: number): void {
    if (!RUN_INTEGRATION_TESTS) return;
    registeredIntegrationCases.push(name);
    it(name, body, timeout);
}

/** Give a fixture the public `bun run setup` entry point and the real CLI modules it loads. */
async function installRealSetupCli(root: string): Promise<void> {
    const scriptsSource = join(import.meta.dir, '..', '..', '..', 'scripts');
    await rm(join(root, 'scripts'), { recursive: true, force: true });
    await cp(scriptsSource, join(root, 'scripts'), { recursive: true });
    const pkgPath = join(root, 'package.json');
    const pkg = JSON.parse(await readFile(pkgPath, 'utf-8')) as { scripts?: Record<string, string> };
    pkg.scripts = { ...(pkg.scripts ?? {}), setup: 'bun run scripts/ts-base.ts setup' };
    await writeFile(pkgPath, JSON.stringify(pkg, null, 2));
}

/** Minimal scaffold lockfile for a fixture workspace layout. */
function fixtureLock(workspaces: Array<{ path: string; name: string }>): string {
    const map: Record<string, unknown> = { '': { name: '@SCOPE/root' } };
    const packages: Record<string, unknown> = {};
    for (const workspace of workspaces) {
        map[workspace.path] = { name: workspace.name };
        packages[workspace.name] = [`${workspace.name}@workspace:${workspace.path}`];
    }
    return `${JSON.stringify({ lockfileVersion: 1, workspaces: map, packages }, null, 2)}\n`;
}

afterEach(async () => {
    await Promise.all(tmpRoots.splice(0).map((t) => rm(t, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
    const t = await mkdtemp(join(tmpdir(), 'setup-test-'));
    tmpRoots.push(t);
    return t;
}

// ============================================================================
// validateModes
// ============================================================================

describe('validateModes', () => {
    it('returns all modes when args is empty', () => {
        expect(validateModes([])).toEqual(['app', 'lib', 'cli', 'mono']);
    });

    it('returns single valid mode', () => {
        expect(validateModes(['app'])).toEqual(['app']);
        expect(validateModes(['cli'])).toEqual(['cli']);
    });

    it('returns error string for invalid mode', () => {
        const result = validateModes(['bogus']);
        expect(typeof result).toBe('string');
        expect(result as string).toContain('bogus');
    });

    it('returns error for mixed valid and invalid args', () => {
        const result = validateModes(['app', 'bad']);
        expect(typeof result).toBe('string');
        expect(result as string).toContain('bad');
    });
});

// ============================================================================
// assertNoMatches
// ============================================================================

describe('assertNoMatches', () => {
    it('resolves when rg finds no match (exit 1)', async () => {
        const tmp = await tempDir();
        await writeFile(join(tmp, 'clean.ts'), 'const x = 1;\n');
        // rg exit 1 = no match → assertNoMatches should resolve silently
        await assertNoMatches(tmp, 'NONEXISTENT_PATTERN', ['*.ts', '!node_modules/**'], 'should not find');
    });

    it('throws when rg finds a match (exit 0)', async () => {
        const tmp = await tempDir();
        await writeFile(join(tmp, 'match.ts'), 'const badVar = 1;\n');
        await expect(
            assertNoMatches(tmp, 'badVar', ['*.ts', '!node_modules/**'], 'Found disallowed pattern'),
        ).rejects.toThrow('Found disallowed pattern');
    });

    it('throws when rg fails unexpectedly (nonexistent path)', async () => {
        const tmp = await tempDir();
        await rm(tmp, { recursive: true, force: true });
        // rg exits 2 when the search path does not exist
        await expect(assertNoMatches(tmp, 'x', ['*.ts', '!node_modules/**'], 'should fail')).rejects.toThrow(
            'Search failed',
        );
    });
});

describe('testEachMode', () => {
    it('returns 0 when all modes pass', async () => {
        const calls: string[] = [];
        const code = await testEachMode(['app', 'lib'], async (mode, tmpDir) => {
            calls.push(mode);
            expect(tmpDir).toContain('ts-base-');
        });
        expect(code).toBe(0);
        expect(calls).toEqual(['app', 'lib']);
    });

    it('returns 1 when any mode fails', async () => {
        const code = await testEachMode(['app', 'cli'], async (mode) => {
            if (mode === 'cli') throw new Error('fail');
        });
        expect(code).toBe(1);
    });

    it('returns 1 when ALL modes fail', async () => {
        const code = await testEachMode(['app', 'lib', 'mono'], async () => {
            throw new Error('everything broke');
        });
        expect(code).toBe(1);
    });

    it('returns 0 for empty modes list', async () => {
        const code = await testEachMode([], async () => {
            throw new Error('should not be called');
        });
        expect(code).toBe(0);
    });
});

// ============================================================================
// runTestSetup
// ============================================================================

describe('runTestSetup', () => {
    it('returns 1 for invalid mode args', async () => {
        const root = await tempDir();
        const code = await runTestSetup(['bogus'], root);
        expect(code).toBe(1);
    });

    it('returns 0 when runner succeeds for all modes', async () => {
        const root = await tempDir();
        const calls: string[] = [];
        const code = await runTestSetup(['app', 'lib'], root, async (mode, tmpDir) => {
            calls.push(mode);
            expect(tmpDir).toContain('ts-base-');
        });
        expect(code).toBe(0);
        expect(calls).toEqual(['app', 'lib']);
    });

    it('returns 1 when runner fails for any mode', async () => {
        const root = await tempDir();
        const code = await runTestSetup(['app', 'cli'], root, async (mode) => {
            if (mode === 'cli') throw new Error('fail');
        });
        expect(code).toBe(1);
    });
});

// ============================================================================
// createRealRunner
// ============================================================================

describe('createRealRunner', () => {
    const tmpRoots: string[] = [];

    async function tempDir(): Promise<string> {
        const t = await mkdtemp(join(tmpdir(), 'runner-test-'));
        tmpRoots.push(t);
        return t;
    }

    afterAll(async () => {
        await Promise.all(tmpRoots.map((t) => rm(t, { recursive: true, force: true })));
    });

    it('returns a function', () => {
        const runner = createRealRunner('/tmp/fake-project');
        expect(typeof runner).toBe('function');
    });

    it('executes the app verification plan through an injected executor', async () => {
        const actions: string[] = [];
        const runner = createRealRunner('/source', async (action, projectRoot) => {
            actions.push(`${action.kind}:${projectRoot}`);
            return undefined;
        });

        await runner('app', '/work');

        expect(actions).toEqual([
            'sync:/work',
            'git-init:/work',
            'setup:/work',
            'install:/work',
            'format:/work',
            'snapshot:/work',
            'lint:/work',
            'typecheck:/work',
            'test:/work',
            'build:/work',
            'git-status:/work',
        ]);
    });

    it('routes mono through the complete monorepo plan', async () => {
        const actions: string[] = [];
        const runner = createRealRunner('/source', async (action) => {
            actions.push(action.kind);
            return '';
        });

        await runner('mono', '/work');

        expect(actions).toEqual([
            'sync',
            'git-init',
            'setup',
            'install',
            'format',
            'snapshot',
            'assert-scope-rewritten',
            'assert-no-turbo',
            'install',
            'lint',
            'typecheck',
            'test',
            'build',
            'git-status',
        ]);
    });

    it('reports a dirty generated app from an injected executor', async () => {
        const runner = createRealRunner('/source', async (action) => {
            return action.kind === 'git-status' ? ' M generated.ts' : '';
        });

        await expect(runner('app', '/work')).rejects.toThrow('Generated app project is dirty');
    });

    integrationTest(
        'propagates a quality-gate failure from a generated minimal scaffold',
        async () => {
            // Create a minimal app scaffold that the public setup command can promote.
            const scaffoldRoot = await tempDir();
            await mkdir(join(scaffoldRoot, 'src-app', 'apps', 'app', 'src'), { recursive: true });
            await mkdir(join(scaffoldRoot, 'src-app', 'packages'), { recursive: true });
            await mkdir(join(scaffoldRoot, 'src-app', 'tooling'), { recursive: true });
            await writeFile(
                join(scaffoldRoot, 'src-app', 'apps', 'app', 'src', 'index.ts'),
                'const invalid: string = 1;\n',
            );
            await writeFile(
                join(scaffoldRoot, 'src-app', 'apps', 'app', 'package.json'),
                JSON.stringify({ name: '@SCOPE/app' }),
            );
            await writeFile(
                join(scaffoldRoot, 'src-app', 'package.json'),
                JSON.stringify({
                    name: 'ws-root',
                    workspaces: ['apps/*'],
                    scripts: { format: "bun -e ''", lint: "bun -e 'process.exit(1)'" },
                }),
            );
            await writeFile(
                join(scaffoldRoot, 'src-app', 'bun.lock'),
                fixtureLock([{ path: 'apps/app', name: '@SCOPE/app' }]),
            );
            await mkdir(join(scaffoldRoot, 'src-lib'));
            await writeFile(join(scaffoldRoot, 'package.json'), JSON.stringify({ name: 'runner-test' }));
            // bun install's prepare hook needs lefthook. Copy the project's .prototools.
            const protoContents = await readFile(join(import.meta.dir, '../../../.prototools'), 'utf-8');
            await writeFile(join(scaffoldRoot, '.prototools'), protoContents);
            await mkdir(join(scaffoldRoot, 'src-monorepo'));
            await writeFile(join(scaffoldRoot, 'tsconfig.template.json'), '{}');
            for (const m of ['app', 'lib', 'cli', 'mono']) {
                await mkdir(join(scaffoldRoot, '.github', `workflows-${m}`), { recursive: true });
                await writeFile(join(scaffoldRoot, '.github', `workflows-${m}`, 'ci.yml'), `# ${m}\n`);
            }
            for (const m of ['app', 'lib', 'cli', 'mono']) {
                await writeFile(join(scaffoldRoot, `AGENTS-${m}.md`), `# AGENTS ${m}\n`);
            }
            await mkdir(join(scaffoldRoot, 'docs'), { recursive: true });
            for (const m of ['app', 'lib', 'cli', 'mono']) {
                await writeFile(join(scaffoldRoot, 'docs', `00_ADR-${m}.md`), `# ADR ${m}\n`);
            }
            await writeFile(join(scaffoldRoot, 'bun.lock'), '');
            await mkdir(join(scaffoldRoot, '.claude', 'skills', 'example'), { recursive: true });
            await installRealSetupCli(scaffoldRoot);
            const runner = createRealRunner(scaffoldRoot);
            const work = await tempDir();
            await expect(runner('app', work)).rejects.toThrow();
        },
        60000,
    ); // 60s timeout for rsync + install

    integrationTest(
        'passes quality gates for a valid monorepo scaffold',
        async () => {
            const scaffoldRoot = await tempDir();
            // Monorepo workspace scaffold
            await mkdir(join(scaffoldRoot, 'src-monorepo', 'apps', 'server', 'src'), { recursive: true });
            await mkdir(join(scaffoldRoot, 'src-monorepo', 'packages'), { recursive: true });
            await mkdir(join(scaffoldRoot, 'src-monorepo', 'tooling', 'typescript'), { recursive: true });
            await writeFile(
                join(scaffoldRoot, 'src-monorepo', 'package.json'),
                JSON.stringify({
                    name: '@test/mono-root',
                    workspaces: ['apps/*'],
                    scripts: {
                        lint: "bun -e ''",
                        typecheck: "bun -e ''",
                        test: "bun -e ''",
                        build: "bun -e ''",
                        format: "bun -e ''",
                    },
                }),
            );
            await writeFile(
                join(scaffoldRoot, 'src-monorepo', 'apps', 'server', 'package.json'),
                JSON.stringify({ name: '@SCOPE/server' }),
            );
            await writeFile(
                join(scaffoldRoot, 'src-monorepo', 'bun.lock'),
                fixtureLock([{ path: 'apps/server', name: '@SCOPE/server' }]),
            );
            await writeFile(join(scaffoldRoot, 'src-monorepo', 'apps', 'server', 'src', 'index.ts'), 'export {};\n');
            await writeFile(join(scaffoldRoot, 'src-monorepo', 'tooling', 'typescript', 'base.json'), '{}');
            // Required dirs for rm during setup
            await mkdir(join(scaffoldRoot, 'src-app'));
            await mkdir(join(scaffoldRoot, 'src-lib'));
            await mkdir(join(scaffoldRoot, 'src-cli'));
            await writeFile(join(scaffoldRoot, 'package.json'), JSON.stringify({ name: 'runner-test' }));
            const protoContents = await readFile(join(import.meta.dir, '../../../.prototools'), 'utf-8');
            await writeFile(join(scaffoldRoot, '.prototools'), protoContents);
            await writeFile(join(scaffoldRoot, 'tsconfig.template.json'), '{}');
            for (const m of ['app', 'lib', 'cli', 'mono']) {
                await mkdir(join(scaffoldRoot, '.github', `workflows-${m}`), { recursive: true });
                await writeFile(join(scaffoldRoot, '.github', `workflows-${m}`, 'ci.yml'), `# ${m}\n`);
            }
            for (const m of ['app', 'lib', 'cli', 'mono']) {
                await writeFile(join(scaffoldRoot, `AGENTS-${m}.md`), `# AGENTS ${m}\n`);
            }
            await mkdir(join(scaffoldRoot, 'docs'), { recursive: true });
            for (const m of ['app', 'lib', 'cli', 'mono']) {
                await writeFile(join(scaffoldRoot, 'docs', `00_ADR-${m}.md`), `# ADR ${m}\n`);
            }
            await writeFile(join(scaffoldRoot, 'bun.lock'), '');
            await mkdir(join(scaffoldRoot, '.claude', 'skills', 'example'), { recursive: true });
            await writeFile(join(scaffoldRoot, '.claude', 'skills', 'example', 'SKILL.md'), '# Example\n');
            await installRealSetupCli(scaffoldRoot);
            const runner = createRealRunner(scaffoldRoot);
            const work = await tempDir();
            await expect(runner('mono', work)).resolves.toBeUndefined();
        },
        120000,
    );

    /** A ts-base copy whose `src-lib` promotes into a workspace with stubbed gates. `emits` is the
     * dist artifact list the stub `build` writes, standing in for the real `tsc` emit. */
    async function scaffoldLibRepo(emits: string[]): Promise<string> {
        const root = await tempDir();
        await mkdir(join(root, 'src-lib', 'packages', 'lib'), { recursive: true });
        await mkdir(join(root, 'src-lib', 'tooling', 'typescript'), { recursive: true });
        await writeFile(join(root, 'src-lib', 'tooling', 'typescript', 'base.json'), '{}');
        const emit = emits.map((a) => `await Bun.write(${JSON.stringify(`packages/lib/dist/${a}`)}, "//")`).join(';');
        await writeFile(
            join(root, 'src-lib', 'package.json'),
            JSON.stringify({
                name: '@test/lib-root',
                private: true,
                workspaces: ['packages/*'],
                scripts: {
                    lint: "bun -e ''",
                    typecheck: "bun -e ''",
                    test: "bun -e ''",
                    format: "bun -e ''",
                    build: `bun -e '${emit}'`,
                    'smoke:dist': "bun -e ''",
                },
            }),
        );
        await writeFile(
            join(root, 'src-lib', 'packages', 'lib', 'package.json'),
            JSON.stringify({ name: '@SCOPE/lib', version: '0.0.0' }),
        );
        await writeFile(
            join(root, 'src-lib', 'packages', 'lib', 'bunfig.toml'),
            '[test]\ncoverageThreshold = { lines = 0.9, functions = 0.9 }\n',
        );
        // writeLibExtras reads all three from src-lib/ and promotes them to the workspace root.
        await writeFile(join(root, 'src-lib', 'release-please-config.json'), JSON.stringify({ packages: {} }));
        await writeFile(
            join(root, 'src-lib', '.release-please-manifest.json'),
            JSON.stringify({ 'packages/lib': '0.0.0' }),
        );
        await writeFile(join(root, 'src-lib', 'jsr.json'), JSON.stringify({ name: '@SCOPE/lib', version: '0.0.0' }));
        await writeFile(join(root, 'src-lib', 'bun.lock'), fixtureLock([{ path: 'packages/lib', name: '@SCOPE/lib' }]));

        for (const d of ['src-app', 'src-cli', 'src-monorepo']) {
            await mkdir(join(root, d));
        }
        await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'runner-test', version: '1.2.3' }));
        const protoContents = await readFile(join(import.meta.dir, '../../../.prototools'), 'utf-8');
        await writeFile(join(root, '.prototools'), protoContents);
        await writeFile(join(root, 'tsconfig.template.json'), '{}');
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await mkdir(join(root, '.github', `workflows-${m}`), { recursive: true });
            await writeFile(join(root, '.github', `workflows-${m}`, 'ci.yml'), `# ${m}\n`);
            await writeFile(join(root, `AGENTS-${m}.md`), `# AGENTS ${m}\n`);
        }
        await mkdir(join(root, 'docs'), { recursive: true });
        for (const m of ['app', 'lib', 'cli', 'mono']) {
            await writeFile(join(root, 'docs', `00_ADR-${m}.md`), `# ADR ${m}\n`);
        }
        await writeFile(join(root, 'bun.lock'), '');
        // Mirrors the real repo's `dist` entry: the build emits into packages/lib/dist after the
        // baseline commit, so without this the runner's final git-dirty check trips on it.
        await writeFile(join(root, '.gitignore'), 'node_modules\ndist\n');
        await mkdir(join(root, '.claude', 'skills', 'example'), { recursive: true });
        await writeFile(join(root, '.claude', 'skills', 'example', 'SKILL.md'), '# Example\n');
        await installRealSetupCli(root);
        return root;
    }

    integrationTest(
        'passes quality gates for a valid lib scaffold',
        async () => {
            const runner = createRealRunner(
                await scaffoldLibRepo(['index.js', 'index.d.ts', 'browser.js', 'browser.d.ts']),
            );
            await expect(runner('lib', await tempDir())).resolves.toBeUndefined();
        },
        120000,
    );

    integrationTest(
        'routes lib mode through the dist-artifact gate, not the plain build branch',
        async () => {
            // The load-bearing wiring assertion: cli/app only run `build`, which a workspace filter
            // matching nothing satisfies with exit 0. Lib must reach verifyPromotedLib's artifact
            // check instead, so an empty emit fails here. Rewiring lib into the cli/app branch
            // silently drops smoke:dist and ships an empty package — this test is what catches it.
            const runner = createRealRunner(await scaffoldLibRepo([]));
            await expect(runner('lib', await tempDir())).rejects.toThrow('emitted no packages/lib/dist/index.js');
        },
        120000,
    );
});

// ============================================================================
// runGeneratedGate
// ============================================================================

describe('runGeneratedGate', () => {
    it('re-throws with label when command rejects (error without stdout/stderr)', async () => {
        await expect(
            runGeneratedGate('my-step', async () => {
                throw new Error('raw error');
            }),
        ).rejects.toThrow('my-step failed');
    });

    it('appends stdout to error message when error has stdout', async () => {
        const err = new Error('bad') as Error & { stdout: string };
        err.stdout = 'console output';
        await expect(
            runGeneratedGate('lint', async () => {
                throw err;
            }),
        ).rejects.toThrow('lint failed:\nconsole output');
    });

    it('handles non-object rejections', async () => {
        await expect(
            runGeneratedGate('step', async () => {
                return Promise.reject('not an object');
            }),
        ).rejects.toThrow('step failed');
    });
});

// ============================================================================
// verifyPromotedMonorepo — dirty git
// ============================================================================

if (RUN_INTEGRATION_TESTS) {
    describe('verifyPromotedMonorepo (dirty git)', () => {
        integrationTest('throws when git status is dirty after promotion', async () => {
            const tmp = await tempDir();
            await mkdir(join(tmp, 'apps', 'server'), { recursive: true });
            await writeFile(
                join(tmp, 'package.json'),
                JSON.stringify({
                    name: '@test/root',
                    scripts: {
                        lint: "bun -e ''",
                        typecheck: "bun -e ''",
                        test: "bun -e ''",
                        build: "bun -e ''",
                    },
                }),
            );
            await writeFile(join(tmp, 'apps', 'server', 'package.json'), JSON.stringify({ name: '@test/server' }));
            await $`bun install`.cwd(tmp).quiet();
            await $`git init -q`.cwd(tmp).quiet();
            await $`git add -A`.cwd(tmp).quiet();
            await $`git -c user.name=test -c user.email=test@example.invalid commit -q -m init`.cwd(tmp).quiet();
            // Make the working tree dirty by creating an untracked file
            await writeFile(join(tmp, 'untracked.ts'), '// new file\n');
            await expect(verifyPromotedMonorepo(tmp)).rejects.toThrow('dirty git status');
        });
    });

    describe('verifyPromotedMonorepo', () => {
        integrationTest('passes when temp dir has no @SCOPE/ placeholder', async () => {
            const tmp = await tempDir();
            await mkdir(join(tmp, 'apps', 'server'), { recursive: true });
            await writeFile(
                join(tmp, 'package.json'),
                JSON.stringify({
                    name: '@test/root',
                    scripts: {
                        lint: "bun -e ''",
                        typecheck: "bun -e ''",
                        test: "bun -e ''",
                        build: "bun -e ''",
                    },
                }),
            );
            await writeFile(join(tmp, 'apps', 'server', 'package.json'), JSON.stringify({ name: '@test/server' }));
            await $`bun install`.cwd(tmp).quiet();
            await $`git init -q`.cwd(tmp).quiet();
            await $`git add -A`.cwd(tmp).quiet();
            await $`git -c user.name=test -c user.email=test@example.invalid commit -q -m init`.cwd(tmp).quiet();
            await verifyPromotedMonorepo(tmp);
        });

        integrationTest('fails when a generated-project gate fails', async () => {
            const tmp = await tempDir();
            await writeFile(
                join(tmp, 'package.json'),
                JSON.stringify({
                    name: '@test/root',
                    scripts: {
                        lint: "bun -e 'process.exit(1)'",
                        typecheck: "bun -e ''",
                        test: "bun -e ''",
                        build: "bun -e ''",
                    },
                }),
            );
            await $`bun install`.cwd(tmp).quiet();
            await $`git init -q`.cwd(tmp).quiet();
            await $`git add -A`.cwd(tmp).quiet();
            await $`git -c user.name=test -c user.email=test@example.invalid commit -q -m init`.cwd(tmp).quiet();
            await expect(verifyPromotedMonorepo(tmp)).rejects.toThrow();
        });
    });
}

if (RUN_INTEGRATION_TESTS) {
    describe('integration lane registration', () => {
        it('registers every install-capable test case', () => {
            expect(registeredIntegrationCases).toEqual(EXPECTED_INTEGRATION_CASES);
        });
    });
}

// ============================================================================
// verifyPromotedLib
// ============================================================================

describe('verifyPromotedLib', () => {
    const ALL_ARTIFACTS = ['index.js', 'index.d.ts', 'browser.js', 'browser.d.ts'];

    /** A promoted lib project whose `build` emits exactly `artifacts` into packages/lib/dist,
     * standing in for the real `tsc` emit that the workspace filter drives. */
    async function scaffoldLibProject(tmp: string, opts: { artifacts: string[]; smokeExits?: number }): Promise<void> {
        await mkdir(join(tmp, 'packages', 'lib'), { recursive: true });
        await writeFile(
            join(tmp, 'packages', 'lib', 'bunfig.toml'),
            '[test]\ncoverageThreshold = { lines = 0.9, functions = 0.9 }\n',
        );
        const emit = opts.artifacts
            .map((a) => `await Bun.write(${JSON.stringify(`packages/lib/dist/${a}`)}, "//")`)
            .join(';');
        await writeFile(
            join(tmp, 'package.json'),
            JSON.stringify({
                name: '@test/root',
                scripts: {
                    build: `bun -e '${emit}'`,
                    'smoke:dist': `bun -e 'process.exit(${opts.smokeExits ?? 0})'`,
                },
            }),
        );
    }

    it('passes when the build emits every entry the exports map points at', async () => {
        const tmp = await tempDir();
        await scaffoldLibProject(tmp, { artifacts: ALL_ARTIFACTS });
        await verifyPromotedLib(tmp);
    });

    it('rejects a package whose workspace tests cannot load coverage thresholds', async () => {
        const tmp = await tempDir();
        await scaffoldLibProject(tmp, { artifacts: ALL_ARTIFACTS });
        await rm(join(tmp, 'packages', 'lib', 'bunfig.toml'));
        await expect(verifyPromotedLib(tmp)).rejects.toThrow('workspace tests would skip coverage thresholds');
    });

    it('rejects a package-local config that does not enforce both thresholds', async () => {
        const tmp = await tempDir();
        await scaffoldLibProject(tmp, { artifacts: ALL_ARTIFACTS });
        await writeFile(join(tmp, 'packages', 'lib', 'bunfig.toml'), '[test]\ncoverage = true\n');
        await expect(verifyPromotedLib(tmp)).rejects.toThrow('must enforce 0.9 line and function coverage thresholds');
    });

    it('rejects a build that exits 0 but emits nothing', async () => {
        const tmp = await tempDir();
        // The root build proxies through `bun run --if-present --filter './packages/*'`, which
        // exits 0 when the filter matches no package. Without the artifact check that silence
        // reads as success and the mode ships an empty package.
        await scaffoldLibProject(tmp, { artifacts: [] });
        await expect(verifyPromotedLib(tmp)).rejects.toThrow('emitted no packages/lib/dist/index.js');
    });

    it('rejects a build that emits the Node entry but not the browser entry', async () => {
        const tmp = await tempDir();
        // Both entries are public surface (ADR-001's three-entry split), so a half-emit is a
        // broken package even though `.` resolves.
        await scaffoldLibProject(tmp, { artifacts: ['index.js', 'index.d.ts'] });
        await expect(verifyPromotedLib(tmp)).rejects.toThrow('browser.js');
    });

    it('rejects when dist/ exists but Node cannot import it', async () => {
        const tmp = await tempDir();
        await scaffoldLibProject(tmp, { artifacts: ALL_ARTIFACTS, smokeExits: 1 });
        await expect(verifyPromotedLib(tmp)).rejects.toThrow('smoke:dist');
    });
});

// ============================================================================
// Per-package bunfig.toml coverage gate (negative control)
// ============================================================================

describe('per-package coverage gate', () => {
    it('fires when a package has an uncovered function', async () => {
        const tmp = await mkdtemp(join(tmpdir(), 'cov-gate-'));
        tmpRoots.push(tmp);
        await mkdir(join(tmp, 'src'), { recursive: true });
        await mkdir(join(tmp, 'tests'), { recursive: true });
        await writeFile(
            join(tmp, 'bunfig.toml'),
            '[test]\ncoverage = true\ncoverageThreshold = { lines = 0.99, functions = 0.99 }\ncoverageSkipTestFiles = true\n',
        );
        await writeFile(
            join(tmp, 'src', 'index.ts'),
            'export function covered() { return 1; }\nexport function uncovered() { return 2; }\n',
        );
        await writeFile(
            join(tmp, 'tests', 'index.test.ts'),
            "import { describe, expect, it } from 'bun:test';\nimport { covered } from '../src/index';\n\ndescribe('gate', () => {\n  it('covers one function', () => { expect(covered()).toBe(1); });\n});\n",
        );
        const result = await $`bun test`.cwd(tmp).quiet().nothrow();
        expect(result.exitCode).toBe(1);
    });

    it('passes when all functions are covered', async () => {
        const tmp = await mkdtemp(join(tmpdir(), 'cov-gate-ok-'));
        tmpRoots.push(tmp);
        await mkdir(join(tmp, 'src'), { recursive: true });
        await mkdir(join(tmp, 'tests'), { recursive: true });
        await writeFile(
            join(tmp, 'bunfig.toml'),
            '[test]\ncoverage = true\ncoverageThreshold = { lines = 0.9, functions = 0.9 }\ncoverageSkipTestFiles = true\n',
        );
        await writeFile(join(tmp, 'src', 'index.ts'), 'export function add(a: number, b: number) { return a + b; }\n');
        await writeFile(
            join(tmp, 'tests', 'index.test.ts'),
            "import { describe, expect, it } from 'bun:test';\nimport { add } from '../src/index';\n\ndescribe('gate', () => {\n  it('adds', () => { expect(add(1, 2)).toBe(3); });\n});\n",
        );
        const result = await $`bun test`.cwd(tmp).quiet().nothrow();
        expect(result.exitCode).toBe(0);
    });
});
