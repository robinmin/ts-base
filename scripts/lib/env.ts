/**
 * Vendored env gateway for repo scripts (env-var-hygiene funnel).
 *
 * WHY this copy exists: scripts/ has no node_modules gateway to import —
 * this mirrors the canonical gateway semantics (`@gobing-ai/ts-utils` dist/env,
 * ts-libs; also vendored as plugins/sp/lib/env.ts in the sp plugin) so repo
 * scripts never touch `process.env` directly. It is the one exempt file in
 * `.spur/rules/boundary/env-var-hygiene.yaml`. Keep in sync with upstream.
 */

/**
 * Read one environment variable. Only an unset variable yields `fallback`;
 * an empty string is a set value and is returned as-is.
 */
export function getEnvVar(name: string, fallback?: string): string | undefined {
    const raw = process.env[name];
    return raw === undefined ? fallback : raw;
}

/**
 * Read the live environment as a record. The returned object IS `process.env`
 * (not a copy): whole-record operations see later mutations, which child-spawn
 * composition relies on. For single variables prefer {@link getEnvVar}.
 */
export function getEnvVars(): Record<string, string | undefined> {
    return process.env;
}

/**
 * Set one environment variable through the gateway. Passing `undefined` removes
 * the key, so the save/restore idiom (`const prev = getEnvVar(k); …
 * setEnvVar(k, prev)`) restores absence exactly.
 */
export function setEnvVar(name: string, value: string | undefined): void {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
}

/** Remove one environment variable; a no-op when the key is absent. */
export function removeEnvVar(name: string): void {
    delete process.env[name];
}
