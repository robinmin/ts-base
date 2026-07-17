import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { logger } from '../lib/logger';
import { runSetupDirect } from './setup';

const ALL_MODES = ['app', 'lib', 'cli', 'mono'] as const;

type Mode = (typeof ALL_MODES)[number];

/** One deterministic operation in the generated-project verification plan. */
export type GeneratedProjectAction =
    | { kind: 'sync'; projectRoot: string }
    | { kind: 'setup'; mode: Mode }
    | {
          kind:
              | 'git-init'
              | 'assert-scope-rewritten'
              | 'assert-no-turbo'
              | 'install'
              | 'format'
              | 'snapshot'
              | 'lint'
              | 'typecheck'
              | 'test'
              | 'build'
              | 'git-status';
      };

/** Executes a generated-project action, allowing hermetic plan tests to inject a recorder. */
export type GeneratedProjectExecutor = (
    action: GeneratedProjectAction,
    projectRoot: string,
) => Promise<string | undefined>;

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

async function executeGeneratedProjectAction(
    action: GeneratedProjectAction,
    projectRoot: string,
    executor?: GeneratedProjectExecutor,
): Promise<string | undefined> {
    if (executor) return executor(action, projectRoot);
    const { executeGeneratedProjectAction } = await import('./test-setup-executor');
    return executeGeneratedProjectAction(action, projectRoot, assertNoMatches, runSetupDirect);
}

/** Verify a freshly promoted monorepo through the complete generated-project gate. */
export async function verifyPromotedMonorepo(tmp: string, executor?: GeneratedProjectExecutor): Promise<void> {
    await executeGeneratedProjectAction({ kind: 'assert-scope-rewritten' }, tmp, executor);
    await executeGeneratedProjectAction({ kind: 'assert-no-turbo' }, tmp, executor);
    await runGeneratedGate('frozen install', () => executeGeneratedProjectAction({ kind: 'install' }, tmp, executor));
    await runGeneratedGate('lint', () => executeGeneratedProjectAction({ kind: 'lint' }, tmp, executor));
    await runGeneratedGate('typecheck', () => executeGeneratedProjectAction({ kind: 'typecheck' }, tmp, executor));
    await runGeneratedGate('test', () => executeGeneratedProjectAction({ kind: 'test' }, tmp, executor));
    await runGeneratedGate('build', () => executeGeneratedProjectAction({ kind: 'build' }, tmp, executor));
    const gitStatus = await executeGeneratedProjectAction({ kind: 'git-status' }, tmp, executor);
    if (String(gitStatus ?? '').trim() !== '') {
        throw new Error(`Generated monorepo has dirty git status after promotion:\n${gitStatus}`);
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
export function createRealRunner(
    projectRoot: string,
    executor?: GeneratedProjectExecutor,
): (mode: Mode, tmp: string) => Promise<void> {
    return async (mode, tmp) => {
        await executeGeneratedProjectAction({ kind: 'sync', projectRoot }, tmp, executor);
        await executeGeneratedProjectAction({ kind: 'git-init' }, tmp, executor);
        await executeGeneratedProjectAction({ kind: 'setup', mode }, tmp, executor);
        // Scope replacement can change import sort order. Normalize only after
        // dependencies are available, then snapshot the generated baseline.
        await runGeneratedGate('bootstrap frozen install', () =>
            executeGeneratedProjectAction({ kind: 'install' }, tmp, executor),
        );
        await runGeneratedGate('post-scope format', () =>
            executeGeneratedProjectAction({ kind: 'format' }, tmp, executor),
        );
        await executeGeneratedProjectAction({ kind: 'snapshot' }, tmp, executor);
        if (mode === 'mono') {
            await verifyPromotedMonorepo(tmp, executor);
            return;
        }
        await runGeneratedGate('lint', () => executeGeneratedProjectAction({ kind: 'lint' }, tmp, executor));
        await runGeneratedGate('typecheck', () => executeGeneratedProjectAction({ kind: 'typecheck' }, tmp, executor));
        await runGeneratedGate('test', () => executeGeneratedProjectAction({ kind: 'test' }, tmp, executor));
        if (mode === 'lib') {
            await verifyPromotedLib(tmp);
        } else if (mode === 'cli' || mode === 'app') {
            await runGeneratedGate('build', () => executeGeneratedProjectAction({ kind: 'build' }, tmp, executor));
        }
        const gitStatus = await executeGeneratedProjectAction({ kind: 'git-status' }, tmp, executor);
        if (String(gitStatus ?? '').trim() !== '') {
            throw new Error(`Generated ${mode} project is dirty after verification:\n${gitStatus}`);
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
