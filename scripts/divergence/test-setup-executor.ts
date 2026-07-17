import { $ } from 'bun';
import type { GeneratedProjectAction } from './test-setup';

type AssertNoMatches = (tmp: string, pattern: string, globs: string[], message: string) => Promise<void>;
type RunSetup = (
    mode: 'app' | 'lib' | 'cli' | 'mono',
    flags: { noDb: boolean; noConfig: boolean },
    projectRoot: string,
) => Promise<number>;

/** Execute one generated-project action. Loaded only by the explicit integration path. */
export async function executeGeneratedProjectAction(
    action: GeneratedProjectAction,
    projectRoot: string,
    assertNoMatches: AssertNoMatches,
    runSetup: RunSetup,
): Promise<string | undefined> {
    switch (action.kind) {
        case 'sync':
            await $`rsync -a --exclude node_modules --exclude .git --exclude .coverage --exclude dist ${action.projectRoot}/ ${projectRoot}/`.quiet();
            return;
        case 'git-init':
            await $`git init -q`.cwd(projectRoot).quiet();
            return;
        case 'setup': {
            const code = await runSetup(action.mode, { noDb: false, noConfig: false }, projectRoot);
            if (code !== 0) throw new Error(`setup failed for ${action.mode} mode with exit code ${code}`);
            return;
        }
        case 'assert-scope-rewritten':
            await assertNoMatches(
                projectRoot,
                '@SCOPE/',
                ['*.json', '*.ts', '*.tsx', '!node_modules/**', '!.git/**'],
                'Scope rewriting failed: @SCOPE/ placeholder remains',
            );
            return;
        case 'assert-no-turbo':
            await assertNoMatches(
                projectRoot,
                '(?i)turbo(repo)?',
                ['package.json', '*.ts', '*.json', '!docs/**', '!node_modules/**', '!.git/**'],
                'Turbo reference remains in generated monorepo',
            );
            return;
        case 'install':
            await $`bun install --frozen-lockfile`.cwd(projectRoot).quiet();
            return;
        case 'format':
            await $`bun run format`.cwd(projectRoot).quiet();
            return;
        case 'snapshot':
            await $`git add -A`.cwd(projectRoot).quiet();
            await $`git -c user.name=ts-base -c user.email=ts-base@example.invalid commit -q -m "chore: snapshot generated baseline"`
                .cwd(projectRoot)
                .quiet();
            return;
        case 'lint':
            await $`bun run lint`.cwd(projectRoot).quiet();
            return;
        case 'typecheck':
            await $`bun run typecheck`.cwd(projectRoot).quiet();
            return;
        case 'test':
            await $`bun run test`.cwd(projectRoot).quiet();
            return;
        case 'build':
            await $`bun run build`.cwd(projectRoot).quiet();
            return;
        case 'git-status':
            return (await $`git status --porcelain`.cwd(projectRoot).quiet()).text();
    }
}
