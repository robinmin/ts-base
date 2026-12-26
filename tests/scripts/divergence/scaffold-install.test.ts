import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { logger } from '../../../scripts/lib/logger';

const _silentWas = logger.silent;
beforeAll(() => {
    logger.silent = true;
});
afterAll(() => {
    logger.silent = _silentWas;
});

import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runScaffoldInstall } from '../../../scripts/divergence/scaffold-install';
import { getEnvVar, getEnvVars } from '../../../scripts/lib/env';

const tmpRoots: string[] = [];

async function tempRoot(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'scaffold-install-'));
    tmpRoots.push(root);
    return root;
}

/** Create all scaffold structures with minimal package.json files. */
async function makeBothScaffolds(root: string): Promise<void> {
    for (const scaffold of [
        { dir: 'src-app', packages: ['config', 'utils'] },
        { dir: 'src-cli', packages: ['utils'] },
        { dir: 'src-monorepo', packages: ['api', 'config', 'db', 'utils'] },
    ]) {
        const scaffoldDir = join(root, scaffold.dir);
        await mkdir(scaffoldDir, { recursive: true });
        await writeFile(join(scaffoldDir, 'package.json'), '{}');
        await mkdir(join(scaffoldDir, 'node_modules'), { recursive: true });
        for (const pkg of scaffold.packages) {
            const pkgDir = join(scaffoldDir, 'packages', pkg);
            await mkdir(pkgDir, { recursive: true });
            await writeFile(join(pkgDir, 'package.json'), `{"name":"@SCOPE/${pkg}"}`);
        }
    }
}

afterEach(async () => {
    await Promise.all(tmpRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('runScaffoldInstall', () => {
    it('creates @SCOPE/* symlinks for src-cli packages', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);

        await runScaffoldInstall(root);

        const link = join(root, 'src-cli', 'node_modules', '@SCOPE', 'utils');
        expect(existsSync(link)).toBe(true);
    });

    it('creates @SCOPE/* symlinks for src-monorepo packages', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);

        await runScaffoldInstall(root);

        const scopeDir = join(root, 'src-monorepo', 'node_modules', '@SCOPE');
        const entries = await readdir(scopeDir);
        expect(entries.sort()).toEqual(['api', 'config', 'db', 'utils']);
    });

    it('does not clobber existing real directories', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);

        // Create a real directory where the symlink would go.
        const scopeDir = join(root, 'src-cli', 'node_modules', '@SCOPE');
        await mkdir(join(scopeDir, 'utils'), { recursive: true });
        await writeFile(join(scopeDir, 'utils', 'marker.txt'), 'real');

        await runScaffoldInstall(root);

        const content = await readFile(join(scopeDir, 'utils', 'marker.txt'), 'utf-8');
        expect(content).toBe('real');
    });

    it('does not install dependencies in the default lane', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);
        const installs: string[] = [];

        await runScaffoldInstall(root, {
            installDependencies: false,
            install: async (path) => {
                installs.push(path);
            },
        });

        expect(installs).toEqual([]);
    });

    it('installs every scaffold only when explicitly enabled', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);
        const installs: string[] = [];

        await runScaffoldInstall(root, {
            installDependencies: true,
            install: async (path) => {
                installs.push(path);
            },
        });

        expect(installs).toEqual([join(root, 'src-app'), join(root, 'src-cli'), join(root, 'src-monorepo')]);
    });

    it('reports the scaffold path and frozen-lockfile expectation when installation fails', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);

        await expect(
            runScaffoldInstall(root, {
                installDependencies: true,
                install: async () => {
                    throw new Error('cache miss');
                },
            }),
        ).rejects.toThrow(
            `Failed to install scaffold dependencies in ${join(root, 'src-app')}; expected bun install --frozen-lockfile to succeed`,
        );
    });

    it('names the failing scaffold and stops before later scaffolds', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);
        const installs: string[] = [];

        await expect(
            runScaffoldInstall(root, {
                installDependencies: true,
                install: async (path) => {
                    installs.push(path);
                    if (path.endsWith('src-cli')) throw new Error('network down');
                },
            }),
        ).rejects.toThrow(`Failed to install scaffold dependencies in ${join(root, 'src-cli')}`);
        expect(installs).toEqual([join(root, 'src-app'), join(root, 'src-cli')]);
    });

    it('completes a retry after a failed install recovers', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);
        let healthy = false;
        const install = async () => {
            if (!healthy) throw new Error('cache miss');
        };

        await expect(runScaffoldInstall(root, { installDependencies: true, install })).rejects.toThrow();
        healthy = true;

        await runScaffoldInstall(root, { installDependencies: true, install });

        const entries = await readdir(join(root, 'src-monorepo', 'node_modules', '@SCOPE'));
        expect(entries.sort()).toEqual(['api', 'config', 'db', 'utils']);
    });

    it('spawns no package install in the default lane', async () => {
        const root = await tempRoot();
        await makeBothScaffolds(root);
        const shimDir = join(root, 'shim');
        const marker = join(root, 'install-invoked');
        await mkdir(shimDir, { recursive: true });
        const shim = join(shimDir, 'bun');
        await writeFile(shim, `#!/bin/sh\necho "$@" > "${marker}"\nexit 1\n`);
        await chmod(shim, 0o755);
        const modulePath = join(import.meta.dir, '../../../scripts/divergence/scaffold-install');
        const script = `import { runScaffoldInstall } from ${JSON.stringify(modulePath)}; await runScaffoldInstall(${JSON.stringify(root)});`;
        const child = Bun.spawn([process.execPath, '-e', script], {
            env: {
                ...getEnvVars(),
                PATH: `${shimDir}:${getEnvVar('PATH') ?? ''}`,
                TS_BASE_TEST_INTEGRATION: '0',
            },
            stdout: 'pipe',
            stderr: 'pipe',
        });

        expect(await child.exited).toBe(0);
        expect(existsSync(marker)).toBe(false);
        expect(existsSync(join(root, 'src-app', 'node_modules', '@SCOPE', 'utils'))).toBe(true);
    });

    it('uses frozen-lockfile installs for the explicit integration lane', async () => {
        const source = await readFile(
            join(import.meta.dir, '../../../scripts/divergence/scaffold-install.ts'),
            'utf-8',
        );
        expect(source.match(/\$`bun install[^`]*`/g)).toEqual(['$`bun install --silent --frozen-lockfile`']);
    });
});
