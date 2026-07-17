import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { logger } from '../lib/logger';
import { runSetupDirect } from './setup';

const ALL_MODES = ['app', 'lib', 'cli', 'mono'] as const;

type Mode = (typeof ALL_MODES)[number];

/** Validate user-supplied mode args. Returns validated list or an error string. */
export function validateModes(args: string[]): Mode[] | string {
    if (args.length === 0) return [...ALL_MODES];
    const invalid = args.filter((a) => !(ALL_MODES as readonly string[]).includes(a));
    if (invalid.length > 0) {
        return `unknown mode(s): ${invalid.join(', ')} (expected: ${ALL_MODES.join(', ')})`;
    }
    return args as Mode[];
}

/**
 * Smoke-test each mode in a temp directory. The `runner` receives a mode and a
 * freshly-created temp dir path; it should set up and verify the project.
 * Returns 0 when all modes pass, 1 when any fail.
 */
export async function testEachMode(
    modes: Mode[],
    runner: (mode: Mode, tmpDir: string) => Promise<void>,
): Promise<number> {
    let failed = 0;
    for (const mode of modes) {
        const label = `[${mode}]`;
        const tmp = await mkdtemp(join(tmpdir(), `ts-base-${mode}-`));
        logger.info(`${label} workspace: ${tmp}`);
        try {
            await runner(mode, tmp);
            logger.info(`${label} OK`);
        } catch (err) {
            failed += 1;
            logger.error(`${label} FAILED:`, err instanceof Error ? err.message : err);
        } finally {
            await rm(tmp, { recursive: true, force: true });
        }
    }
    if (failed > 0) {
        logger.error(`\n${failed} mode(s) failed.`);
        return 1;
    }
    logger.info(`\nAll ${modes.length} mode(s) passed.`);
    return 0;
}

/** Assert that ripgrep finds zero matches for `pattern` in `tmp`. Throws on match or search failure. */
export async function assertNoMatches(tmp: string, pattern: string, globs: string[], message: string): Promise<void> {
    const args = ['rg', '-n', pattern, tmp, ...globs.flatMap((glob) => ['-g', glob])];
    const result = await $`${args}`.quiet().nothrow();
    if (result.exitCode === 0) {
        throw new Error(`${message}:\n${result.text()}`);
    }
    if (result.exitCode !== 1) {
        throw new Error(`Search failed while checking generated project: ${result.stderr.toString()}`);
    }
}

/** Wrap a command execution so failures carry the gate label and any shell output. */
export async function runGeneratedGate(label: string, command: () => Promise<unknown>): Promise<void> {
    try {
        await command();
    } catch (error) {
        const output =
            error && typeof error === 'object'
                ? `${'stdout' in error ? String(error.stdout) : ''}${'stderr' in error ? String(error.stderr) : ''}`
                : '';
        throw new Error(`${label} failed${output.trim() ? `:\n${output.trim()}` : ''}`, { cause: error });
    }
}

/** Verify a freshly promoted monorepo through the complete generated-project gate. */
export async function verifyPromotedMonorepo(tmp: string): Promise<void> {
    await assertNoMatches(
        tmp,
        '@SCOPE/',
        ['*.json', '*.ts', '*.tsx', '!node_modules/**', '!.git/**'],
        'Scope rewriting failed: @SCOPE/ placeholder remains',
    );
    await assertNoMatches(
        tmp,
        '(?i)turbo(repo)?',
        ['package.json', '*.ts', '*.json', '!docs/**', '!node_modules/**', '!.git/**'],
        'Turbo reference remains in generated monorepo',
    );
    await runGeneratedGate('frozen install', () => $`bun install --frozen-lockfile`.cwd(tmp).quiet());
    await runGeneratedGate('lint', () => $`bun run lint`.cwd(tmp).quiet());
    await runGeneratedGate('typecheck', () => $`bun run typecheck`.cwd(tmp).quiet());
    await runGeneratedGate('test', () => $`bun run test`.cwd(tmp).quiet());
    await runGeneratedGate('build', () => $`bun run build`.cwd(tmp).quiet());
    const gitStatus = await $`git status --porcelain`.cwd(tmp).quiet();
    if (gitStatus.text().trim() !== '') {
        throw new Error(`Generated monorepo has dirty git status after promotion:\n${gitStatus.text()}`);
    }
}

/** The dual entries `packages/lib/package.json`'s exports map points consumers at. */
const LIB_DIST_ARTIFACTS = ['index.js', 'index.d.ts', 'browser.js', 'browser.d.ts'];
const LIB_COVERAGE_CONFIG = 'packages/lib/bunfig.toml';

interface LibCoverageConfig {
    test?: {
        coverageThreshold?: {
            lines?: number;
            functions?: number;
        };
    };
}

/** Verify a freshly promoted lib project's publishable artifact. */
export async function verifyPromotedLib(tmp: string): Promise<void> {
    const coverageFile = Bun.file(`${tmp}/${LIB_COVERAGE_CONFIG}`);
    if (!(await coverageFile.exists())) {
        throw new Error(`lib package has no ${LIB_COVERAGE_CONFIG} — workspace tests would skip coverage thresholds`);
    }
    let coverageConfig: LibCoverageConfig;
    try {
        coverageConfig = Bun.TOML.parse(await coverageFile.text()) as LibCoverageConfig;
    } catch (error) {
        throw new Error(`lib package has invalid ${LIB_COVERAGE_CONFIG}`, { cause: error });
    }
    const thresholds = coverageConfig.test?.coverageThreshold;
    if (thresholds?.lines !== 0.9 || thresholds.functions !== 0.9) {
        throw new Error(`${LIB_COVERAGE_CONFIG} must enforce 0.9 line and function coverage thresholds`);
    }

    await runGeneratedGate('build', () => $`bun run build`.cwd(tmp).quiet());

    // The root build/smoke:dist proxy through `bun run --if-present --filter './packages/*'`,
    // which exits 0 when the filter matches nothing. Assert the emit landed so a mis-wired
    // filter fails here instead of passing vacuously and shipping an empty package.
    for (const artifact of LIB_DIST_ARTIFACTS) {
        if (!(await Bun.file(`${tmp}/packages/lib/dist/${artifact}`).exists())) {
            throw new Error(`lib build emitted no packages/lib/dist/${artifact} — is the workspace filter wired?`);
        }
    }

    // dist/ is what consumers import, not src/ — this is the only gate that catches an emit
    // whose ESM specifiers Node cannot resolve.
    await runGeneratedGate('smoke:dist', () => $`bun run smoke:dist`.cwd(tmp).quiet());
}

/**
 * Create the real smoke-test runner that rsyncs the repo, runs setup, installs,
 * and checks. Exported so tests can verify the shell commands are formed correctly.
 */
export function createRealRunner(projectRoot: string): (mode: Mode, tmp: string) => Promise<void> {
    return async (mode, tmp) => {
        await $`rsync -a --exclude node_modules --exclude .git --exclude .coverage --exclude dist ${projectRoot}/ ${tmp}/`.quiet();
        await $`git init -q`.cwd(tmp).quiet();
        await runSetupDirect(mode, { noDb: false, noConfig: false }, tmp);
        // Scope replacement can change import sort order. Normalize only after
        // dependencies are available, then snapshot the generated baseline.
        await runGeneratedGate('bootstrap frozen install', () => $`bun install --frozen-lockfile`.cwd(tmp).quiet());
        await runGeneratedGate('post-scope format', () => $`bun run format`.cwd(tmp).quiet());
        await $`git add -A`.cwd(tmp).quiet();
        await $`git -c user.name=ts-base -c user.email=ts-base@example.invalid commit -q -m "chore: snapshot generated baseline"`
            .cwd(tmp)
            .quiet();
        if (mode === 'mono') {
            await verifyPromotedMonorepo(tmp);
            return;
        }
        await $`bun run lint`.cwd(tmp).quiet();
        await $`bun run typecheck`.cwd(tmp).quiet();
        await $`bun run test`.cwd(tmp).quiet();
        if (mode === 'lib') {
            await verifyPromotedLib(tmp);
        } else if (mode === 'cli' || mode === 'app') {
            await $`bun run build`.cwd(tmp).quiet();
        }
        const gitStatus = await $`git status --porcelain`.cwd(tmp).quiet();
        if (gitStatus.text().trim() !== '') {
            throw new Error(`Generated ${mode} project is dirty after verification:\n${gitStatus.text()}`);
        }
    };
}

/** Smoke test: copy repo to tmpdir, run setup + install + check for each mode. */
export async function runTestSetup(
    args: string[],
    projectRoot: string,
    _runner?: (mode: Mode, tmp: string) => Promise<void>,
): Promise<number> {
    const validated = validateModes(args);
    if (typeof validated === 'string') {
        logger.error(`test-setup: ${validated}`);
        return 1;
    }
    const runner = _runner ?? createRealRunner(projectRoot);
    return testEachMode(validated, runner);
}
