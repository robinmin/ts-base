import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { $ } from 'bun';

function probeError(message: string): never {
    throw new Error(message);
}

interface LibPackage {
    name: string;
    exports?: Record<string, unknown>;
}

interface ServerAppModule {
    createApp: () => { fetch: (request: Request) => Response | Promise<Response> };
}

interface OrpcClientModule {
    createOrpcClient: (deps?: { url?: string; timeout?: number }) => {
        list: (input: { limit: number }) => Promise<unknown>;
    };
}

interface ContractModule {
    PlanetSchema: { array: () => { safeParse: (value: unknown) => { success: boolean; error?: { issues: unknown } } } };
}

interface ViteConfigShape {
    plugins?: unknown[];
    server?: { proxy?: Record<string, unknown> };
}

interface ViteModule {
    createServer: (config: Record<string, unknown>) => Promise<{
        listen: () => Promise<unknown>;
        close: () => Promise<void>;
        httpServer?: { address?: () => { port?: number } | string | null };
    }>;
}

/** Options for the monorepo Vite-proxy probe. */
export interface ProxyProbeOptions {
    /** Normalized proxy target, or null to load the config without its `/rpc` proxy. */
    proxyTarget?: string | null;
    observe?: (resources: { apiPort: number; webPort: number }) => void;
}

/**
 * Pack the generated library into a tarball, install it into a disposable NodeNext consumer and
 * verify both exports by name with `tsc --noEmit` and system Node; a broken declaration specifier
 * fixture must fail the same typecheck.
 */
export async function verifyPackedLibConsumer(projectRoot: string): Promise<void> {
    const libDir = join(projectRoot, 'packages', 'lib');
    const pkgPath = join(libDir, 'package.json');
    if (!(await Bun.file(pkgPath).exists())) probeError('missing packages/lib/package.json');
    const pkg = (await Bun.file(pkgPath).json()) as LibPackage;
    if (!pkg.exports?.['.'] || !pkg.exports?.['./browser']) probeError('packed library must export . and ./browser');
    const tscBin = join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    if (!(await Bun.file(tscBin).exists())) probeError('generated workspace has no installed TypeScript');

    const work = await mkdtemp(join(tmpdir(), 'ts-base-lib-consumer-'));
    try {
        const packDir = join(work, 'pack');
        const consumerDir = join(work, 'consumer');
        const brokenDir = join(work, 'broken');
        await mkdir(packDir);
        await mkdir(consumerDir);

        const pack = await $`bun pm pack --destination ${packDir}`.cwd(libDir).quiet().nothrow();
        if (pack.exitCode !== 0) probeError(`bun pm pack failed: ${pack.stderr.toString()}`);
        const tarball = (await readdir(packDir)).find((name) => name.endsWith('.tgz'));
        if (!tarball) probeError('bun pm pack produced no tarball');

        const installedDir = join(consumerDir, 'node_modules', pkg.name);
        await mkdir(installedDir, { recursive: true });
        const extract = await $`tar -xzf ${join(packDir, tarball)} -C ${installedDir} --strip-components=1`
            .quiet()
            .nothrow();
        if (extract.exitCode !== 0) probeError(`tar extract failed: ${extract.stderr.toString()}`);

        await writeFile(
            join(consumerDir, 'package.json'),
            `${JSON.stringify({ name: 'lib-consumer', private: true, type: 'module' }, null, 2)}\n`,
        );
        await writeFile(
            join(consumerDir, 'tsconfig.json'),
            `${JSON.stringify(
                {
                    compilerOptions: {
                        target: 'ESNext',
                        module: 'NodeNext',
                        moduleResolution: 'NodeNext',
                        strict: true,
                        noEmit: true,
                        skipLibCheck: false,
                    },
                    include: ['consumer.mts'],
                },
                null,
                2,
            )}\n`,
        );
        await writeFile(
            join(consumerDir, 'consumer.mts'),
            [
                `import { add, getRandomId, greet } from '${pkg.name}';`,
                `import type { CoreOptions, Prettify } from '${pkg.name}';`,
                `import { add as addBrowser, getRandomId as browserId, greet as greetBrowser } from '${pkg.name}/browser';`,
                `import type { CoreOptions as BrowserCoreOptions } from '${pkg.name}/browser';`,
                'const core: CoreOptions = {};',
                'const browserCore: BrowserCoreOptions = {};',
                "const shape: Prettify<{ a: string }> = { a: 'ok' };",
                'export const values = [add(1, 2), addBrowser(3, 4), getRandomId, browserId, greet, greetBrowser, core, browserCore, shape];',
                '',
            ].join('\n'),
        );
        await writeFile(
            join(consumerDir, 'consumer.mjs'),
            [
                `import { add, getRandomId, greet } from '${pkg.name}';`,
                `import { add as addBrowser, getRandomId as browserId, greet as greetBrowser } from '${pkg.name}/browser';`,
                'const nodeValues = [add(2, 3), getRandomId(), greet("node")];',
                'const browserValues = [addBrowser(4, 5), browserId(), greetBrowser("browser")];',
                "if (nodeValues[0] !== 5 || browserValues[0] !== 9 || typeof nodeValues[1] !== 'string' || typeof browserValues[1] !== 'string') process.exit(1);",
                "if (typeof nodeValues[2] !== 'string' || typeof browserValues[2] !== 'string') process.exit(1);",
                '',
            ].join('\n'),
        );

        const typecheck = await $`node ${tscBin} --noEmit -p ${join(consumerDir, 'tsconfig.json')}`
            .cwd(consumerDir)
            .quiet()
            .nothrow();
        if (typecheck.exitCode !== 0) {
            probeError(
                `NodeNext consumer typecheck failed:\n${typecheck.stdout.toString()}${typecheck.stderr.toString()}`,
            );
        }
        const runNode = await $`node ${join(consumerDir, 'consumer.mjs')}`.cwd(consumerDir).quiet().nothrow();
        if (runNode.exitCode !== 0) {
            probeError(
                `system Node rejected the packed package:\n${runNode.stdout.toString()}${runNode.stderr.toString()}`,
            );
        }

        await cp(consumerDir, brokenDir, { recursive: true });
        const declarationPath = join(brokenDir, 'node_modules', pkg.name, 'dist', 'index.d.ts');
        const declaration = await readFile(declarationPath, 'utf-8');
        const broken = declaration.replace(
            /from ['"]\.\/([^'"]+?)['"]/,
            (_match, name: string) => `from './${name}-missing.js'`,
        );
        if (broken === declaration) probeError('broken declaration fixture must rewrite a relative specifier');
        await writeFile(declarationPath, broken);
        const badTypecheck = await $`node ${tscBin} --noEmit -p ${join(brokenDir, 'tsconfig.json')}`
            .cwd(brokenDir)
            .quiet()
            .nothrow();
        if (badTypecheck.exitCode === 0) probeError('broken declaration specifier unexpectedly typechecked');
    } finally {
        await rm(work, { recursive: true, force: true });
    }
}

/**
 * Load the generated web Vite config, assert its default `/rpc` target, then route `/rpc/list`
 * through a live Vite dev server to an ephemeral loopback Bun API using the generated web oRPC
 * client. Both listeners close on success and failure.
 */
export async function verifyMonorepoRpcProxy(projectRoot: string, options: ProxyProbeOptions = {}): Promise<void> {
    const webDir = join(projectRoot, 'apps', 'web');
    const configPath = join(webDir, 'vite.config.ts');
    if (!(await Bun.file(configPath).exists())) probeError('missing apps/web/vite.config.ts');
    const configModule = (await import(pathToFileURL(configPath).href)) as { default?: ViteConfigShape };
    const config = configModule.default;
    if (!config) throw new Error('missing generated web Vite config default export');
    const defaultProxy = config?.server?.proxy ?? {};
    if (defaultProxy['/rpc'] !== 'http://localhost:3000')
        probeError('default /rpc proxy target must be http://localhost:3000');

    let apiServer: ReturnType<typeof Bun.serve> | undefined;
    let webServer: Awaited<ReturnType<ViteModule['createServer']>> | undefined;
    try {
        const appUrl = pathToFileURL(join(projectRoot, 'apps', 'server', 'src', 'app.ts')).href;
        const { createApp } = (await import(appUrl)) as ServerAppModule;
        apiServer = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: createApp().fetch });
        const boundPort = apiServer.port;
        if (typeof boundPort !== 'number') throw new Error('Bun API exposed no listening port');
        const apiPort = boundPort;
        const apiOrigin = `http://127.0.0.1:${apiPort}`;

        const viteEntry = Bun.resolveSync('vite', join(webDir, 'src'));
        const viteModule = (await import(pathToFileURL(viteEntry).href)) as ViteModule;
        if (typeof viteModule.createServer !== 'function') probeError('could not load Vite createServer');
        const proxy = options.proxyTarget === null ? {} : { '/rpc': options.proxyTarget ?? apiOrigin };
        webServer = await viteModule.createServer({
            configFile: false,
            root: webDir,
            logLevel: 'silent',
            plugins: config.plugins,
            server: {
                ...(config.server as Record<string, unknown>),
                host: '127.0.0.1',
                port: 0,
                strictPort: false,
                proxy,
            },
        });
        await webServer.listen();
        const address = webServer.httpServer?.address?.();
        const webPort = typeof address === 'object' && address ? address.port : undefined;
        if (typeof webPort !== 'number') throw new Error('Vite dev server exposed no listening port');
        options.observe?.({ apiPort, webPort });

        const clientUrl = pathToFileURL(join(webDir, 'src', 'orpc.ts')).href;
        const { createOrpcClient } = (await import(clientUrl)) as OrpcClientModule;
        const client = createOrpcClient({ url: `http://127.0.0.1:${webPort}/rpc`, timeout: 5000 });
        const planets = await client.list({ limit: 10 });

        const contractUrl = pathToFileURL(join(projectRoot, 'packages', 'api', 'src', 'contracts', 'planet.ts')).href;
        const { PlanetSchema } = (await import(contractUrl)) as ContractModule;
        const parsed = PlanetSchema.array().safeParse(planets);
        if (!parsed.success)
            probeError(`proxied oRPC response failed PlanetSchema validation: ${JSON.stringify(parsed.error?.issues)}`);
    } finally {
        if (webServer) await webServer.close().catch(() => {});
        if (apiServer) apiServer.stop(true);
    }
}
