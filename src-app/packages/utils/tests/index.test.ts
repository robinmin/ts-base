import { describe, expect, it } from 'bun:test';

describe('utils', () => {
    it('z is re-exported from zod', async () => {
        const { z } = await import('../src/index');
        expect(z.string().parse('hello')).toBe('hello');
    });
});
