// @vitest-environment node

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createServer, preview } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import { SESSION_COOKIE } from '../src/stand-in/login.ts';
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import { PAGE, standInPlugin } from './stand-in-plugin.mjs';

/*
 * The stand-in on the dev and preview servers: the page behind its login, as kvmd's nginx puts it,
 * the session in an `HttpOnly` cookie, and the API and its socket on the page's own origin.
 */

/** The `name=value` part of the session cookie. */
const COOKIE = SESSION_COOKIE.split(';')[0] ?? '';

/** A request to the server that follows no redirect, so each answer is read as it is. */
const ask = (origin: string, path: string, cookie?: string) =>
    fetch(new URL(path, origin), {
        redirect: 'manual',
        headers: cookie ? { Cookie: cookie } : {},
    });

/**
 * A GET of a path exactly as it is written, with no cookie. `fetch` resolves `..` before it sends a
 * path, and `node:http` sends it as it is, as a client set on reaching the page can.
 */
const askRaw = (origin: string, path: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
        const { hostname, port } = new URL(origin);
        const asking = request({ hostname, port, path }, (answer) => {
            let body = '';
            answer.setEncoding('utf8');
            answer.on('data', (chunk: string) => {
                body += chunk;
            });
            answer.on('end', () => resolve({ status: answer.statusCode ?? 0, body }));
        });
        asking.on('error', reject);
        asking.end();
    });

/** The first `info` frame on `/api/ws`, or the refusal's status. */
const firstInfo = (origin: string, cookie?: string) =>
    new Promise<string>((resolve, reject) => {
        const url = new URL('/api/ws', origin);
        url.protocol = 'ws:';
        const socket = new WebSocket(url, { headers: cookie ? { Cookie: cookie } : {} });
        socket.on('message', (data: Buffer) => {
            const text = data.toString();
            if (text.includes('"event_type":"info"')) {
                socket.close();
                resolve(text);
            }
        });
        socket.on('unexpected-response', (_request, response) =>
            reject(new Error(`refused with ${response.statusCode}`))
        );
        socket.on('error', reject);
    });

/** The port a server listens on, from what its address gives. */
const portOf = (address: unknown): number =>
    typeof address === 'object' &&
    address !== null &&
    'port' in address &&
    typeof address.port === 'number'
        ? address.port
        : 0;

type Started = { readonly origin: string; readonly close: () => Promise<void> };

const servers: [string, () => Promise<Started>][] = [
    [
        'dev',
        async () => {
            const server = await createServer({
                configFile: false,
                logLevel: 'silent',
                root: join(import.meta.dirname, '../src/app'),
                base: PAGE,
                plugins: [standInPlugin(v4plus)],
                server: { port: 0, host: 'localhost', hmr: false, ws: false },
            });
            await server.listen();
            const port = portOf(server.httpServer?.address());
            return { origin: `http://localhost:${port}`, close: () => server.close() };
        },
    ],
    [
        'preview',
        async () => {
            const out = await mkdtemp(join(tmpdir(), 'faceplate-preview-'));
            await writeFile(join(out, 'index.html'), '<!doctype html><title>Faceplate</title>');
            const server = await preview({
                configFile: false,
                logLevel: 'silent',
                base: PAGE,
                build: { outDir: out },
                plugins: [standInPlugin(v4plus)],
                preview: { port: 0, host: 'localhost' },
            });
            const port = portOf(server.httpServer.address());
            return {
                origin: `http://localhost:${port}`,
                close: async () => {
                    await server.close();
                    await rm(out, { recursive: true, force: true });
                },
            };
        },
    ],
];

describe.each(servers)('the %s server', (_name, start) => {
    let server: Started = { origin: '', close: () => Promise.resolve() };
    beforeAll(async () => {
        server = await start();
    }, 30_000);
    afterAll(() => server.close());

    it('sends a visit with no session to the login, which sets the cookie and returns to the page', async () => {
        const visit = await ask(server.origin, PAGE);
        expect(visit.status).toBe(302);
        expect(visit.headers.get('Location')).toBe('/login');
        const login = await ask(server.origin, '/login');
        expect(login.status).toBe(302);
        expect(login.headers.get('Location')).toBe(PAGE);
        expect(login.headers.getSetCookie()).toEqual([SESSION_COOKIE]);
        expect(SESSION_COOKIE).toMatch(/; HttpOnly(;|$)/);
        const page = await ask(server.origin, PAGE, COOKIE);
        expect(page.status).toBe(200);
    });

    it('sends a refused session to the login too', async () => {
        const visit = await ask(server.origin, PAGE, 'auth_token=wrong');
        expect(visit.status).toBe(302);
        expect(visit.headers.get('Location')).toBe('/login');
    });

    it.each([
        ['off the site', '/login?next=https://elsewhere.example/'],
        ['protocol-relative', '/login?next=//elsewhere.example/'],
        ['with CR and LF', '/login?next=%0d%0aSet-Cookie:%20x=1'],
    ])('returns to the page from a return address %s, and still answers', async (_case, path) => {
        const login = await ask(server.origin, path);
        expect(login.status).toBe(302);
        expect(login.headers.get('Location')).toBe(PAGE);
        expect(login.headers.getSetCookie()).toEqual([SESSION_COOKIE]);
        expect((await ask(server.origin, PAGE, COOKIE)).status).toBe(200);
    });

    it.each([
        [`${PAGE}x/../../../api/`, '/api/'],
        [`${PAGE}x/../../../api/info`, '/api/info'],
        [`${PAGE}x/%2e%2e/%2e%2e/%2e%2e/api/`, '/api/'],
    ])(
        'answers %s as the stand-in answers %s with no session, never with the page',
        async (raw, resolved) => {
            const answer = await askRaw(server.origin, raw);
            const standIn = await ask(server.origin, resolved);
            expect(answer.status).toBe(standIn.status);
            expect(answer.status).toBeGreaterThanOrEqual(400);
            expect(answer.body).toBe(await standIn.text());
            expect(answer.body).not.toMatch(/<html|<!doctype/i);
        }
    );

    it('carries the cookie to /api/info, and refuses it without', async () => {
        expect((await ask(server.origin, '/api/info')).status).toBe(401);
        const info = await ask(server.origin, '/api/info', COOKIE);
        expect(info.status).toBe(200);
        expect(await info.json()).toMatchObject({ result: { node: { host: 'pikvm-v4plus' } } });
    });

    it('carries the cookie to the /api/ws upgrade, and refuses it without', async () => {
        expect(JSON.parse(await firstInfo(server.origin, COOKIE))).toMatchObject({
            event_type: 'info',
        });
        await expect(firstInfo(server.origin)).rejects.toThrow('refused with 401');
    });
});

describe('the plugin with no profile given', () => {
    /** The dev server with the plugin reading STAND_IN_PROFILE and STAND_IN_STREAM as set. */
    const answerWith = async (profile: string, stream: string | undefined) => {
        const before = { ...process.env };
        process.env['STAND_IN_PROFILE'] = profile;
        if (stream === undefined) delete process.env['STAND_IN_STREAM'];
        else process.env['STAND_IN_STREAM'] = stream;
        const server = await createServer({
            configFile: false,
            logLevel: 'silent',
            root: join(import.meta.dirname, '../src/app'),
            base: PAGE,
            plugins: [standInPlugin()],
            server: { port: 0, host: 'localhost', hmr: false, ws: false },
        });
        try {
            await server.listen();
            const origin = `http://localhost:${portOf(server.httpServer?.address())}`;
            const answer = await ask(origin, '/api/streamer', COOKIE);
            const body: unknown = answer.status === 200 ? await answer.json() : undefined;
            const online = ['result', 'streamer', 'source', 'online'].reduce<unknown>(
                (at, key) =>
                    typeof at === 'object' && at !== null
                        ? Object.getOwnPropertyDescriptor(at, key)?.value
                        : undefined,
                body
            );
            return { status: answer.status, online: online ?? false };
        } finally {
            await server.close();
            process.env = before;
        }
    };

    it.each([
        ['v2', undefined, false],
        ['v2', 'idle', false],
        ['v2', 'online', true],
        ['v4plus', undefined, false],
        ['v4plus', 'idle', false],
        ['v4plus', 'online', true],
    ])(
        'serves %s with STAND_IN_STREAM=%s, its video online %s',
        async (profile, stream, online) => {
            expect(await answerWith(profile, stream)).toEqual({ status: 200, online });
        }
    );

    it.each(['v2', 'v4plus'])('refuses to answer %s on any other stream', async (profile) => {
        expect((await answerWith(profile, 'live')).status).toBe(500);
    });
});
