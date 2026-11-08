/** Minimal structured-output utility. */
const encoder = new TextEncoder();

/** Structured output helpers for standard output and error streams. */
export const logger = {
    info(...args: unknown[]): void {
        const line = `${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`;
        Bun.write(Bun.stdout, encoder.encode(line));
    },
    error(...args: unknown[]): void {
        const line = `${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`;
        Bun.write(Bun.stderr, encoder.encode(line));
    },
    /** Write without trailing newline. */
    out(text: string): void {
        Bun.write(Bun.stdout, encoder.encode(text));
    },
};
