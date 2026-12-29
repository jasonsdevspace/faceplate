import { describe, expect, it, vi } from 'vitest';

import { FLOOR, isBelow, oldText } from '../floor.ts';

// Another floor in the file, so the floor the page holds to can only be the one the file names.
vi.mock('../../../kvmd-floor.txt?raw', () => ({ default: '9.1\n' }));

describe('the floor the page holds to', () => {
    it('is read from kvmd-floor.txt', () => {
        expect(FLOOR).toBe('9.1');
        expect(isBelow('9.0')).toBe(true);
        expect(oldText('9.0')).toContain('Faceplate supports kvmd 9.1 or newer.');
    });
});
