import { describe, expect, it } from 'vitest';

import { PASSWORD, TOKEN, USER } from '../login.ts';
import v2 from '../profiles/v2.json' with { type: 'json' };
import v4plus from '../profiles/v4plus.json' with { type: 'json' };
import { createStandIn, type Profile } from '../stand-in.ts';

const profiles: readonly Profile[] = [v2, v4plus];

const BASE = 'http://pikvm.test';

/** Every endpoint the stand-in answers behind a login. */
const ENDPOINTS = [
    '/api/info',
    '/api/streamer',
    '/api/streamer/snapshot',
    '/api/atx',
    '/api/gpio',
    '/api/msd',
    '/api/hid',
    '/api/switch',
    '/api/auth/check',
];

const UNAUTHORIZED = {
    ok: false,
    result: { error: 'UnauthorizedError', error_msg: 'Unauthorized' },
};
const FORBIDDEN = { ok: false, result: { error: 'ForbiddenError', error_msg: 'Forbidden' } };

const post = (profile: Profile, user: string, passwd: string) =>
    createStandIn(profile).fetch(
        new Request(`${BASE}/api/auth/login`, {
            method: 'POST',
            body: new URLSearchParams({ user, passwd }),
        })
    );

describe.each(profiles)('the login on the $name profile', (profile) => {
    const standIn = createStandIn(profile);
    const get = (path: string, headers: Record<string, string> = {}) =>
        standIn.fetch(new Request(`${BASE}${path}`, { headers }));

    it.each(ENDPOINTS)('refuses %s with no login, then a wrong one, as kvmd does', async (path) => {
        const none = await get(path);
        expect(none.status).toBe(401);
        expect(none.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
        expect(await none.json()).toEqual(UNAUTHORIZED);
        for (const headers of [
            { 'X-KVMD-User': USER, 'X-KVMD-Passwd': 'wrong' },
            { 'X-KVMD-User': 'wrong', 'X-KVMD-Passwd': PASSWORD },
            { 'X-KVMD-User': USER },
        ]) {
            const wrong = await get(path, headers);
            expect(wrong.status).toBe(403);
            expect(await wrong.json()).toEqual(FORBIDDEN);
        }
    });

    it('accepts the login by its headers, and by the session cookie alone', async () => {
        const byHeaders = await get('/api/info', {
            'X-KVMD-User': USER,
            'X-KVMD-Passwd': PASSWORD,
        });
        expect(byHeaders.status).toBe(200);
        const byCookie = await get('/api/info', { Cookie: `theme=dark; auth_token=${TOKEN}` });
        expect(byCookie.status).toBe(200);
    });

    it('refuses a made-up token, and a wrong user in the headers beside a good cookie', async () => {
        const madeUp = await get('/api/info', { Cookie: `auth_token=${'f'.repeat(64)}` });
        expect(madeUp.status).toBe(403);
        expect(await madeUp.json()).toEqual(FORBIDDEN);
        const both = await get('/api/info', {
            Cookie: `auth_token=${TOKEN}`,
            'X-KVMD-User': 'wrong',
            'X-KVMD-Passwd': PASSWORD,
        });
        expect(both.status).toBe(403);
    });

    it('sets the session cookie for a good login posted, and none for a wrong one', async () => {
        const good = await post(profile, USER, PASSWORD);
        expect(good.status).toBe(200);
        expect(await good.json()).toEqual({ ok: true, result: {} });
        expect(good.headers.getSetCookie()).toEqual([
            `auth_token=${TOKEN}; HttpOnly; Path=/; SameSite=Strict`,
        ]);
        for (const [user, passwd] of [
            [USER, 'wrong'],
            ['wrong', PASSWORD],
            ['', ''],
        ] as const) {
            const wrong = await post(profile, user, passwd);
            expect(wrong.status).toBe(403);
            expect(await wrong.json()).toEqual(FORBIDDEN);
            expect(wrong.headers.getSetCookie()).toEqual([]);
        }
    });

    it('refuses a login posted with no form', async () => {
        const response = await standIn.fetch(
            new Request(`${BASE}/api/auth/login`, { method: 'POST' })
        );
        expect(response.status).toBe(403);
        expect(response.headers.getSetCookie()).toEqual([]);
    });

    it('refuses a socket with no login, then a wrong one, and answers an unknown path with 404', async () => {
        const open = (path: string, headers: Record<string, string> = {}) =>
            standIn.connect(new Request(`${BASE}${path}`, { headers }));
        const none = open('/api/ws');
        const wrong = open('/api/ws', { Cookie: `auth_token=${'f'.repeat(64)}` });
        const unknown = open('/api/nothing', { Cookie: `auth_token=${TOKEN}` });
        expect(none instanceof Response && none.status).toBe(401);
        expect(wrong instanceof Response && wrong.status).toBe(403);
        expect(unknown instanceof Response && unknown.status).toBe(404);
        expect(none instanceof Response && (await none.json())).toEqual(UNAUTHORIZED);
    });
});
