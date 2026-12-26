import { wireAgentSkillsSymlink } from './capabilities';
import { BLOCKED_CLASSIFICATIONS, classifyCandidate } from './classify';
import { canonicalDestination, ensureParentDirectory } from './paths';
import { digestText, renderCopyOutput } from './review';
import type { ApplyResult, CapabilityCandidate, CapabilityReview, CopyCandidate } from './types';
import { isCopyCandidate } from './types';

const RESCAN_HINT = 'rerun `converge scan` and re-approve the candidate';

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
        if (candidate.destinationPath !== destination) {
            blockStale(candidate.id, 'canonical destination differs from the reviewed destination');
            continue;
        }

        // Source snapshot must match the reviewed snapshot; reclassify from it so edits
        // between scan and apply cannot bypass the blocklist.
        const content = await Bun.file(candidate.sourcePath)
            .text()
            .catch(() => null);
        if (content === null) {
            blockStale(candidate.id, 'source snapshot is unreadable');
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

        await ensureParentDirectory(destination);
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
