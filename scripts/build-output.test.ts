// @vitest-environment node

import { lstat, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { themeScriptHash } from '@jasonsdevspace/design-kit/vite';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PASSWORD, TOKEN } from '../src/stand-in/login.ts';
import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import { V4PLUS } from '../src/stand-in/settings.ts';
import { configFor, layoutUnder, MANIFEST, policyFor } from '../vite.config.ts';
import { BUDGETS } from './budgets.mjs';

/*
 * The two builds, made exactly as `npm run build` and `npm run build:demo` make them, into a fresh
 * folder of the test's own, so a stale `dist` can never pass for a new build.
 */

/** Every file and link under a folder, by its path from there, with whether it is a plain file. */
const entriesUnder = async (folder: string) => {
    const found: { path: string; file: boolean }[] = [];
    for (const name of await readdir(folder, { recursive: true })) {
        const stat = await lstat(join(folder, name));
        if (!stat.isDirectory()) found.push({ path: name, file: stat.isFile() });
    }
    return found.sort((a, b) => a.path.localeCompare(b.path));
};

/** The text of every built file under a folder, by its path from there. */
const textsUnder = async (folder: string) =>
    new Map(
        await Promise.all(
            (await entriesUnder(folder)).map(
                async ({ path }) => [path, await readFile(join(folder, path), 'utf8')] as const
            )
        )
    );

/**
 * What only the stand-in holds, each by a pattern: its session token, its password in any quotes,
 * both of kvmd's login headers in any case, a login form's password field, and both profiles'
 * host names.
 */
const MARKS: readonly (readonly [string, RegExp])[] = [
    ['the session token', new RegExp(TOKEN)],
    ['the password in quotes', new RegExp(`(["'\`])${PASSWORD}\\1`)],
    ['the user header', /x-kvmd-user/i],
    ['the password header', /x-kvmd-passwd/i],
    ["a login form's password", /passwd=/],
    ['the V2 host name', new RegExp(v2.http['/api/info'].body.result.node.host)],
    ['the V4 Plus host name', new RegExp(v4plus.http['/api/info'].body.result.node.host)],
];

/** The marks found in the files given, each with the file it is in. */
const marksIn = (texts: ReadonlyMap<string, string>) =>
    [...texts].flatMap(([path, text]) =>
        MARKS.filter(([, pattern]) => pattern.test(text)).map(([name]) => `${path}: ${name}`)
    );

/**
 * The scripts and styles the built page's HTML loads, its module preloads included, by their paths
 * from its folder. These are the entry, which a first visit loads.
 */
const entryOf = async (folder: string, page = 'index.html') => {
    const html = await readFile(join(folder, page), 'utf8');
    const named = (pattern: RegExp) =>
        [...html.matchAll(pattern)].map((match) => (match[1] ?? '').replace(/^\.\//, ''));
    return {
        script: named(
            /<(?:script\b[^>]*\bsrc|link\b[^>]*\brel="modulepreload"[^>]*\bhref)="([^"]+)"/g
        ),
        style: named(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g),
    };
};

/** The bytes of the files given, raw and at gzip's level 6. */
const bytesOf = async (folder: string, paths: readonly string[]) => {
    let raw = 0;
    let gzip = 0;
    for (const path of paths) {
        const bytes = await readFile(join(folder, path));
        raw += bytes.length;
        gzip += gzipSync(bytes, { level: 6 }).length;
    }
    return { raw, gzip };
};

/** The paths of the built files of one kind. */
const filesOf = async (folder: string, extension: string) =>
    (await entriesUnder(folder)).map(({ path }) => path).filter((path) => path.endsWith(extension));

/** Every address a page's HTML and style name, each as it is written. */
const addressesIn = (texts: ReadonlyMap<string, string>) =>
    [...texts].flatMap(([path, text]) => [
        ...(path.endsWith('.html')
            ? [...text.matchAll(/\s(?:src|href)=["']?([^"'\s>]+)/g)].map((match) => match[1] ?? '')
            : []),
        ...(path.endsWith('.css')
            ? [...text.matchAll(/url\(\s*["']?([^"')]+)/g)].map((match) => match[1] ?? '')
            : []),
        ...(path.endsWith('.js')
            ? [...text.matchAll(/(?:import\(|from)\s*["'`]([^"'`]+)/g)].map(
                  (match) => match[1] ?? ''
              )
            : []),
    ]);

let out = '';

/**
 * One build as its npm script makes it, into the test's folder. The test runner sets `NODE_ENV`
 * to `test`, which would give React's development build, so the build runs with it unset, as a
 * script's does.
 */
const buildAs = async (mode: string) => {
    const runner = process.env['NODE_ENV'];
    delete process.env['NODE_ENV'];
    try {
        await build({
            ...configFor({ command: 'build', mode, out }),
            mode,
            configFile: false,
            logLevel: 'silent',
        });
    } finally {
        if (runner !== undefined) process.env['NODE_ENV'] = runner;
    }
};
let layout = layoutUnder('');

beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), 'faceplate-build-'));
    layout = layoutUnder(out);
    // The extra, then the demo, one after the other, as the scripts run them.
    for (const mode of ['production', 'demo']) await buildAs(mode);
}, 120_000);

afterAll(async () => {
    await rm(out, { recursive: true, force: true });
});

describe("the extra's layout", () => {
    it('holds only its manifest and plain files under its web folder', async () => {
        const entries = await entriesUnder(layout.extra);
        expect(entries.filter(({ file }) => !file)).toEqual([]);
        expect(
            entries
                .map(({ path }) => path)
                .filter(
                    (path) =>
                        path !== 'usr/share/kvmd/extras/faceplate/manifest.yaml' &&
                        !path.startsWith('usr/share/kvmd/web/extras/faceplate/')
                )
        ).toEqual([]);
        expect(entries.map(({ path }) => path)).toContain(
            'usr/share/kvmd/web/extras/faceplate/index.html'
        );
    });

    it('ships no nginx file, so no route of its own turns off the login', async () => {
        const paths = (await entriesUnder(layout.extra)).map(({ path }) => path);
        expect(paths.filter((path) => /nginx|\.conf$/.test(path))).toEqual([]);
    });

    it("adds a tile to PiKVM's start page that opens the page", async () => {
        const manifest = await readFile(layout.manifest, 'utf8');
        expect(manifest).toBe(MANIFEST);
        const field = (name: string) => new RegExp(`^${name}: (.+)$`, 'm').exec(manifest)?.[1];
        expect(field('enabled')).toBe('true');
        expect(Number(field('place'))).toBeGreaterThanOrEqual(0);
        expect(manifest).not.toMatch(/^daemon:/m);
        const web = join(layout.extra, 'usr/share/kvmd/web');
        const files = (await entriesUnder(web)).map(({ path }) => path);
        expect(files).toContain(`${field('path')}/index.html`);
        expect(files).toContain(field('icon'));
    });

    it("draws the tile's icon in black, which the start page's filter turns to its own gray", async () => {
        const icon = await readFile(join(layout.web, 'icon.svg'), 'utf8');
        expect([...icon.matchAll(/\b(?:stroke|fill)="([^"]+)"/g)].map((match) => match[1])).toEqual(
            ['none', '#000']
        );
    });

    it('empties the whole extra before it builds', async () => {
        const stale = join(layout.extra, 'usr/share/kvmd/extras/faceplate/nginx.ctx-server.conf');
        await writeFile(stale, 'location / { auth_request off; }');
        await buildAs('production');
        const paths = (await entriesUnder(layout.extra)).map(({ path }) => path);
        expect(paths).not.toContain('usr/share/kvmd/extras/faceplate/nginx.ctx-server.conf');
    }, 60_000);
});

describe.each([
    ['the extra', () => layout.web, false],
    ['the demo', () => layout.demo, true],
])('%s', (_name, folder, demo) => {
    it('names every address relative to the page', async () => {
        const addresses = addressesIn(await textsUnder(folder()));
        expect(addresses.length).toBeGreaterThan(0);
        expect(addresses.filter((address) => address.startsWith('/'))).toEqual([]);
    });

    it("carries its policy as the first element of each file's head, with the theme script by its hash", async () => {
        expect(policyFor(demo)).toBe(
            [
                "default-src 'none'",
                `script-src 'self' ${themeScriptHash}`,
                "style-src 'self'",
                "img-src 'self'",
                demo ? "connect-src 'none'" : "connect-src 'self'",
                "base-uri 'none'",
                "form-action 'none'",
                "object-src 'none'",
                "require-trusted-types-for 'script'",
                "trusted-types 'none'",
            ].join('; ')
        );
        expect(policyFor(demo)).toContain(`script-src 'self' ${themeScriptHash}`);
        expect(policyFor(demo)).toContain(`connect-src ${demo ? "'none'" : "'self'"}`);
        for (const page of ['index.html', 'computers.html']) {
            const html = await readFile(join(folder(), page), 'utf8');
            const head = /<head>\s*(<[^>]+>)/.exec(html)?.[1] ?? '';
            expect(head, page).toBe(
                `<meta http-equiv="Content-Security-Policy" content="${policyFor(demo)}" />`
            );
            expect(html, page).toContain('<meta name="referrer" content="no-referrer" />');
        }
    });
});

describe("the demo's notice", () => {
    const HEADING = 'This demo shows recorded data';

    it("is in the demo's first HTML, with its switch turned off until the script runs", async () => {
        const html = await readFile(join(layout.demo, 'index.html'), 'utf8');
        expect(html).toContain(`>${HEADING}</h2>`);
        expect(html).toMatch(/<fieldset disabled=""[^>]*role="radiogroup"/);
        expect([...html.matchAll(/<input\b[^>]*name="profile"[^>]*>/g)]).toHaveLength(2);
    });

    it('is nowhere in the extra', async () => {
        const found = [...(await textsUnder(layout.web))]
            .filter(([, text]) => text.includes(HEADING) || text.includes('name="profile"'))
            .map(([path]) => path);
        expect(found).toEqual([]);
    });
});

describe('the stand-in', () => {
    it('is nowhere in the extra', async () => {
        expect(marksIn(await textsUnder(layout.web))).toEqual([]);
    });

    it('is found in the demo by every mark the demo holds', async () => {
        const found = marksIn(await textsUnder(layout.demo)).map((line) => line.split(': ')[1]);
        expect(new Set(found)).toEqual(
            new Set([
                'the session token',
                'the password in quotes',
                'the user header',
                'the password header',
                'the V2 host name',
                'the V4 Plus host name',
            ])
        );
    });

    it('is found by every mark wherever the mark is written', () => {
        const texts = new Map([
            ['token', TOKEN],
            ['double', `"${PASSWORD}"`],
            ['single', `'${PASSWORD}'`],
            ['back', `\`${PASSWORD}\``],
            ['user', 'X-Kvmd-User'],
            ['password', 'x-kvmd-passwd'],
            ['form', `user=admin&passwd=${PASSWORD}`],
            ['v2', 'pikvm-v2'],
            ['v4plus', 'pikvm-v4plus'],
        ]);
        expect(new Set(marksIn(texts).map((line) => line.split(': ')[1]))).toEqual(
            new Set(MARKS.map(([name]) => name))
        );
    });
});

/** The scripts a folder builds beside its entry, which no page loads up front. */
const chunksOf = async (folder: string) => {
    const { script } = await entryOf(folder);
    return (await filesOf(folder, '.js')).filter((path) => !script.includes(path));
};

describe('the screens', () => {
    it("are built from one shell, so each file's first HTML differs only by its screen", async () => {
        const shell = (name: string) =>
            readFile(join(import.meta.dirname, '../src/app', name), 'utf8');
        expect(await shell('computers.html')).toBe(await shell('index.html'));
    });

    it.each([
        ['the extra', () => layout.web],
        ['the demo', () => layout.demo],
    ])("of %s: are its only HTML files, each with its screen's title", async (_name, folder) => {
        expect(await filesOf(folder(), '.html')).toEqual(['computers.html', 'index.html']);
        const titleIn = async (page: string) =>
            /<title>([^<]*)<\/title>/.exec(await readFile(join(folder(), page), 'utf8'))?.[1];
        expect(await titleIn('index.html')).toBe('Faceplate');
        expect(await titleIn('computers.html')).toBe('Computers - Faceplate');
    });
});

describe('the bytes', () => {
    it.each([
        ['the extra', () => layout.web, [/^assets\/computers-[\w-]+\.js$/]],
        [
            'the demo',
            () => layout.demo,
            [/^assets\/computers-[\w-]+\.js$/, /^assets\/v4plus-scenes-[\w-]+\.js$/],
        ],
    ])(
        'of %s: each screen loads the same entry, and the only other scripts are the chunks no page loads up front',
        async (_name, folder, chunks) => {
            const overview = await entryOf(folder());
            expect(overview.script).toHaveLength(1);
            expect(overview.style).toHaveLength(1);
            expect(await entryOf(folder(), 'computers.html')).toEqual(overview);
            const built = await chunksOf(folder());
            expect(built).toHaveLength(chunks.length);
            for (const [at, pattern] of chunks.entries()) expect(built[at]).toMatch(pattern);
            expect(overview.style).toEqual(await filesOf(folder(), '.css'));
        }
    );

    it.each([
        ['the extra', () => layout.web],
        ['the demo', () => layout.demo],
    ])('of %s: keep the Computers chunk within its own budgets', async (_name, folder) => {
        const chunks = (await chunksOf(folder())).filter((path) =>
            path.startsWith('assets/computers-')
        );
        expect(chunks).toHaveLength(1);
        const chunk = await bytesOf(folder(), chunks);
        expect(chunk.raw).toBeLessThanOrEqual(BUDGETS.computers.script.raw.limit);
        expect(chunk.gzip).toBeLessThanOrEqual(BUDGETS.computers.script.gzip.limit);
    });

    it('of the demo: keep every scene out of its entry, in the one chunk that holds them', async () => {
        const names = V4PLUS.scenes?.map(({ name }) => name) ?? [];
        expect(names.length).toBeGreaterThan(0);
        const texts = await textsUnder(layout.demo);
        const holding = [...texts]
            .filter(([, text]) => names.every((name) => text.includes(JSON.stringify(name))))
            .map(([path]) => path);
        expect(holding).toEqual([expect.stringMatching(/^assets\/v4plus-scenes-[\w-]+\.js$/)]);
        const { script } = await entryOf(layout.demo);
        const entry = script.map((path) => texts.get(path) ?? '').join('');
        expect(names.filter((name) => entry.includes(JSON.stringify(name)))).toEqual([]);
    });

    it("keep the extra's entry within its budgets, as a device sends it", async () => {
        const entry = await entryOf(layout.web);
        const script = await bytesOf(layout.web, entry.script);
        const style = await bytesOf(layout.web, entry.style);
        expect(script.raw).toBeLessThanOrEqual(BUDGETS.extra.script.raw.limit);
        expect(script.gzip).toBeLessThanOrEqual(BUDGETS.extra.script.gzip.limit);
        expect(style.raw).toBeLessThanOrEqual(BUDGETS.extra.style.raw.limit);
        expect(style.gzip).toBeLessThanOrEqual(BUDGETS.extra.style.gzip.limit);
    });

    it("keep the demo's entry within its budgets, compressed", async () => {
        const entry = await entryOf(layout.demo);
        const script = await bytesOf(layout.demo, entry.script);
        const style = await bytesOf(layout.demo, entry.style);
        expect(script.gzip).toBeLessThanOrEqual(BUDGETS.demo.script.gzip.limit);
        expect(style.gzip).toBeLessThanOrEqual(BUDGETS.demo.style.gzip.limit);
    });
});
