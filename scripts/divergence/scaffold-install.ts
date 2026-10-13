import { mkdir, readdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';
import { getEnvVar } from '../lib/env';
import { logger } from '../lib/logger';

const SCAFFOLDS = [
    { dir: 'src-app', packages: ['config', 'utils'] },
    { dir: 'src-cli', packages: ['utils'] },
    { dir: 'src-monorepo', packages: ['api', 'config', 'db', 'utils'] },
];

interface ScaffoldInstallOptions {
    installDependencies?: boolean;
    install?: (scaffoldRoot: string) => Promise<void>;
}

/** Create @SCOPE/* workspace symlinks and optionally install scaffold dependencies. */
export async function runScaffoldInstall(projectRoot: string, options: ScaffoldInstallOptions = {}): Promise<void> {
    const lane = getEnvVar('TS_BASE_TEST_INTEGRATION');
    if (lane !== undefined && lane !== '0' && lane !== '1') {
        throw new Error(`Invalid TS_BASE_TEST_INTEGRATION=${lane}; expected 0 or 1`);
    }
    const shouldInstall = options.installDependencies ?? lane === '1';

    for (const scaffold of SCAFFOLDS) {
        const scaffoldRoot = `${projectRoot}/${scaffold.dir}`;
        if (shouldInstall) {
            logger.info(`installing ${scaffold.dir} workspace deps…`);
            try {
                if (options.install) {
                    await options.install(scaffoldRoot);
                } else {
                    await $`bun install --silent --frozen-lockfile`.cwd(scaffoldRoot).quiet();
                }
            } catch (error) {
                throw new Error(
                    `Failed to install scaffold dependencies in ${scaffoldRoot}; expected bun install --frozen-lockfile to succeed`,
                    { cause: error },
                );
            }
        }

        // Bun may treat @SCOPE as a literal scope and skip these workspace links.
        const scopeDir = join(projectRoot, scaffold.dir, 'node_modules', '@SCOPE');
        await mkdir(scopeDir, { recursive: true });
        for (const pkg of scaffold.packages) {
            const link = join(scopeDir, pkg);
            const target = join('..', '..', 'packages', pkg);
            let existing: string[] | null = null;
            try {
                existing = await readdir(link);
            } catch {
                // Link doesn't exist or is broken — create it.
            }
            if (existing) continue; // real dir — don't clobber
            try {
                await symlink(target, link);
            } catch {
                // Ignore EEXIST if the link already points to the right place.
            }
        }
    }
}
