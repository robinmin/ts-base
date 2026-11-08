import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SQL } from 'bun';
import { close, createUser, findUserByEmail } from '../src/db.example';

const previousDatabaseUrl = process.env.DATABASE_URL;
let tempRoot: string;

beforeAll(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'ts-base-db-example-'));
    process.env.DATABASE_URL = `sqlite://${join(tempRoot, 'users.sqlite')}`;

    const database = new SQL(process.env.DATABASE_URL);
    await database`
        CREATE TABLE users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL UNIQUE
        )
    `;
    await database.close();
});

afterAll(async () => {
    await close();
    if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
    } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
    }
    await rm(tempRoot, { recursive: true, force: true });
});

describe('db.example', () => {
    it('creates and finds users through the real SQL client', async () => {
        await expect(createUser('robin@example.com')).resolves.toMatchObject({ id: 1, email: 'robin@example.com' });
        await expect(findUserByEmail('robin@example.com')).resolves.toEqual({ id: 1, email: 'robin@example.com' });
        await expect(findUserByEmail('missing@example.com')).resolves.toBeUndefined();
    });

    it('enforces the unique-email constraint', async () => {
        await createUser('duplicate@example.com');
        await expect(createUser('duplicate@example.com')).rejects.toThrow();
    });
});
