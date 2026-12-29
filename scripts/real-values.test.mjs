/**
 * No recorded answer holds one of the test devices' real values. The list is read from outside the
 * repository and runs only here, by `npm run test:real-values`, on Node's own test runner, so CI
 * runs it in a job that installs nothing. A failure names a file, a place in it and an entry's
 * number in the list, never a value, and every check compares a list of findings with an empty
 * one, since a failed comparison prints both sides.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v2Online from '../src/stand-in/profiles/v2-online.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import v4plusOnline from '../src/stand-in/profiles/v4plus-online.json' with { type: 'json' };
import v4plusScenes from '../src/stand-in/profiles/v4plus-scenes.json' with { type: 'json' };
import {
    describeFinding,
    findingsInFiles,
    findingsInJson,
    readRealValues,
} from './real-values.mjs';
import { repositoryFiles } from './repository.mjs';

const REPOSITORY = fileURLToPath(new URL('..', import.meta.url));

/**
 * The list, or the reason it could not be read, which names where to set it.
 *
 * @returns {{ values: string[], problem: string }}
 */
const read = () => {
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
        assert.equal(problem, '', problem);
        assert.ok(values.length > 0);
    });

    it('appear in no key or string of either profile, events included', () => {
        assert.deepEqual(
            [
                ...findingsInJson(v2, values, 'src/stand-in/profiles/v2.json'),
                ...findingsInJson(v4plus, values, 'src/stand-in/profiles/v4plus.json'),
                ...findingsInJson(v4plusOnline, values, 'src/stand-in/profiles/v4plus-online.json'),
                ...findingsInJson(v4plusScenes, values, 'src/stand-in/profiles/v4plus-scenes.json'),
                ...findingsInJson(v2Online, values, 'src/stand-in/profiles/v2-online.json'),
            ].map(describeFinding),
            []
        );
    });

    it('appear in no file of the stand-in', () => {
        assert.ok(standInFiles.size > 0);
        assert.deepEqual(findingsInFiles(standInFiles, values).map(describeFinding), []);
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
        assert.deepEqual(missed, []);
    });
});
