import { describe, expect, it } from 'bun:test';
import { add, getSecureRandomId, greet } from '../src/browser';

describe('browser entry', () => {
    it('re-exports the runtime-agnostic core', () => {
        expect(add(2, 3)).toBe(5);
        expect(greet('Robin')).toBe('Hello, Robin.');
    });

    it('produces a hyphen-separated, base64url-safe id with Web Crypto', () => {
        expect(getSecureRandomId()).toMatch(/^[a-z0-9]+-[A-Za-z0-9_-]+$/);
    });

    it('produces a different id on each call', () => {
        expect(getSecureRandomId()).not.toBe(getSecureRandomId());
    });
});
