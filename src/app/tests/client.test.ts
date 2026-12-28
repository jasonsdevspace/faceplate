import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket as NodeSocket } from 'ws';

import { createStandInServer } from '../../../scripts/stand-in-server.mjs';
import { inPageTransport } from '../../demo/in-page.ts';
import { PASSWORD, USER } from '../../stand-in/login.ts';
import v2 from '../../stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../../stand-in/profiles/v4plus.json' with { type: 'json' };
import type { Profile } from '../../stand-in/stand-in.ts';
import {
    createKvmdClient,
    type DeviceInfo,
    INFO_DEADLINE,
    type KvmdClient,
    type KvmdSocket,
    type KvmdTransport,
    SessionEnded,
    Unreachable,
} from '../kvmd.ts';

/*
 * The client the extra ships, read through each transport that stands in for a device: the
 * demo's, with the stand-in's core inside the page, and the browser's own over HTTP to the
 * stand-in's Node server, as the dev server, the preview and the browser tests reach it.
 */

const PROFILES: [string, Profile, DeviceInfo][] = [
    ['v2', v2, { host: 'pikvm-v2', kvmd: '4.248' }],
    ['v4plus', v4plus, { host: 'pikvm-v4plus', kvmd: '4.248' }],
];

/** The info parts the socket hands over, gathered until `count` have come or a second passes. */
const infoParts = (client: KvmdClient, count: number) =>
    new Promise<Partial<DeviceInfo>[]>((resolve) => {
        const parts: Partial<DeviceInfo>[] = [];
        const controller = new AbortController();
        const done = () => {
            controller.abort();
            resolve(parts);
        };
        const timer = setTimeout(done, 1000);
        client.watchInfo((part) => {
            parts.push(part);
            if (parts.length === count) {
                clearTimeout(timer);
                done();
            }
        }, controller.signal);
    });

/** A field of an object, read without a cast. */
const at = (value: unknown, ...path: string[]): unknown =>
    path.reduce<unknown>(
        (here, key) =>
            typeof here === 'object' && here !== null
                ? Object.getOwnPropertyDescriptor(here, key)?.value
                : undefined,
        value
    );

/** The info parts a profile's socket carries, in the order it recorded them. */
const partsOf = (profile: Profile): Partial<DeviceInfo>[] =>
    profile.events.flatMap(({ event_type, event }) => {
        if (event_type !== 'info') return [];
        const host = at(event, 'node', 'host');
        const kvmd = at(event, 'system', 'kvmd', 'version');
        const part = {
            ...(typeof host === 'string' ? { host } : {}),
            ...(typeof kvmd === 'string' ? { kvmd } : {}),
        };
        return Object.keys(part).length > 0 ? [part] : [];
    });

/** A transport whose `fetch` answers with the body and status given. */
const answering = (body: unknown, status = 200): KvmdTransport => ({
    fetch: () =>
        Promise.resolve(
            new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
        ),
    openSocket: () => {
        throw new Error('No socket is opened here.');
    },
    base: new URL('http://pikvm.test/'),
});

/** A socket that hands over the frames given, a task after it opens. */
const replaying = (frames: readonly string[]): KvmdSocket => {
    const listeners: ((message: { readonly data: unknown }) => void)[] = [];
    setTimeout(() => {
        for (const data of frames) for (const listener of listeners) listener({ data });
    });
    return {
        addEventListener: (_type, listener) => listeners.push(listener),
        close: () => {},
    };
};

describe.each(PROFILES)('the %s profile', (_name, profile, shown) => {
    describe('through the demo transport, the core inside the page', () => {
        const client = createKvmdClient(inPageTransport(profile));

        it('reads the host name and the kvmd version', async () => {
            expect(await client.info()).toEqual(shown);
        });

        it('hands over each info event that carries either of them', async () => {
            const expected = partsOf(profile);
            expect(expected.length).toBeGreaterThan(0);
            expect(await infoParts(client, expected.length)).toEqual(expected);
        });
    });

    describe("through the stand-in's Node server, logged in by its cookie", () => {
        const server = createStandInServer(profile);
        let base = new URL('http://localhost/');
        let cookie = '';
        beforeAll(async () => {
            await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
            const address = server.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            base = new URL(`http://localhost:${port}/`);
            const login = await fetch(new URL('api/auth/login', base), {
                method: 'POST',
                body: new URLSearchParams({ user: USER, passwd: PASSWORD }),
            });
            cookie = login.headers.getSetCookie()[0]?.split(';')[0] ?? '';
        });
        afterAll(() => {
            server.close();
        });

        // Node keeps no cookie jar, so the test carries the cookie a browser would.
        const carried = (): KvmdTransport => ({
            fetch: (request) => {
                const headers = new Headers(request.headers);
                headers.set('Cookie', cookie);
                return fetch(new Request(request, { headers }));
            },
            openSocket: (url) => new NodeSocket(url, { headers: { Cookie: cookie } }),
            base,
        });

        it('reads the host name and the kvmd version', async () => {
            expect(await createKvmdClient(carried()).info()).toEqual(shown);
        });

        it('hands over each info event the socket sends', async () => {
            const expected = partsOf(profile);
            expect(await infoParts(createKvmdClient(carried()), expected.length)).toEqual(expected);
        });

        it('finds the session ended with no cookie', async () => {
            const bare = createKvmdClient({ ...carried(), fetch: (request) => fetch(request) });
            await expect(bare.info()).rejects.toBeInstanceOf(SessionEnded);
        });
    });
});

describe('the host name', () => {
    const info = {
        ok: true,
        result: {
            meta: { server: { host: 'a-label' } },
            node: { host: 'pikvm-node' },
            system: { kvmd: { version: '4.248' } },
        },
    };

    it("is node.host where meta's server host differs", async () => {
        expect(await createKvmdClient(answering(info)).info()).toEqual({
            host: 'pikvm-node',
            kvmd: '4.248',
        });
    });

    it('is kept when a later event carries meta alone', async () => {
        const frames = [
            { event_type: 'info', event: { meta: { server: { host: 'a-label' } } } },
            { event_type: 'info', event: { node: { host: 'pikvm-node' } } },
            { event_type: 'info', event: { meta: { server: { host: 'another-label' } } } },
        ].map((frame) => JSON.stringify(frame));
        const client = createKvmdClient({
            ...answering(info),
            openSocket: () => replaying(frames),
        });
        expect(await infoParts(client, 2)).toEqual([{ host: 'pikvm-node' }]);
    });
});

describe('an answer the page cannot show', () => {
    const version = { kvmd: { version: '4.248' } };
    it.each<[string, unknown]>([
        ['no host name', { ok: true, result: { system: version } }],
        ['no kvmd version', { ok: true, result: { node: { host: 'pikvm' } } }],
        ['an empty host name', { ok: true, result: { node: { host: '' }, system: version } }],
        [
            'a host name that is no string',
            { ok: true, result: { node: { host: 7 }, system: version } },
        ],
        ['no result', { ok: true }],
        ['no JSON', 'not json'],
        ['JSON null', 'null'],
    ])('is the failure, not a crash, with %s', async (_case, body) => {
        await expect(createKvmdClient(answering(body)).info()).rejects.toBeInstanceOf(Unreachable);
    });

    it('is the failure when the API answers a server error', async () => {
        await expect(createKvmdClient(answering('', 502)).info()).rejects.toBeInstanceOf(
            Unreachable
        );
    });

    it('is the failure when the request never lands', async () => {
        const client = createKvmdClient({
            ...answering(''),
            fetch: () => Promise.reject(new TypeError('Failed to fetch')),
        });
        await expect(client.info()).rejects.toBeInstanceOf(Unreachable);
    });
});

describe('an answer that never comes', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    /** A fetch that never settles of its own, and fails only when its request's signal aborts. */
    const silent = (): KvmdTransport => ({
        ...answering(''),
        fetch: (request) =>
            new Promise<Response>((_resolve, reject) => {
                request.signal.addEventListener('abort', () => {
                    // A browser's fetch fails with the signal's own reason.
                    const reason: unknown = request.signal.reason;
                    reject(reason instanceof Error ? reason : new Error(String(reason)));
                });
            }),
    });

    it('is the failure once the deadline passes', async () => {
        vi.useFakeTimers();
        const answer = createKvmdClient(silent()).info();
        const settled = vi.fn();
        answer.then(settled, settled);
        await vi.advanceTimersByTimeAsync(INFO_DEADLINE - 1);
        expect(settled).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await expect(answer).rejects.toBeInstanceOf(Unreachable);
    });

    it('comes before the first HTML says to reload the page', () => {
        expect(INFO_DEADLINE).toBeLessThan(10_000);
    });

    it("is not the failure when the page's own signal aborts it", async () => {
        const controller = new AbortController();
        const answer = createKvmdClient(silent()).info(controller.signal);
        controller.abort();
        await expect(answer).rejects.not.toBeInstanceOf(Unreachable);
        await expect(answer).rejects.toMatchObject({ name: 'AbortError' });
    });
});

describe('the session ended', () => {
    it.each([401, 403])('is told apart from the failure on a %i', async (status) => {
        const answer = createKvmdClient(answering({ ok: false }, status)).info();
        await expect(answer).rejects.toBeInstanceOf(SessionEnded);
        await expect(answer).rejects.toMatchObject({ status });
    });

    it("opens PiKVM's login at the root the API is read against", () => {
        const client = createKvmdClient({ ...answering(''), base: new URL('https://pikvm.test/') });
        expect(client.login.href).toBe('https://pikvm.test/login');
    });
});
