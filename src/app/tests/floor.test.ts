import { describe, expect, it } from 'vitest';

import { isBelow } from '../floor.ts';

describe('a kvmd version held to the floor', () => {
    it.each([
        ['4.99', true],
        ['4.247', true],
        ['3.999', true],
        ['4', true],
        ['4.0099', true],
        ['04.99', true],
        ['4.248', false],
        ['4.248.0', false],
        ['4.0248', false],
        ['4.248.1', false],
        ['4.249', false],
        ['4.1000', false],
        ['5.0', false],
        ['44.1', false],
        ['4.248-dev', false],
        ['4.x', false],
        ['v4.200', false],
        [' 4.200', false],
        ['4..200', false],
        ['4.200.', false],
        ['', false],
        [undefined, false],
    ])('%j is below 4.248: %s', (version, below) => {
        expect(isBelow(version, '4.248')).toBe(below);
    });
});
