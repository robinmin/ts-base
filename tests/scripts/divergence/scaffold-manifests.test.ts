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
