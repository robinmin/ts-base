import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyCandidates } from '../../../scripts/agent-convergence/classify';
import { createReview, digestText, renderCopyOutput } from '../../../scripts/agent-convergence/review';

const tmpRoots: string[] = [];

afterEach(async () => {
    await Promise.all(tmpRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function tempRoot(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'ts-base-review-'));
    tmpRoots.push(root);
    return root;
}

describe('review module', () => {
    it('exports createReview', () => {
        expect(createReview).toBeFunction();
    });

    it('redacts sensitive code and never creates code proposed changes', async () => {
        const options = {
            sourceProject: '/source',
            targetRoot: '/target',
            targetMode: 'mono' as const,
            typeFilter: 'code' as const,
            code: { roots: ['src'], maxFileBytes: 262_144, maxCandidates: 500 },
        };
        const candidates = classifyCandidates([
            {
                id: 'code:src:secret.ts',
                type: 'code',
                sourcePath: '/source/src/secret.ts',
                relativeSourcePath: 'src/secret.ts',
                destinationPath: null,
                content: "export const apiKey = 'abcdefghijklmnop';\n",
                sourceDigest: 'a'.repeat(64),
            },
            {
                id: 'code:src:ids.ts',
                type: 'code',
                sourcePath: '/source/src/ids.ts',
                relativeSourcePath: 'src/ids.ts',
                destinationPath: null,
                content: 'export const id = 1;\n',
                sourceDigest: 'b'.repeat(64),
            },
        ]);

        const review = await createReview(options, candidates);
        expect(review.redactions.sensitiveCount).toBe(1);
        expect(review.candidates.map((candidate) => candidate.id)).toEqual(['code:src:ids.ts']);
        expect(review.proposedChanges).toEqual([]);
        expect(review.blocked.map((candidate) => candidate.candidateId)).toEqual(['code:src:ids.ts']);
    });

    it('binds copy evidence to the supplied scan snapshot rather than reading the source again', async () => {
        const target = await tempRoot();
        const snapshot = '# Generic Skill\n\nSnapshot body.\n';
        const candidates = classifyCandidates([
            {
                id: 'skill:.claude:skills:generic:SKILL.md',
                type: 'skill',
                sourcePath: join(target, 'does-not-exist.md'),
                relativeSourcePath: '.claude/skills/generic/SKILL.md',
                destinationPath: join(target, '.claude/skills/generic/SKILL.md'),
                content: snapshot,
            },
        ]);
        const review = await createReview(
            { sourceProject: '/source', targetRoot: target, targetMode: 'cli', typeFilter: 'all' },
            candidates,
            new Map([['skill:.claude:skills:generic:SKILL.md', snapshot]]),
        );
        const candidate = review.candidates[0];

        expect(candidate?.discoveryStrategy).toBe('copy');
        if (candidate?.discoveryStrategy !== 'copy') return;
        expect(candidate.copyEvidence).toEqual({
            sourceDigest: digestText(snapshot),
            outputDigest: digestText(snapshot),
            expectedDestinationDigest: null,
        });
        expect(review.proposedChanges[0]?.action).toBe('create');
    });

    it('records the reviewed destination digest and rendered mode-specific output digest', async () => {
        const target = await tempRoot();
        const commandContent = '# Do Work\n\nMode: cli\n';
        const existing = '# Do Work\n\nPrevious local copy.\n';
        const destination = join(target, '.claude/commands/do-work.md');
        await mkdir(join(destination, '..'), { recursive: true });
        await writeFile(destination, existing);
        const candidates = classifyCandidates([
            {
                id: 'command:.claude:commands:do-work.md',
                type: 'command',
                sourcePath: join(target, 'source-do-work.md'),
                relativeSourcePath: '.claude/commands/do-work.md',
                destinationPath: destination,
                content: commandContent,
            },
        ]);

        const review = await createReview(
            { sourceProject: '/source', targetRoot: target, targetMode: 'cli', typeFilter: 'all' },
            candidates,
            new Map([['command:.claude:commands:do-work.md', commandContent]]),
        );
        const candidate = review.candidates[0];
        if (candidate?.discoveryStrategy !== 'copy') {
            throw new Error('Expected copy candidate');
        }

        expect(candidate.copyEvidence?.expectedDestinationDigest).toBe(digestText(existing));
        expect(candidate.copyEvidence?.outputDigest).toBe(digestText(renderCopyOutput(candidate, commandContent)));
        expect(review.proposedChanges[0]?.action).toBe('update');
    });
});
