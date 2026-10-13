import { describe, expect, it } from 'bun:test';
import { resolveInside } from '../../../scripts/agent-convergence/paths';

describe('paths module', () => {
    it('exports resolveInside', () => {
        expect(resolveInside).toBeFunction();
    });
});
