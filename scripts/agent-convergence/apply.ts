import { lstatSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { wireAgentSkillsSymlink } from './capabilities';
import { BLOCKED_CLASSIFICATIONS, classifyCandidate } from './classify';
import { canonicalDestination, ensureParentDirectory, isSymlinkInside } from './paths';
import { digestText, renderCopyOutput } from './review';
import type { ApplyResult, CapabilityCandidate, CapabilityReview, CopyCandidate } from './types';
import { isCopyCandidate } from './types';

const RESCAN_HINT = 'rerun `converge scan` and re-approve the candidate';

function isRegularDestination(root: string, destination: string): boolean {
    const targetRoot = resolve(root);
    try {
        for (let path = destination; path !== targetRoot; path = dirname(path)) {
            const entry = lstatSync(path, { throwIfNoEntry: false });
            if (entry && !(path === destination ? entry.isFile() : entry.isDirectory())) return false;
        }
        return true;
    } catch {
        return false;
    }
}

async function readReviewedSource(root: string, path: string): Promise<string | null> {
    try {
        return (await isSymlinkInside(root, path)) ? await Bun.file(path).text() : null;
    } catch {
        return null;
    }
}

function canApply(candidate: CapabilityCandidate, review: CapabilityReview): candidate is CopyCandidate {
    if (!isCopyCandidate(candidate)) {
        return false;
    }
    if (BLOCKED_CLASSIFICATIONS.has(candidate.classification)) {
        return false;
    }
    if (candidate.classification === 'mode-specific' && !candidate.supportedModes.includes(review.targetMode)) {
        return false;
    }
    return true;
}

/**
 * Apply only explicitly approved candidates to the target project. The verified source snapshot,
 * rendered output and reviewed destination state are bound through `copyEvidence` before any
 * write; a stale or legacy proposal is blocked and its destination left untouched.
 */
export async function applyApprovedCandidates(review: CapabilityReview, approvedIds: string[]): Promise<ApplyResult> {
    const approved = new Set(approvedIds);
    const reviewedDestinations = new Map(
        review.proposedChanges.map((change) => [change.candidateId, change.destinationPath]),
    );
    const result: ApplyResult = { applied: [], skipped: [], blocked: [] };
    const diagnostics: string[] = [];

    function blockStale(candidateId: string, reason: string): void {
        result.blocked.push(candidateId);
        diagnostics.push(`Candidate ${candidateId} blocked as stale: ${reason}; ${RESCAN_HINT}.`);
    }

    for (const candidate of review.candidates) {
        if (!approved.has(candidate.id)) {
            result.skipped.push(candidate.id);
            continue;
        }
        if (!canApply(candidate, review)) {
            result.blocked.push(candidate.id);
            continue;
        }

        const evidence = candidate.copyEvidence;
        if (!evidence) {
            blockStale(candidate.id, 'copy evidence is missing (legacy review artifact)');
            continue;
        }

        let destination: string;
        try {
            destination = canonicalDestination(review.targetRoot, candidate.type, candidate.destinationPath);
        } catch {
            blockStale(candidate.id, 'canonical destination is invalid for this candidate type');
            continue;
        }
        if (candidate.destinationPath !== destination || reviewedDestinations.get(candidate.id) !== destination) {
            blockStale(candidate.id, 'canonical destination differs from the reviewed destination');
            continue;
        }

        // Source snapshot must match the reviewed snapshot; reclassify from it so edits
        // between scan and apply cannot bypass the blocklist.
        const content = await readReviewedSource(review.sourceProject, candidate.sourcePath);
        if (content === null) {
            blockStale(candidate.id, 'source snapshot is unreadable or outside the source project');
            continue;
        }
        if (digestText(content) !== evidence.sourceDigest) {
            blockStale(candidate.id, 'source content changed since review');
            continue;
        }
        const liveCandidate = classifyCandidate({
            id: candidate.id,
            type: candidate.type,
            sourcePath: candidate.sourcePath,
            relativeSourcePath: candidate.relativeSourcePath,
            destinationPath: candidate.destinationPath,
            content,
        });
        if (!canApply(liveCandidate, review)) {
            result.blocked.push(candidate.id);
            continue;
        }

        const output = renderCopyOutput(candidate, content);
        if (digestText(output) !== evidence.outputDigest) {
            blockStale(candidate.id, 'rendered output differs from the reviewed proposal');
            continue;
        }

        if (!isRegularDestination(review.targetRoot, destination)) {
            blockStale(candidate.id, 'destination is not a regular project file');
            continue;
        }
        const destinationFile = Bun.file(destination);
        const existing = (await destinationFile.exists()) ? await destinationFile.text() : null;
        if (existing === output) {
            // Already-applied proposal: the verified source and output match and bytes stay unchanged.
            result.skipped.push(candidate.id);
            continue;
        }
        const existingDigest = existing === null ? null : digestText(existing);
        if (existingDigest !== evidence.expectedDestinationDigest) {
            blockStale(candidate.id, 'destination content changed since review');
            continue;
        }

        await ensureParentDirectory(destination);
        if (!isRegularDestination(review.targetRoot, destination)) {
            blockStale(candidate.id, 'destination is no longer a regular project file');
            continue;
        }
        // Recheck destination identity immediately before publishing.
        const recheck = (await destinationFile.exists()) ? await destinationFile.text() : null;
        if (recheck === output) {
            result.skipped.push(candidate.id);
            continue;
        }
        const recheckDigest = recheck === null ? null : digestText(recheck);
        if (recheckDigest !== evidence.expectedDestinationDigest) {
            blockStale(candidate.id, 'destination changed before the write');
            continue;
        }

        await Bun.write(destination, output);
        result.applied.push(candidate.id);
    }

    if (result.applied.length > 0) {
        await wireAgentSkillsSymlink(review.targetRoot);
    }
    if (diagnostics.length > 0) {
        result.diagnostics = diagnostics;
    }

    return result;
}
