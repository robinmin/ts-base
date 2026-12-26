import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { getEnvVar } from '../../../scripts/lib/env';

const integrationLane = getEnvVar('TS_BASE_TEST_INTEGRATION');
if (integrationLane !== undefined && integrationLane !== '0' && integrationLane !== '1') {
    throw new Error(`Invalid TS_BASE_TEST_INTEGRATION=${integrationLane}; expected 0 or 1`);
}

if (integrationLane === '1') {
    const roots: string[] = [];
    afterEach(async () => {
        await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
    });

    async function tempDir(): Promise<string> {
        const dir = await mkdtemp(join(tmpdir(), 'first-use-probe-'));
        roots.push(dir);
        return dir;
    }

    /** Run a probe script in a child bun process so generated temp modules stay out of coverage. */
    async function runProbeScript(script: string, cwd: string): Promise<string> {
        const child = Bun.spawn([process.execPath, '-e', script], { cwd, stdout: 'pipe', stderr: 'pipe' });
        const [stdout, stderr, code] = await Promise.all([
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
            child.exited,
        ]);
        if (code !== 0) {
            throw new Error(`probe exited with code ${code}:\n${stdout}${stderr}`);
        }
        return stdout;
    }

    /** Promote the real template through its public setup command into a disposable checkout. */
    async function generatePromoted(mode: 'lib' | 'mono'): Promise<string> {
        const work = await tempDir();
        const source = join(import.meta.dir, '..', '..', '..');
        const { copyTemplate } = await import('../../../scripts/divergence/test-setup-executor');
        await copyTemplate(source, work);
        expect(await Bun.file(join(work, '.spur', 'spur.db')).exists()).toBe(false);
        expect(await Bun.file(join(work, '.spur', 'config.yaml')).exists()).toBe(true);
        await $`git init -q`.cwd(work).quiet();
        await $`git add -A`.cwd(work).quiet();
        await $`git -c user.name=test -c user.email=test@example.invalid commit -q -m init`.cwd(work).quiet();
        await $`bun run setup --mode=${mode}`.cwd(work).quiet();
        await $`bun install --frozen-lockfile`.cwd(work).quiet();
        await $`bun run format`.cwd(work).quiet();
        await $`git add -A`.cwd(work).quiet();
        await $`git -c user.name=test -c user.email=test@example.invalid commit -q -m baseline`.cwd(work).quiet();
        return work;
    }

    const probePath = join(import.meta.dir, '../../../scripts/divergence/first-use-probes');

    describe('verifyPackedLibConsumer', () => {
        it('packs the generated library and verifies both exports from a NodeNext consumer', async () => {
            const work = await generatePromoted('lib');
            await $`bun run build`.cwd(work).quiet();
            await $`bun run smoke:dist`.cwd(work).quiet();
            const script = `import { verifyPackedLibConsumer } from ${JSON.stringify(probePath)}; await verifyPackedLibConsumer(${JSON.stringify(work)});`;
            await runProbeScript(script, work);

            const empty = await tempDir();
            const guard = `import { verifyPackedLibConsumer } from ${JSON.stringify(probePath)}; await verifyPackedLibConsumer(${JSON.stringify(empty)});`;
            await expect(runProbeScript(guard, empty)).rejects.toThrow('missing packages/lib/package.json');

            const status = await $`git status --porcelain`.cwd(work).quiet();
            expect(status.text().trim()).toBe('');
        }, 300000);
    });

    describe('verifyMonorepoRpcProxy', () => {
        it('routes /rpc/list through the generated Vite config and releases listeners on failure', async () => {
            const work = await generatePromoted('mono');
            await $`bun run build`.cwd(work).quiet();
            const script = [
                `import { verifyMonorepoRpcProxy } from ${JSON.stringify(probePath)};`,
                `await verifyMonorepoRpcProxy(${JSON.stringify(work)});`,
                'let resources;',
                'let failed = false;',
                `try { await verifyMonorepoRpcProxy(${JSON.stringify(work)}, { proxyTarget: null, observe: (value) => { resources = value; } }); } catch { failed = true; }`,
                "if (!failed) { throw new Error('missing proxy config did not fail the probe'); }",
                'if (!resources) { throw new Error("probe observed no ports"); }',
                'for (const port of [resources.apiPort, resources.webPort]) {',
                "    const retry = Bun.serve({ port, hostname: '127.0.0.1', fetch: () => new Response('ok') });",
                '    retry.stop(true);',
                '}',
            ].join('\n');
            await runProbeScript(script, work);

            const status = await $`git status --porcelain`.cwd(work).quiet();
            expect(status.text().trim()).toBe('');
        }, 300000);
    });
}
