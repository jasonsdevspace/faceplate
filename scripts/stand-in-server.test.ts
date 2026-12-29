// @vitest-environment node

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import { V4PLUS } from '../src/stand-in/settings.ts';
import type { Profile } from '../src/stand-in/stand-in.ts';
import { createStandInServer, standInHandlers, streamNamed } from './stand-in-server.mjs';

const profiles: readonly Profile[] = [v2, V4PLUS];

/** An object's own field, read without a cast. */
const field = (value: unknown, ...path: string[]): unknown =>
    path.reduce<unknown>(
        (at, key) =>
            typeof at === 'object' && at !== null
                ? Object.getOwnPropertyDescriptor(at, key)?.value
                : undefined,
        value
    );

/** The device model an `/api/info` answer names. */
const modelOf = async (response: Response): Promise<unknown> =>
    field(await response.json(), 'result', 'hw', 'platform', 'model');

const COMMAND = fileURLToPath(new URL('stand-in-server.mjs', import.meta.url));

/** The session cookie a good login posted through the server sets, with its attributes. */
const logIn = async (base: string): Promise<string> => {
    const response = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        body: new URLSearchParams({ user: 'admin', passwd: 'admin' }),
    });
    expect(response.status).toBe(200);
    const [cookie, ...others] = response.headers.getSetCookie();
    expect(others).toEqual([]);
    return cookie ?? '';
};

/** The text frames a socket receives until it has `count`, then how it closes after closing at 1000. */
const openingOf = async (url: string, cookie: string, count: number) => {
    const socket = new WebSocket(url, { headers: { Cookie: cookie } });
    const frames: string[] = [];
    socket.on('message', (data, isBinary) => {
        if (!isBinary && Buffer.isBuffer(data)) frames.push(data.toString());
        if (frames.length === count) socket.close(1000);
    });
    const code = await new Promise<number>((resolve) => socket.on('close', resolve));
    return { frames, code };
};

/** How a socket's upgrade is answered when the server refuses it. */
const refusalOf = (url: string, headers: Record<string, string>) => {
    const socket = new WebSocket(url, { headers });
    return new Promise<number | undefined>((resolve) => {
        socket.on('unexpected-response', (_request, response) => {
            response.resume();
            resolve(response.statusCode);
        });
        socket.on('open', () => {
            socket.terminate();
            resolve(101);
        });
    });
};

describe.each(profiles)('the stand-in server on the $name profile', (profile) => {
    const server = createStandInServer(profile);
    let base = '';
    let sockets = '';

    beforeAll(async () => {
        server.listen(0, 'localhost');
        await once(server, 'listening');
        const address = server.address();
        const port = typeof address === 'object' && address !== null ? address.port : 0;
        base = `http://localhost:${port}`;
        sockets = `ws://localhost:${port}`;
    });

    afterAll(async () => {
        server.closeAllConnections();
        server.close();
        await once(server, 'close');
    });

    it('sets the session cookie as kvmd does, then answers by the cookie alone', async () => {
        const cookie = await logIn(base);
        expect(cookie.split('; ').slice(1).sort()).toEqual([
            'HttpOnly',
            'Path=/',
            'SameSite=Strict',
        ]);
        const response = await fetch(`${base}/api/info`, {
            headers: { Cookie: cookie.split(';')[0] ?? '' },
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
        expect(await modelOf(response)).toBe(profile.name);
    });

    it('opens a socket with the cookie, sends the opening frames in order, and closes cleanly', async () => {
        const cookie = (await logIn(base)).split(';')[0] ?? '';
        const { frames, code } = await openingOf(
            `${sockets}/api/ws`,
            cookie,
            profile.events.length
        );
        expect(frames.map((frame): unknown => JSON.parse(frame))).toEqual(profile.events);
        expect(code).toBe(1000);
    });

    it('answers a ping event and the binary ping on the socket', async () => {
        const cookie = (await logIn(base)).split(';')[0] ?? '';
        const socket = new WebSocket(`${sockets}/api/ws`, { headers: { Cookie: cookie } });
        const replies: (string | number[])[] = [];
        const done = new Promise<void>((resolve) => {
            socket.on('message', (data, isBinary) => {
                const bytes = Buffer.isBuffer(data) ? data : Buffer.alloc(0);
                const text = bytes.toString();
                if (isBinary) replies.push([...bytes]);
                else if (text.includes('"pong"')) replies.push(text);
                if (replies.length === 2) resolve();
            });
        });
        await once(socket, 'open');
        socket.send(JSON.stringify({ event_type: 'ping', event: {} }));
        socket.send(new Uint8Array([0]));
        await done;
        socket.close(1000);
        expect(replies).toHaveLength(2);
        expect(replies).toContainEqual([255]);
        expect(replies).toContainEqual(JSON.stringify({ event_type: 'pong', event: {} }));
    });

    it('refuses an upgrade with no login, and answers one on an unknown path with 404', async () => {
        const cookie = (await logIn(base)).split(';')[0] ?? '';
        expect(await refusalOf(`${sockets}/api/ws`, {})).toBe(401);
        expect(await refusalOf(`${sockets}/api/nothing`, { Cookie: cookie })).toBe(404);
    });
});

/**
 * What the command prints and how it ends, given a STAND_IN_PROFILE and a STAND_IN_STREAM, each
 * left unset when undefined.
 */
const runCommand = async (profile: string | undefined, port = '0', stream?: string) => {
    const env: NodeJS.ProcessEnv = { ...process.env, STAND_IN_PORT: port };
    delete env['STAND_IN_PROFILE'];
    delete env['STAND_IN_STREAM'];
    if (profile !== undefined) env['STAND_IN_PROFILE'] = profile;
    if (stream !== undefined) env['STAND_IN_STREAM'] = stream;
    const child = spawn(process.execPath, [COMMAND], { env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));
    const served = new Promise<string>((resolve) => {
        child.stdout.on('data', () => {
            const address = /http:\/\/localhost:\d+/.exec(stdout)?.[0];
            if (address) resolve(address);
        });
    });
    const outcome = await Promise.race([served, exited.then(() => null)]);
    let model: unknown;
    let video: unknown;
    if (typeof outcome === 'string') {
        const headers = { 'X-KVMD-User': 'admin', 'X-KVMD-Passwd': 'admin' };
        model = await modelOf(await fetch(`${outcome}/api/info`, { headers }));
        video = field(
            await (await fetch(`${outcome}/api/streamer`, { headers })).json(),
            'result',
            'streamer',
            'source',
            'online'
        );
        child.kill();
    }
    const code = await exited;
    return { model, video, code, stderr };
};

describe('the stand-in command', () => {
    it.each([
        ['v2', 'v2'],
        ['v4plus', 'v4plus'],
        [undefined, 'v4plus'],
    ])('serves STAND_IN_PROFILE=%s as the %s profile', async (value, model) => {
        expect((await runCommand(value)).model).toBe(model);
    });

    it('stops on any other profile with a message naming both', async () => {
        const { code, stderr, model } = await runCommand('v3');
        expect(model).toBeUndefined();
        expect(code).toBe(1);
        expect(stderr).toMatch(/\bv2\b/);
        expect(stderr).toMatch(/\bv4plus\b/);
    });
});

describe("the stand-in command's stream", () => {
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
            const { model, video } = await runCommand(profile, '0', stream);
            expect(model).toBe(profile);
            // The V2's idle stream sends no state at all.
            expect(video ?? false).toBe(online);
        }
    );

    it.each(['v2', 'v4plus'])(
        'stops on any other stream for %s with a message naming both',
        async (profile) => {
            const { code, stderr, model } = await runCommand(profile, '0', 'live');
            expect(model).toBeUndefined();
            expect(code).toBe(1);
            expect(stderr).toMatch(/\bidle\b/);
            expect(stderr).toMatch(/\bonline\b/);
        }
    );
});

describe("the stand-in command's port", () => {
    it.each(['http', '-1', '1.5', '65536', '99999999', ''])(
        'stops on STAND_IN_PORT=%j with a message naming it',
        async (port) => {
            const { code, stderr, model } = await runCommand('v2', port);
            expect(model).toBeUndefined();
            expect(code).toBe(1);
            expect(stderr).toMatch(/^STAND_IN_PORT is .* from 0 to 65535/);
            expect(stderr).not.toMatch(/^\s+at /m);
        }
    );
});

/** How a server answers a request that a web `Request` cannot hold, written by hand. */
const statusOf = (port: number, method: string, host: string) =>
    new Promise<number | undefined>((resolve, reject) => {
        const sent = request(
            {
                port,
                host: 'localhost',
                method,
                path: '/api/info',
                setHost: false,
                headers: { Host: host },
            },
            (response) => {
                response.resume();
                resolve(response.statusCode);
            }
        );
        sent.on('error', reject);
        sent.end();
    });

/** Starts a server on a free port, and returns the port. */
const listening = async (server: ReturnType<typeof createServer>) => {
    server.listen(0, 'localhost');
    await once(server, 'listening');
    const address = server.address();
    return typeof address === 'object' && address !== null ? address.port : 0;
};

describe('a request the stand-in cannot read', () => {
    it.each([
        ['the method TRACE', 'TRACE', 'localhost'],
        ['the host [', 'GET', '['],
    ])('answers %s with 400, and keeps serving', async (_case, method, host) => {
        const server = createStandInServer(v4plus);
        const port = await listening(server);
        expect(await statusOf(port, method, host)).toBe(400);
        expect(await statusOf(port, 'GET', 'localhost')).toBe(401);
        server.close();
    });

    it('hands the error to next when mounted', async () => {
        const { handleRequest } = standInHandlers(v4plus);
        const errors: unknown[] = [];
        const server = createServer((incoming, outgoing) => {
            void handleRequest(incoming, outgoing, (error?: unknown) => {
                errors.push(error);
                outgoing.statusCode = 500;
                outgoing.end();
            });
        });
        const port = await listening(server);
        expect(await statusOf(port, 'TRACE', 'localhost')).toBe(500);
        expect(errors).toHaveLength(1);
        expect(errors[0]).toBeInstanceOf(Error);
        server.close();
    });

    it('ends an upgrade it cannot read without upgrading, and keeps serving', async () => {
        const server = createStandInServer(v4plus);
        const port = await listening(server);
        const socket = connect(port, 'localhost');
        let received = '';
        socket.on('data', (chunk: Buffer) => (received += chunk.toString()));
        socket.write(
            [
                'GET /api/ws HTTP/1.1',
                'Host: [',
                'Connection: Upgrade',
                'Upgrade: websocket',
                'Sec-WebSocket-Version: 13',
                'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
                '',
                '',
            ].join('\r\n')
        );
        await once(socket, 'close');
        expect(received).not.toMatch(/^HTTP\/1\.1 101/);
        expect(await statusOf(port, 'GET', 'localhost')).toBe(401);
        server.close();
    });
});

/** A socket opened with the cookie, and the text frames it has had. */
const socketOn = async (base: string, cookie: string) => {
    const socket = new WebSocket(`${base.replace('http', 'ws')}/api/ws`, {
        headers: { Cookie: cookie },
    });
    const frames: string[] = [];
    const waiting = new Set<() => void>();
    socket.on('message', (data, isBinary) => {
        if (!isBinary && Buffer.isBuffer(data)) frames.push(data.toString());
        for (const check of waiting) check();
    });
    await once(socket, 'open');
    /** Resolves once the socket has had `count` frames. */
    const until = (count: number) =>
        new Promise<void>((resolve) => {
            const check = () => {
                if (frames.length < count) return;
                waiting.delete(check);
                resolve();
            };
            waiting.add(check);
            check();
        });
    return { socket, frames, until };
};

describe.each(['idle', 'online'])('a scene through the stand-in server on v4plus, %s', (stream) => {
    const profile = streamNamed(V4PLUS, stream);
    const server = createStandInServer(profile);
    let base = '';
    const [scene] = profile.scenes ?? [];

    beforeAll(async () => {
        server.listen(0, 'localhost');
        await once(server, 'listening');
        const address = server.address();
        base = `http://localhost:${typeof address === 'object' && address ? address.port : 0}`;
    });
    afterAll(() => new Promise((resolve) => server.close(resolve)));

    it('sends its events to every socket open in recorded order, none to one closed, then answers the new port', async () => {
        if (!scene) throw new Error('no scene');
        const cookie = (await logIn(base)).split(';')[0] ?? '';
        const opening = profile.events.length;
        const [first, second, closed] = await Promise.all(
            [1, 2, 3].map(() => socketOn(base, cookie))
        );
        if (!first || !second || !closed) throw new Error('no socket');
        await Promise.all([first, second, closed].map(({ until }) => until(opening)));
        closed.socket.close(1000);
        await once(closed.socket, 'close');
        const response = await fetch(`${base}${scene.request.path}?${scene.request.query}`, {
            method: 'POST',
            headers: { Cookie: cookie },
        });
        expect(response.status).toBe(200);
        const expected = scene.events.map(({ event_type, event }) =>
            JSON.stringify({ event_type, event })
        );
        await Promise.all([first, second].map(({ until }) => until(opening + expected.length)));
        for (const { socket } of [first, second]) socket.close(1000);
        expect([first, second, closed].map(({ frames }) => frames.slice(opening))).toEqual([
            expected,
            expected,
            [],
        ]);
        const after = await (
            await fetch(`${base}/api/switch`, { headers: { Cookie: cookie } })
        ).json();
        expect(field(after, 'result', 'summary', 'active_port')).toBe(1);
    }, 10_000);
});
