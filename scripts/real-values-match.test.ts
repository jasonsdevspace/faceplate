// @vitest-environment node

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import {
    describeFinding,
    findingsInFile,
    findingsInJson,
    holds,
    readRealValues,
} from './real-values.mjs';

/*
 * The real-values matcher, held to planted values from the documentation ranges and names, so the
 * test that reads the private list can trust what it finds and what it leaves.
 */

const REPOSITORY = fileURLToPath(new URL('..', import.meta.url));

/** Documentation values, each standing for one kind of real value. */
const HOST = 'kvm.example.com';
const ADDRESS = '192.0.2.77';
const RACK = 'Example Rack 7';
const SERIAL = '0x2001DB80';
const PLANTED = [HOST, ADDRESS, RACK, SERIAL];

/** A fresh copy of a profile to plant values in. */
const copy = (): unknown => structuredClone(v4plus);

/** Where a value is planted: a function that writes it into a profile's copy. */
const plantings: [string, string, (profile: typeof v4plus, text: string) => void][] = [
    [
        'an answer',
        HOST,
        (profile, text) => (profile.http['/api/info'].body.result.meta.server.host = text),
    ],
    [
        'an event',
        HOST,
        (profile, text) => {
            const [first] = profile.events;
            if (first) Object.assign(first.event, { text });
        },
    ],
    [
        'a key',
        HOST,
        (profile, text) => Object.assign(profile.http['/api/info'].body.result, { [text]: true }),
    ],
    [
        'upper case',
        HOST,
        (profile, text) =>
            (profile.http['/api/info'].body.result.meta.server.host = text.toUpperCase()),
    ],
    [
        'URL-encoded',
        RACK,
        (profile, text) =>
            (profile.http['/api/info'].body.result.meta.server.host =
                `https://kvm.test/?rack=${encodeURIComponent(text)}`),
    ],
    [
        'a form-encoded body',
        RACK,
        (profile, text) =>
            (profile.http['/api/info'].body.result.meta.server.host =
                `rack=${text.replaceAll(' ', '+')}`),
    ],
    [
        'ASCII hex inside an EDID',
        HOST,
        (profile, text) => {
            const edid = profile.http['/api/switch'].body.result.edids.all.default;
            edid.data = `${edid.data.slice(0, 20)}${Buffer.from(text).toString('hex').toUpperCase()}${edid.data.slice(20)}`;
        },
    ],
    [
        'a little-endian serial inside an EDID',
        SERIAL,
        (profile) => {
            const edid = profile.http['/api/switch'].body.result.edids.all.default;
            edid.data = `${edid.data.slice(0, 24)}80DB0120${edid.data.slice(32)}`;
        },
    ],
    [
        'a boundary',
        ADDRESS,
        (profile, text) =>
            (profile.http['/api/info'].body.result.meta.server.host = `listening on ${text}:80`),
    ],
];

describe('the real-values matcher', () => {
    it('finds no planted value in a profile before it is planted', () => {
        expect(findingsInJson(copy(), PLANTED, 'v4plus.json')).toEqual([]);
    });

    it.each(plantings)('finds a value planted in %s', (_where, value, plant) => {
        const profile = structuredClone(v4plus);
        plant(profile, value);
        expect(findingsInJson(profile, PLANTED, 'v4plus.json').map(({ entry }) => entry)).toEqual([
            PLANTED.indexOf(value) + 1,
        ]);
    });

    it.each([
        ['inside a longer word', `${HOST}s`],
        ['after a letter', `a${HOST}`],
        ['inside a longer address', `${ADDRESS}1`],
        ['after a digit', `1${ADDRESS}`],
    ])('leaves a plain value %s', (_where, text) => {
        expect(PLANTED.filter((value) => holds(text, value))).toEqual([]);
    });

    it('finds a value in a file whole text, between punctuation', () => {
        expect(findingsInFile(`{"host": "${HOST}"}`, PLANTED, 'a.json')).toEqual([
            { file: 'a.json', path: 'its raw bytes', entry: 1 },
        ]);
    });

    it('names the file, the path and the entry of each finding, and never the value', () => {
        const failures = plantings.flatMap(([, value, plant]) => {
            const profile = structuredClone(v4plus);
            plant(profile, value);
            return findingsInJson(profile, PLANTED, 'v4plus.json').map(describeFinding);
        });
        expect(failures).toHaveLength(plantings.length);
        expect(
            failures.filter((line) => !/^v4plus\.json \$.*: entry [1-4] of the list$/.test(line))
        ).toEqual([]);
        expect(PLANTED.filter((value) => holds(failures.join('\n'), value))).toEqual([]);
    });

    it('names a key that holds a value by its place, in the path of a finding under it', () => {
        const profile = structuredClone(v4plus);
        Object.assign(profile.http['/api/info'].body.result, { [HOST]: { rack: RACK } });
        const failures = findingsInJson(profile, PLANTED, 'v4plus.json').map(describeFinding);
        expect(failures).toHaveLength(2);
        expect(PLANTED.filter((value) => holds(failures.join('\n'), value))).toEqual([]);
    });
});

describe('reading the list', () => {
    const outside = mkdtempSync(join(tmpdir(), 'real-values-'));
    afterAll(() => rmSync(outside, { recursive: true, force: true }));

    it('reads it from STAND_IN_REAL_VALUES, one value a line, each trimmed', () => {
        expect(
            readRealValues({ STAND_IN_REAL_VALUES: ` ${HOST}\r\n${ADDRESS} \n` }, REPOSITORY)
        ).toEqual([HOST, ADDRESS]);
    });

    it('reads it from the file STAND_IN_REAL_VALUES_FILE names', () => {
        const file = join(outside, 'list.txt');
        writeFileSync(file, `${HOST}\n${SERIAL}\n`);
        expect(readRealValues({ STAND_IN_REAL_VALUES_FILE: file }, REPOSITORY)).toEqual([
            HOST,
            SERIAL,
        ]);
    });

    it.each([
        ['no list', {}],
        ['an empty list', { STAND_IN_REAL_VALUES: '\n  \n' }],
        ['a file that is not there', { STAND_IN_REAL_VALUES_FILE: join(outside, 'missing.txt') }],
        [
            'a file inside the repository',
            { STAND_IN_REAL_VALUES_FILE: join(REPOSITORY, 'package.json') },
        ],
    ])('fails on %s, naming where to set it', (_case, env) => {
        expect(() => readRealValues(env, REPOSITORY)).toThrow(
            /STAND_IN_REAL_VALUES to the list.*STAND_IN_REAL_VALUES_FILE to a file outside the repository/
        );
    });

    it('fails on a blank entry, naming its number', () => {
        expect(() =>
            readRealValues({ STAND_IN_REAL_VALUES: `${HOST}\n\n${ADDRESS}` }, REPOSITORY)
        ).toThrow('Entry 2 of the list of real values is blank.');
    });
});
