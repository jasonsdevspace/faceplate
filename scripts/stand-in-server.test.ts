// @vitest-environment node

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import type { Profile } from '../src/stand-in/stand-in.ts';
import { createStandInServer } from './stand-in-server.mjs';

const profiles: readonly Profile[] = [v2, v4plus];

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

/** What the command prints and how it ends, given a STAND_IN_PROFILE, or none when undefined. */
const runCommand = async (profile: string | undefined) => {
    const env: NodeJS.ProcessEnv = { ...process.env, STAND_IN_PORT: '0' };
    delete env['STAND_IN_PROFILE'];
    if (profile !== undefined) env['STAND_IN_PROFILE'] = profile;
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
    if (typeof outcome === 'string') {
        const response = await fetch(`${outcome}/api/info`, {
            headers: { 'X-KVMD-User': 'admin', 'X-KVMD-Passwd': 'admin' },
        });
        model = await modelOf(response);
        child.kill();
    }
    const code = await exited;
    return { model, code, stderr };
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
