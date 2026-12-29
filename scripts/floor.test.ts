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
