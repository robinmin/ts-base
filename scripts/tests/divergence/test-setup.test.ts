import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { logger } from '../../lib/logger';

const _silentWas = logger.silent;
beforeAll(() => {
    logger.silent = true;
});
afterAll(() => {
    logger.silent = _silentWas;
});

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
    verifyPromotedMonorepo,
} from '../../divergence/test-setup';

const tmpRoots: string[] = [];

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

    it('propagates a quality-gate failure from a generated minimal scaffold', async () => {
        // Create a minimal app scaffold that runSetupDirect can process.
        const scaffoldRoot = await tempDir();
        await mkdir(join(scaffoldRoot, 'src-app'), { recursive: true });
        await writeFile(join(scaffoldRoot, 'src-app', 'index.ts'), 'const invalid: string = 1;\n');
        await mkdir(join(scaffoldRoot, 'src-lib'));
        await writeFile(join(scaffoldRoot, 'package.json'), JSON.stringify({ name: 'runner-test' }));
        // bun install's prepare hook needs lefthook. Copy the project's .prototools.
        const protoContents = await readFile(join(import.meta.dir, '../../../.prototools'), 'utf-8');
        await writeFile(join(scaffoldRoot, '.prototools'), protoContents);
        await mkdir(join(scaffoldRoot, 'src-monorepo'));
        await writeFile(join(scaffoldRoot, 'tsconfig.app.json'), '{}');
        await writeFile(join(scaffoldRoot, 'tsconfig.lib.json'), '{}');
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
        await mkdir(join(scaffoldRoot, 'scripts'), { recursive: true });
        for (const s of ['setup.ts', '_modes.ts', 'clean.ts', 'test-setup.ts', 'ensure-scaffold-installs.ts']) {
            await writeFile(join(scaffoldRoot, 'scripts', s), `// ${s}\n`);
        }
        await mkdir(join(scaffoldRoot, '.claude', 'skills', 'example'), { recursive: true });
        const runner = createRealRunner(scaffoldRoot);
        const work = await tempDir();
        await expect(runner('app', work)).rejects.toThrow();
    }, 60000); // 60s timeout for rsync + install

    it('passes quality gates for a valid monorepo scaffold', async () => {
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
            JSON.stringify({ name: '@test/server' }),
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
        await writeFile(join(scaffoldRoot, 'tsconfig.app.json'), '{}');
        await writeFile(join(scaffoldRoot, 'tsconfig.lib.json'), '{}');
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
        await mkdir(join(scaffoldRoot, 'scripts'), { recursive: true });
        for (const s of ['setup.ts', '_modes.ts', 'clean.ts', 'test-setup.ts', 'ensure-scaffold-installs.ts']) {
            await writeFile(join(scaffoldRoot, 'scripts', s), `// ${s}\n`);
        }
        await mkdir(join(scaffoldRoot, '.claude', 'skills', 'example'), { recursive: true });
        await writeFile(join(scaffoldRoot, '.claude', 'skills', 'example', 'SKILL.md'), '# Example\n');
        const runner = createRealRunner(scaffoldRoot);
        const work = await tempDir();
        await expect(runner('mono', work)).resolves.toBeUndefined();
    }, 120000);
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

describe('verifyPromotedMonorepo (dirty git)', () => {
    it('throws when git status is dirty after promotion', async () => {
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
    it('passes when temp dir has no @SCOPE/ placeholder', async () => {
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

    it('fails when a generated-project gate fails', async () => {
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
