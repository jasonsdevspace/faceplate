import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

const ROOT = new URL('../', import.meta.url);

const read = (path: string) => readFile(new URL(path, ROOT), 'utf8');

/**
 * Every dotted number in each paragraph that names kvmd, in any case and with or without a leading
 * `v`, so a floor the README or the security policy writes beside kvmd is held to the file's.
 */
const versionsIn = (text: string) =>
    text
        .split(/\n\s*\n/)
        .filter((paragraph) => /\bkvmd\b/i.test(paragraph))
        .flatMap((paragraph) =>
            [...paragraph.matchAll(/(?<![\w.])v?(\d+(?:\.\d+)+)\b/g)].map(([, found]) => found)
        );

describe('the lowest supported kvmd', () => {
    it('is one line of numbers in kvmd-floor.txt', async () => {
        expect(await read('kvmd-floor.txt')).toMatch(/^\d+(?:\.\d+)*\n$/);
    });

    it.each(['README.md', '.github/SECURITY.md'])(
        'is the only kvmd version %s names',
        async (path) => {
            const floor = (await read('kvmd-floor.txt')).trim();
            const named = versionsIn(await read(path));
            expect(named.length, `${path} names no kvmd version`).toBeGreaterThan(0);
            for (const version of named)
                expect(version, `${path} names kvmd ${version}`).toBe(floor);
        }
    );
});

/** The repository the stock pages are fetched from. */
const KVMD = 'https://github.com/pikvm/kvmd.git';

/**
 * What is wrong with a pin of kvmd's stock pages, by field: the repository is kvmd's, the version
 * is the floor, and the commit is a full one as git writes it, so a tag or a short commit is never
 * taken for one.
 */
const pinProblems = (pin: unknown, floor: string): string[] => {
    if (typeof pin !== 'object' || pin === null) return ['the pin is not an object'];
    const fields = new Map<string, unknown>(Object.entries(pin));
    const repository = fields.get('repository');
    const version = fields.get('version');
    const commit = fields.get('commit');
    return [
        ...(repository === KVMD ? [] : [`repository ${String(repository)} is not ${KVMD}`]),
        ...(version === floor ? [] : [`version ${String(version)} is not the floor, ${floor}`]),
        ...(typeof commit === 'string' && /^[0-9a-f]{40}$/.test(commit)
            ? []
            : [`commit ${String(commit)} is not a full commit in lower case`]),
    ];
};

describe('the pin of kvmd-stock.json', () => {
    const COMMIT = '19605c0b18d177980a92c3a55d82b2e64a68a0f9';
    const good = { repository: KVMD, version: '4.248', commit: COMMIT };

    it('names kvmd, the floor and a full commit', async () => {
        const floor = (await read('kvmd-floor.txt')).trim();
        const pin: unknown = JSON.parse(await read('kvmd-stock.json'));
        expect(pinProblems(pin, floor)).toEqual([]);
    });

    it.each(['4.247', '4.249', 'v4.248', '4.248.0', ''])(
        'is refused with the version %j, beside a floor of 4.248',
        (version) => {
            expect(pinProblems({ ...good, version }, '4.248')).toEqual([
                `version ${version} is not the floor, 4.248`,
            ]);
        }
    );

    it.each([COMMIT.slice(0, 7), COMMIT.toUpperCase(), `v${COMMIT}`, `${COMMIT.slice(0, 39)}g`])(
        'is refused with the commit %s',
        (commit) => {
            expect(pinProblems({ ...good, commit }, '4.248')).toEqual([
                `commit ${commit} is not a full commit in lower case`,
            ]);
        }
    );

    it.each([
        'https://github.com/pikvm/kvmd',
        'http://github.com/pikvm/kvmd.git',
        'git@github.com:pikvm/kvmd.git',
        'https://github.com/someone/kvmd.git',
    ])('is refused with the repository %s', (repository) => {
        expect(pinProblems({ ...good, repository }, '4.248')).toEqual([
            `repository ${repository} is not ${KVMD}`,
        ]);
    });
});
