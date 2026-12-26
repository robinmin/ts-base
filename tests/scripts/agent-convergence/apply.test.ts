import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyApprovedCandidates } from '../../../scripts/agent-convergence/apply';
import { classifyCandidate, classifyCandidates } from '../../../scripts/agent-convergence/classify';
import { discoverCandidates } from '../../../scripts/agent-convergence/discovery';
import { createReview, digestText, renderCopyOutput } from '../../../scripts/agent-convergence/review';
import type { CapabilityReview, ConvergenceScanOptions, CopyCandidate } from '../../../scripts/agent-convergence/types';

const tmpRoots: string[] = [];

afterEach(async () => {
    await Promise.all(tmpRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function write(path: string, content: string): Promise<void> {
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, content);
}

async function copyFixture(): Promise<{
    source: string;
    target: string;
    options: ConvergenceScanOptions;
    review: CapabilityReview;
}> {
    const root = await mkdtemp(join(tmpdir(), 'ts-base-apply-'));
    tmpRoots.push(root);
    const source = join(root, 'source');
    const target = join(root, 'target');
    await mkdir(source, { recursive: true });
    await mkdir(target, { recursive: true });
    await write(join(source, '.claude/skills/generic/SKILL.md'), '# Generic Skill\n\nReusable.\n');
    await write(join(source, '.claude/commands/do-work.md'), '# Do Work\n\nMode: cli\n');
    const options: ConvergenceScanOptions = {
        sourceProject: source,
        targetRoot: target,
        targetMode: 'cli',
        typeFilter: 'all',
    };
    const raw = await discoverCandidates(options);
    const snapshots = new Map(raw.map((candidate) => [candidate.id, candidate.content]));
    const review = await createReview(options, classifyCandidates(raw), snapshots);
    return { source, target, options, review };
}

function copyCandidate(review: CapabilityReview, id: string): CopyCandidate {
    const found = review.candidates.find((candidate) => candidate.id === id);
    if (found?.discoveryStrategy !== 'copy') {
        throw new Error(`Expected copy candidate ${id}`);
    }
    return found;
}

describe('apply module', () => {
    it('blocks a source outside the reviewed project', async () => {
        const { target, review } = await copyFixture();
        const candidate = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const outsideSource = join(target, 'unrelated.md');
        await write(outsideSource, await readFile(candidate.sourcePath, 'utf8'));
        candidate.sourcePath = outsideSource;

        const result = await applyApprovedCandidates(review, [candidate.id]);
        expect(result.blocked).toEqual([candidate.id]);
        expect(await Bun.file(candidate.destinationPath).exists()).toBe(false);
    });

    it('blocks a directory at the destination and continues with other approvals', async () => {
        const { review } = await copyFixture();
        const skill = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const command = copyCandidate(review, 'command:.claude:commands:do-work.md');
        await mkdir(skill.destinationPath, { recursive: true });

        const result = await applyApprovedCandidates(review, [skill.id, command.id]);
        expect(result.blocked).toEqual([skill.id]);
        expect(result.applied).toEqual([command.id]);
    });

    it('exports applyApprovedCandidates', () => {
        expect(applyApprovedCandidates).toBeFunction();
    });

    it('blocks review-only code before entering the writable apply path', async () => {
        const candidate = classifyCandidate({
            id: 'code:src:ids.ts',
            type: 'code',
            sourcePath: '/source/does-not-exist.ts',
            relativeSourcePath: 'src/ids.ts',
            destinationPath: null,
            content: 'export const id = 1;\n',
            sourceDigest: 'a'.repeat(64),
        });
        const result = await applyApprovedCandidates(
            {
                sourceProject: '/source',
                targetRoot: '/target',
                targetMode: 'mono',
                createdAt: '2026-07-16T00:00:00.000Z',
                candidates: [candidate],
                proposedChanges: [],
                blocked: [],
                redactions: { sensitiveCount: 0 },
            },
            [candidate.id],
        );
        expect(result).toEqual({ applied: [], skipped: [], blocked: [candidate.id] });
    });

    it('writes exactly the reviewed output for approved creates of generic and mode-specific candidates', async () => {
        const { target, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const command = copyCandidate(review, 'command:.claude:commands:do-work.md');

        const result = await applyApprovedCandidates(review, [generic.id, command.id]);

        expect(result.applied.sort()).toEqual([generic.id, command.id].sort());
        expect(result.blocked).toEqual([]);
        const skillFile = join(target, '.claude/skills/generic/SKILL.md');
        const commandFile = join(target, '.claude/commands/do-work.md');
        expect(await readFile(skillFile, 'utf8')).toBe('# Generic Skill\n\nReusable.\n');
        expect(await readFile(commandFile, 'utf8')).toBe(
            renderCopyOutput(command, await Bun.file(command.sourcePath).text()),
        );
        expect(await readFile(commandFile, 'utf8')).toContain('supported-modes: [cli]');
        expect(generic.copyEvidence?.outputDigest).toBe(digestText(await readFile(skillFile, 'utf8')));
    });

    it('writes exactly the reviewed output for an approved update', async () => {
        const { target, options, review } = await copyFixture();
        const skillFile = join(target, '.claude/skills/generic/SKILL.md');
        await write(skillFile, '# Generic Skill\n\nOld local copy.\n');
        const updatedReview = await createReview(options, review.candidates);
        const generic = copyCandidate(updatedReview, 'skill:.claude:skills:generic:SKILL.md');

        const result = await applyApprovedCandidates(updatedReview, [generic.id]);

        expect(result.applied).toEqual([generic.id]);
        expect(await readFile(skillFile, 'utf8')).toBe('# Generic Skill\n\nReusable.\n');
    });

    it('blocks and leaves the destination untouched when the source changed after review', async () => {
        const { source, target, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        await write(join(source, '.claude/skills/generic/SKILL.md'), '# Generic Skill\n\nChanged later.\n');

        const result = await applyApprovedCandidates(review, [generic.id]);

        expect(result.blocked).toEqual([generic.id]);
        expect(result.applied).toEqual([]);
        expect(await Bun.file(join(target, '.claude/skills/generic/SKILL.md')).exists()).toBe(false);
        expect(result.diagnostics?.join('\n')).toContain(generic.id);
        expect(result.diagnostics?.join('\n')).toContain('converge scan');
    });

    it('blocks when the destination changed after review', async () => {
        const { target, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const skillFile = join(target, '.claude/skills/generic/SKILL.md');
        await write(skillFile, '# Local edit\n\nWritten after review.\n');

        const result = await applyApprovedCandidates(review, [generic.id]);

        expect(result.blocked).toEqual([generic.id]);
        expect(await readFile(skillFile, 'utf8')).toBe('# Local edit\n\nWritten after review.\n');
    });

    it('blocks legacy review evidence with a rescan diagnostic', async () => {
        const { target, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        delete generic.copyEvidence;

        const result = await applyApprovedCandidates(review, [generic.id]);

        expect(result.blocked).toEqual([generic.id]);
        expect(await Bun.file(join(target, '.claude/skills/generic/SKILL.md')).exists()).toBe(false);
        expect(result.diagnostics?.join('\n')).toContain('legacy');
        expect(result.diagnostics?.join('\n')).toContain('converge scan');
    });

    it('rejects a different valid skill path when the proposal still names the original', async () => {
        const { target, review } = await copyFixture();
        const skill = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        skill.destinationPath = join(target, '.claude/skills/renamed/SKILL.md');

        const result = await applyApprovedCandidates(review, [skill.id]);
        expect(result.blocked).toEqual([skill.id]);
        expect(await Bun.file(skill.destinationPath).exists()).toBe(false);
    });

    it('blocks a proposal whose canonical destination differs from its reviewed destination', async () => {
        const { target, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const tampered = { ...generic, destinationPath: join(target, '.claude/commands/not-a-skill.md') };
        const tamperedReview: CapabilityReview = {
            ...review,
            candidates: [tampered, ...review.candidates.filter((candidate) => candidate.id !== generic.id)],
        };

        const result = await applyApprovedCandidates(tamperedReview, [tampered.id]);

        expect(result.blocked).toEqual([tampered.id]);
        expect(await Bun.file(tampered.destinationPath).exists()).toBe(false);
    });

    it('keeps independent approvals eligible when one candidate is stale', async () => {
        const { source, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const command = copyCandidate(review, 'command:.claude:commands:do-work.md');
        await write(join(source, '.claude/skills/generic/SKILL.md'), '# Generic Skill\n\nChanged later.\n');

        const result = await applyApprovedCandidates(review, [generic.id, command.id]);

        expect(result.blocked).toEqual([generic.id]);
        expect(result.applied).toEqual([command.id]);
    });

    it('reapplying an already-applied copy is an idempotent skip with unchanged bytes', async () => {
        const { target, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const skillFile = join(target, '.claude/skills/generic/SKILL.md');

        const first = await applyApprovedCandidates(review, [generic.id]);
        const bytesAfterFirst = await readFile(skillFile, 'utf8');
        const second = await applyApprovedCandidates(review, [generic.id]);

        expect(first.applied).toEqual([generic.id]);
        expect(second.applied).toEqual([]);
        expect(second.skipped).toContain(generic.id);
        expect(second.blocked).toEqual([]);
        expect(await readFile(skillFile, 'utf8')).toBe(bytesAfterFirst);
    });

    it('blocks a proposal whose canonical destination string differs from a normalized reviewed path', async () => {
        const { target, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const nonCanonical = {
            ...generic,
            destinationPath: `${target}/.claude/skills/./generic/SKILL.md`,
        };
        const tamperedReview: CapabilityReview = {
            ...review,
            candidates: [nonCanonical, ...review.candidates.filter((candidate) => candidate.id !== generic.id)],
        };

        const result = await applyApprovedCandidates(tamperedReview, [nonCanonical.id]);

        expect(result.blocked).toEqual([nonCanonical.id]);
        expect(result.diagnostics?.join('\n')).toContain('canonical destination differs');
    });

    it('blocks when the reviewed source becomes unreadable', async () => {
        const { source, review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        await rm(join(source, '.claude/skills/generic/SKILL.md'));

        const result = await applyApprovedCandidates(review, [generic.id]);

        expect(result.blocked).toEqual([generic.id]);
        expect(result.diagnostics?.join('\n')).toContain('source snapshot is unreadable');
    });

    it('blocks when live reclassification excludes the target mode', async () => {
        const { options, review, target } = await copyFixture();
        const appReview = {
            ...review,
            targetMode: 'app' as const,
            targetRoot: target,
            sourceProject: options.sourceProject,
        };
        const command = copyCandidate(review, 'command:.claude:commands:do-work.md');
        const source = await Bun.file(command.sourcePath).text();
        const tampered = {
            ...command,
            classification: 'generic' as const,
            copyEvidence: {
                sourceDigest: digestText(source),
                outputDigest: digestText(source),
                expectedDestinationDigest: null,
            },
        };
        const tamperedReview: CapabilityReview = {
            ...appReview,
            candidates: [tampered, ...review.candidates.filter((candidate) => candidate.id !== command.id)],
        };

        const result = await applyApprovedCandidates(tamperedReview, [tampered.id]);

        expect(result.blocked).toEqual([tampered.id]);
        expect(await Bun.file(join(target, '.claude/commands/do-work.md')).exists()).toBe(false);
    });

    it('blocks when the rendered output no longer matches the reviewed proposal', async () => {
        const { review } = await copyFixture();
        const generic = copyCandidate(review, 'skill:.claude:skills:generic:SKILL.md');
        const evidence = generic.copyEvidence;
        if (!evidence) {
            throw new Error('Expected copy evidence');
        }
        const tampered = {
            ...generic,
            copyEvidence: { ...evidence, outputDigest: '0'.repeat(64) },
        };
        const tamperedReview: CapabilityReview = {
            ...review,
            candidates: [tampered, ...review.candidates.filter((candidate) => candidate.id !== generic.id)],
        };

        const result = await applyApprovedCandidates(tamperedReview, [tampered.id]);

        expect(result.blocked).toEqual([tampered.id]);
        expect(result.diagnostics?.join('\n')).toContain('rendered output differs');
    });

    it('leaves unapproved, blocked, and review-only candidates unwritable', async () => {
        const { options, target } = await copyFixture();
        await write(join(options.sourceProject, 'AGENTS.md'), '# Contract\n\nAWS deployment for gobing-ai.\n');
        const raw = await discoverCandidates({ ...options, typeFilter: 'all' });
        const mixed = await createReview(options, classifyCandidates(raw));
        const generic = copyCandidate(mixed, 'skill:.claude:skills:generic:SKILL.md');
        const blocked = mixed.candidates.find((candidate) => candidate.classification === 'project-specific');
        const code = classifyCandidate({
            id: 'code:src:ids.ts',
            type: 'code',
            sourcePath: join(options.sourceProject, 'src/ids.ts'),
            relativeSourcePath: 'src/ids.ts',
            destinationPath: null,
            content: 'export const id = 1;\n',
            sourceDigest: 'a'.repeat(64),
        });
        await write(join(options.sourceProject, 'src/ids.ts'), 'export const id = 1;\n');
        const withCode: CapabilityReview = { ...mixed, candidates: [...mixed.candidates, code] };

        const result = await applyApprovedCandidates(withCode, [generic.id, code.id]);

        expect(result.applied).toEqual([generic.id]);
        expect(result.blocked).toEqual([code.id]);
        expect(blocked).toBeDefined();
        expect(await Bun.file(join(target, '.claude/imported-configs/AGENTS-md.md')).exists()).toBe(false);
        expect(await Bun.file(join(target, 'src/ids.ts')).exists()).toBe(false);
    });
});
