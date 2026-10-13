import { afterEach, describe, expect, it } from 'bun:test';
import { getEnvVar, getEnvVars, removeEnvVar, setEnvVar } from '../../../scripts/lib/env';

const SCRATCH = 'TS_BASE_ENV_GATEWAY_TEST_VAR';

afterEach(() => {
    removeEnvVar(SCRATCH);
});

describe('env gateway', () => {
    it('getEnvVar returns the value only when set; unset yields the fallback', () => {
        removeEnvVar(SCRATCH);
        expect(getEnvVar(SCRATCH, 'fallback')).toBe('fallback');
        setEnvVar(SCRATCH, '');
        expect(getEnvVar(SCRATCH, 'fallback')).toBe('');
        setEnvVar(SCRATCH, 'value');
        expect(getEnvVar(SCRATCH, 'fallback')).toBe('value');
    });

    it('setEnvVar(undefined) removes the key so save/restore restores absence', () => {
        setEnvVar(SCRATCH, 'value');
        setEnvVar(SCRATCH, undefined);
        expect(getEnvVar(SCRATCH)).toBeUndefined();
    });

    it('getEnvVars returns the live record — later set/remove mutations are visible', () => {
        const record = getEnvVars();
        setEnvVar(SCRATCH, 'value');
        expect(record[SCRATCH]).toBe('value');
        setEnvVar(SCRATCH, undefined);
        expect(record[SCRATCH]).toBeUndefined();
    });
});
