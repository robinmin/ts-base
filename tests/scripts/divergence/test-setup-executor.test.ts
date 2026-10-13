import { describe, expect, it } from 'bun:test';
import { getEnvVar } from '../../../scripts/lib/env';

if (getEnvVar('TS_BASE_TEST_INTEGRATION') === '1') {
    describe('generated-project shell executor', () => {
        it('loads only in the explicit integration lane', async () => {
            const module = await import('../../../scripts/divergence/test-setup-executor');
            expect(typeof module.executeGeneratedProjectAction).toBe('function');
        });
    });
}
