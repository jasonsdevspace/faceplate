// @vitest-environment node

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import {
    describeFinding,
    findingsInCommits,
    findingsInFiles,
    findingsInJson,
    holds,
    mentions,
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
        expect(findingsInFiles([['a.json', `{"host": "${HOST}"}`]], PLANTED)).toEqual([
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
        expect(PLANTED.filter((value) => mentions(failures.join('\n'), value))).toEqual([]);
    });

    it.each([
        ['that holds a value', HOST, 2],
        ['that holds a value inside a longer word', `x${HOST}x`, 1],
        ['that holds a value as hex', `id-${Buffer.from(HOST).toString('hex')}`, 2],
    ])('names a key %s by its place, in the path of a finding under it', (_case, key, count) => {
        const profile = structuredClone(v4plus);
        Object.assign(profile.http['/api/info'].body.result, { [key]: { rack: RACK } });
        const failures = findingsInJson(profile, PLANTED, 'v4plus.json').map(describeFinding);
        expect(failures).toHaveLength(count);
        expect(PLANTED.filter((value) => mentions(failures.join('\n'), value))).toEqual([]);
    });

    it('names a file whose path holds a value by its place, bordered or not', () => {
        const failures = findingsInFiles(
            [
                [`src/stand-in/${HOST}.json`, `rack ${RACK}`],
                [`src/stand-in/x${HOST}x.json`, `rack ${RACK}`],
                [`src/stand-in/plain.json`, `rack ${RACK}`],
            ],
            PLANTED
        ).map(describeFinding);
        expect(failures).toEqual([
            'file 1 its raw bytes: entry 3 of the list',
            'file 2 its raw bytes: entry 3 of the list',
            'src/stand-in/plain.json its raw bytes: entry 3 of the list',
        ]);
        expect(
            findingsInJson({ rack: RACK }, PLANTED, `profiles/x${HOST}x.json`).map(describeFinding)
        ).toEqual(['the file $["rack"]: entry 3 of the list']);
    });
});

describe('the hex forms', () => {
    /** 0x20010DB8, from the documentation prefix, as kvmd writes an EDID serial, in decimal. */
    const DECIMAL = '536939960';
    const EDID = '00FFFFFFFFFFFF001E6D925BB80D0120231A0103';

    it('find an all-digit value by the little-endian bytes of its decimal number', () => {
        expect(holds(EDID, DECIMAL)).toBe(true);
        expect(holds(EDID.replace('B80D0120', 'B80D0121'), DECIMAL)).toBe(false);
    });

    it.each([
        ['ASCII hex', 'k.test', `00FF${Buffer.from('k.test').toString('hex')}FF00`],
        ['little-endian hex', '0DB8', '00FFB80D00FF'],
        ['the decimal little-endian form', '3512', '00FFB80D00FF'],
    ])('leave a value under 8 characters out of %s', (_form, value, text) => {
        expect(holds(text, value)).toBe(false);
    });
});

describe('the commit check', () => {
    const repository = mkdtempSync(join(tmpdir(), 'real-values-commits-'));
    afterAll(() => rmSync(repository, { recursive: true, force: true }));

    const git = (...args: string[]) =>
        execFileSync(
            'git',
            [
                '-c',
                'user.name=Test',
                '-c',
                'user.email=test@example.com',
                '-c',
                'commit.gpgsign=false',
                '-c',
                'core.hooksPath=/dev/null',
                ...args,
            ],
            {
                cwd: repository,
                encoding: 'utf8',
                env: Object.fromEntries(
                    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
                ),
            }
        ).trim();

    /** Commits a file's text, and returns the commit. */
    const commit = (path: string, text: string) => {
        mkdirSync(join(repository, path, '..'), { recursive: true });
        writeFileSync(join(repository, path), text);
        git('add', path);
        git('commit', '-q', '-m', `Change ${path}`);
        return git('rev-parse', 'HEAD');
    };

    it('finds a value added in one commit and taken out in the next', () => {
        git('init', '-q');
        const before = commit('src/stand-in/profiles/a.json', '{"host": "pikvm.test"}');
        const added = commit('src/stand-in/profiles/a.json', `{"host": "${HOST}"}`);
        const outside = commit('docs/note.md', `The host was ${ADDRESS}.`);
        const removed = commit('src/stand-in/profiles/a.json', '{"host": "pikvm.test"}');
        expect(
            findingsInCommits([before, added, outside, removed], PLANTED, repository).map(
                describeFinding
            )
        ).toEqual([`${added}:src/stand-in/profiles/a.json its raw bytes: entry 1 of the list`]);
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
