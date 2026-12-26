import { $ } from 'bun';
import { getEnvVars } from '../lib/env';
import type { GeneratedProjectAction } from './test-setup';

type AssertNoMatches = (tmp: string, pattern: string, globs: string[], message: string) => Promise<void>;

/** Copy template inputs without the live Spur database or workflow artifacts. */
export async function copyTemplate(source: string, target: string): Promise<void> {
    await $`rsync -a --exclude node_modules --exclude .git --exclude .coverage --exclude dist --exclude '/.spur/spur.*' --exclude '/.spur/run/' ${source}/ ${target}/`.quiet();
}

/** Execute one generated-project action. Loaded only by the explicit integration path. */
export async function executeGeneratedProjectAction(
    action: GeneratedProjectAction,
    projectRoot: string,
    assertNoMatches: AssertNoMatches,
): Promise<string | undefined> {
    // The generated copy ships the template's `.prototools`; proto drops its plugins (biome, cog,
    // lefthook) until that config is trusted, and the documented quick-start commands call them.
    const sh = $.env({ ...getEnvVars(), PROTO_TRUSTED_PATHS: projectRoot });
    switch (action.kind) {
        case 'sync':
            await copyTemplate(action.projectRoot, projectRoot);
            return;
        case 'git-init':
            await sh`git init -q`.cwd(projectRoot).quiet();
            return;
        case 'setup':
            // Exercise the public setup command the user runs, not an internal helper.
            await sh`bun run setup --mode=${action.mode}`.cwd(projectRoot).quiet();
            return;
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
            await sh`bun install --frozen-lockfile`.cwd(projectRoot).quiet();
            return;
        case 'format':
            await sh`bun run format`.cwd(projectRoot).quiet();
            return;
        case 'snapshot':
            await sh`git add -A`.cwd(projectRoot).quiet();
            await sh`git -c user.name=ts-base -c user.email=ts-base@example.invalid commit -q -m "chore: snapshot generated baseline"`
                .cwd(projectRoot)
                .quiet();
            return;
        case 'lint':
            await sh`bun run lint`.cwd(projectRoot).quiet();
            return;
        case 'typecheck':
            await sh`bun run typecheck`.cwd(projectRoot).quiet();
            return;
        case 'test':
            await sh`bun run test`.cwd(projectRoot).quiet();
            return;
        case 'build':
            await sh`bun run build`.cwd(projectRoot).quiet();
            return;
        case 'git-status':
            return (await sh`git status --porcelain`.cwd(projectRoot).quiet()).text();
    }
}
