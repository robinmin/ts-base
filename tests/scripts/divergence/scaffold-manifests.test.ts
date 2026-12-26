import { describe, expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const projectRoot = join(import.meta.dir, '..', '..', '..');

const MODES = [
    { workflow: 'app', scaffold: 'app' },
    { workflow: 'cli', scaffold: 'cli' },
    { workflow: 'lib', scaffold: 'lib' },
    { workflow: 'mono', scaffold: 'monorepo' },
] as const;

async function readWorkflow(mode: string, file: string): Promise<string> {
    return readFile(join(projectRoot, '.github', `workflows-${mode}`, file), 'utf-8');
}

describe('scaffold dependency catalogs', () => {
    for (const { scaffold } of MODES) {
        it(`keeps ${scaffold} versions in its own catalog and aligns the shared toolchain`, async () => {
            const template = await Bun.file(join(projectRoot, 'package.json')).json();
            const root = join(projectRoot, `src-${scaffold}`);
            const pkg = await Bun.file(join(root, 'package.json')).json();
            expect(pkg.packageManager).toBe(template.packageManager);
            expect(pkg.catalog).toMatchObject(template.devDependencies);

            const used = new Set<string>();
            const files = new Bun.Glob('{apps,packages}/*/package.json').scanSync({ cwd: root });
            for (const file of ['package.json', ...files]) {
                const manifest = await Bun.file(join(root, file)).json();
                if (!manifest.private) expect(JSON.stringify(manifest)).not.toContain('catalog:');
                for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
                    for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
                        if (name.startsWith('@SCOPE/')) {
                            expect(spec).toBe('workspace:*');
                        } else {
                            expect(spec).toBe('catalog:');
                            used.add(name);
                        }
                    }
                }
                for (const peer of Object.values(manifest.peerDependencies ?? {})) {
                    expect(peer).not.toMatch(/^(catalog|workspace):/);
                }
            }
            expect([...used].sort()).toEqual(Object.keys(pkg.catalog).sort());
        });
    }
});

describe('generated scaffold hooks and CI contracts', () => {
    it('keeps bun install hook-free and exposes hooks:install in every scaffold manifest', async () => {
        for (const { scaffold } of MODES) {
            const pkg = (await Bun.file(join(projectRoot, `src-${scaffold}`, 'package.json')).json()) as {
                scripts?: Record<string, string>;
            };
            expect(pkg.scripts?.prepare).toBeUndefined();
            expect(pkg.scripts?.['hooks:install']).toBe('lefthook install');
        }
    });

    it('pins Bun and action refs, covers install lint test build, and leaves events unfiltered in every CI template', async () => {
        for (const { workflow: mode } of MODES) {
            const workflow = await readWorkflow(mode, 'ci.yml');
            expect(workflow).toContain('actions/checkout@v7.0.1');
            expect(workflow).toContain('oven-sh/setup-bun@v2.2.0');
            expect(workflow).not.toContain('bun-version');
            expect(workflow).not.toContain('branches:');
            expect(workflow).toContain('\n    pull_request:\n');
            expect(workflow).toContain('\n    push:\n');
            for (const command of ['bun install --frozen-lockfile', 'bun run lint', 'bun run test', 'bun run build']) {
                expect(workflow).toContain(`run: ${command}`);
            }
        }
    });

    it('runs only declared scripts in the library CI template', async () => {
        const workflow = await readWorkflow('lib', 'ci.yml');
        const pkg = (await Bun.file(join(projectRoot, 'src-lib', 'package.json')).json()) as {
            scripts?: Record<string, string>;
        };

        expect(workflow).toContain('run: bun run smoke:dist');
        expect(workflow).not.toContain('bun run size');
        expect(pkg.scripts?.['smoke:dist']).toBeDefined();
    });

    it('scopes npm credentials to the library publish step', async () => {
        const workflow = await readWorkflow('lib', 'release-please.yml');
        const [before, publish, after] = workflow.split(/- name: publish to (?:npm|JSR)/);
        expect(workflow).not.toContain('registry-url:');
        expect(publish).toContain(`NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}`);
        expect(publish).toContain(`//registry.npmjs.org/:_authToken=\\\${NODE_AUTH_TOKEN}`);
        expect(publish).toContain('NPM_CONFIG_USERCONFIG');
        expect(`${before}${after}`).not.toMatch(/NODE_AUTH_TOKEN|NPM_CONFIG_USERCONFIG|secrets\.NPM_TOKEN/);
    });

    it('gates the library release to the default branch and publishes only a released package', async () => {
        const workflow = await readWorkflow('lib', 'release-please.yml');

        expect(workflow).toContain('googleapis/release-please-action@v5.0.4');
        expect(workflow).toContain('github.event.repository.default_branch');
        expect(workflow).toContain('config-file: release-please-config.json');
        expect(workflow).toContain("steps.rp.outputs['packages/lib--release_created']");
        expect(workflow).toContain('run: bun run smoke:dist');
        expect(workflow).not.toContain('bun-version');
    });
});
