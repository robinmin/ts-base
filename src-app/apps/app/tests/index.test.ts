import { describe, expect, it } from 'bun:test';
import { handleRequest } from '../src/handler';

describe('handleRequest', () => {
    it('returns 200 with json content-type on /health', () => {
        const res = handleRequest(new Request('http://localhost:3000/health'));
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toBe('application/json');
    });

    it('health response has ok status, timestamp, and uptime', async () => {
        const res = handleRequest(new Request('http://localhost:3000/health'));
        const data = (await res.json()) as { status: string; timestamp: string; uptime: number };
        expect(data.status).toBe('ok');
        expect(data.timestamp).toBeString();
        expect(typeof data.uptime).toBe('number');
    });

    it('health endpoint ignores query string', () => {
        const res = handleRequest(new Request('http://localhost:3000/health?foo=bar'));
        expect(res.status).toBe(200);
    });

    it('returns 404 on unknown path', () => {
        const res = handleRequest(new Request('http://localhost:3000/nonexistent'));
        expect(res.status).toBe(404);
    });

    it('returns 404 on root path', () => {
        const res = handleRequest(new Request('http://localhost:3000/'));
        expect(res.status).toBe(404);
    });

    it('returns 404 on nested path', () => {
        const res = handleRequest(new Request('http://localhost:3000/api/v1/users'));
        expect(res.status).toBe(404);
    });

    it('returns 404 on case-mismatched /HEALTH', () => {
        const res = handleRequest(new Request('http://localhost:3000/HEALTH'));
        expect(res.status).toBe(404);
    });

    it('404 response has no body', async () => {
        const res = handleRequest(new Request('http://localhost:3000/missing'));
        expect(res.status).toBe(404);
        expect(await res.text()).toBe('');
    });
});
