// @vitest-environment node

import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import { describeFinding, findingsInFile, findingsInJson, readRealValues } from './real-values.mjs';
import { repositoryFiles } from './repository.mjs';

/*
 * No recorded answer holds one of the test devices' real values. The list is read from outside the
 * repository and runs only here, by `npm run test:real-values`. A failure names a file, a place in
 * it and an entry's number in the list, never a value, and every check compares a list of findings
 * with an empty one, since Vitest prints both sides of a failed match.
 */

const REPOSITORY = fileURLToPath(new URL('..', import.meta.url));

/** The list, or the reason it could not be read, which names where to set it. */
const read = (): { values: string[]; problem: string } => {
    try {
        return { values: readRealValues(process.env, REPOSITORY), problem: '' };
    } catch (error) {
        return { values: [], problem: error instanceof Error ? error.message : 'unreadable' };
    }
};
const { values, problem } = read();

/** Every file of the stand-in's, by its path from the repository's top, with its text. */
const standInFiles = repositoryFiles(import.meta.url, (path) => path.startsWith('src/stand-in/'));

describe('the real values', () => {
    it('are listed', () => {
        expect(problem, problem).toBe('');
        expect(values.length).toBeGreaterThan(0);
    });

    it('appear in no key or string of either profile, events included', () => {
        expect(
            [
                ...findingsInJson(v2, values, 'src/stand-in/profiles/v2.json'),
                ...findingsInJson(v4plus, values, 'src/stand-in/profiles/v4plus.json'),
            ].map(describeFinding)
        ).toEqual([]);
    });

    it('appear in no file of the stand-in', () => {
        expect(standInFiles.size).toBeGreaterThan(0);
        expect(
            [...standInFiles]
                .flatMap(([path, text]) => findingsInFile(text, values, path))
                .map(describeFinding)
        ).toEqual([]);
    });

    it('are each found when planted in a copy of a profile', () => {
        const missed = values.flatMap((value, at) => {
            const profile = structuredClone(v4plus);
            profile.http['/api/info'].body.result.meta.server.host = value;
            const found = findingsInJson(profile, values, 'a copy of v4plus.json').some(
                ({ entry }) => entry === at + 1
            );
            return found ? [] : [`entry ${at + 1} of the list`];
        });
        expect(missed).toEqual([]);
    });
});
