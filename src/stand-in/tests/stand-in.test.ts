import { describe, expect, it } from 'vitest';

import { PASSWORD, USER } from '../login.ts';
import v2 from '../profiles/v2.json' with { type: 'json' };
import v4plus from '../profiles/v4plus.json' with { type: 'json' };
import { settingOf, SETTINGS, STREAMS } from '../settings.ts';
import { createStandIn, type Profile, type Session } from '../stand-in.ts';

const BASE = 'http://pikvm.test';
const LOGIN = { 'X-KVMD-User': USER, 'X-KVMD-Passwd': PASSWORD };

const get = (profile: Profile, path: string) =>
    createStandIn(profile).fetch(new Request(`${BASE}${path}`, { headers: LOGIN }));

/** An object's own field, read without a cast. */
const field = (value: unknown, ...path: string[]): unknown =>
    path.reduce<unknown>(
        (at, key) =>
            typeof at === 'object' && at !== null
                ? Object.getOwnPropertyDescriptor(at, key)?.value
                : undefined,
        value
    );

const resultOf = async (response: Response): Promise<unknown> =>
    field(await response.json(), 'result');

const sessionOf = (profile: Profile): Session => {
    const opened = createStandIn(profile).connect(
        new Request(`${BASE}/api/ws`, { headers: LOGIN })
    );
    if (opened instanceof Response) throw new Error(`refused with ${opened.status}`);
    return opened;
};

/** The endpoints the dashboard reads, each with the fields of its result it reads. */
const endpoints: Record<string, readonly string[][]> = {
    '/api/info': [
        ['hw', 'platform', 'model'],
        ['meta', 'server', 'host'],
        ['system', 'kvmd', 'version'],
        ['fan', 'monitored'],
    ],
    '/api/streamer': [['features'], ['params'], ['streamer']],
    '/api/atx': [['enabled'], ['busy'], ['leds', 'power'], ['leds', 'hdd']],
    '/api/gpio': [
        ['model', 'scheme'],
        ['state', 'inputs'],
        ['state', 'outputs'],
    ],
    '/api/msd': [['enabled'], ['online'], ['busy'], ['drive'], ['storage']],
    '/api/hid': [['enabled'], ['online'], ['keyboard', 'online'], ['mouse', 'online']],
    '/api/switch': [['model', 'ports'], ['summary', 'active_port'], ['edids']],
};

describe.each(SETTINGS)('the stand-in on the %s profile', (_name, profile) => {
    it.each(Object.entries(endpoints))('answers %s as kvmd does', async (path, fields) => {
        const response = await get(profile, path);
        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
        const body: unknown = await response.json();
        expect(field(body, 'ok')).toBe(true);
        expect(fields.filter((at) => field(field(body, 'result'), ...at) === undefined)).toEqual(
            []
        );
    });

    it('answers a snapshot with the idle stream refusal', async () => {
        const response = await get(profile, '/api/streamer/snapshot');
        expect(response.status).toBe(503);
        expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
        expect(await response.json()).toEqual({
            ok: false,
            result: { error: 'UnavailableError', error_msg: 'Service Unavailable' },
        });
    });

    it('answers a path it does not know with 404, and a known one with a query string', async () => {
        const unknown = await get(profile, '/api/nothing');
        expect(unknown.status).toBe(404);
        expect(unknown.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
        expect(await unknown.text()).toBe('404: Not Found');
        // The router answers before the login is checked, as kvmd's does.
        const anonymous = await createStandIn(profile).fetch(new Request(`${BASE}/api/nothing`));
        expect(anonymous.status).toBe(404);
        const queried = await get(profile, '/api/info?fields=hw');
        expect(queried.status).toBe(200);
        expect(await queried.json()).toEqual(await (await get(profile, '/api/info')).json());
    });

    it('answers a path that only an object inherits with 404', async () => {
        expect((await get(profile, '/constructor')).status).toBe(404);
    });

    it('opens a socket with the opening events as JSON text, in the profile order', () => {
        const { frames } = sessionOf(profile);
        expect(frames.map((frame): unknown => JSON.parse(frame))).toEqual(profile.events);
        expect(new Set(profile.events.map((event) => event.event_type))).toEqual(
            new Set([
                'loop',
                'clients',
                'gpio',
                'atx',
                'msd',
                'ocr',
                'streamer',
                'info',
                'hid_keymaps',
                'switch',
                'hid',
                'alerts',
            ])
        );
    });

    it('answers a ping event with a pong, and the binary ping with 255', () => {
        const session = sessionOf(profile);
        expect(session.receive(JSON.stringify({ event_type: 'ping', event: {} }))).toBe(
            JSON.stringify({ event_type: 'pong', event: {} })
        );
        expect(session.receive(new Uint8Array([0]))).toEqual(new Uint8Array([255]));
        expect(session.receive(JSON.stringify({ event_type: 'other', event: {} }))).toBeUndefined();
        expect(session.receive('not json')).toBeUndefined();
    });
});

describe('what a device has', () => {
    it.each(
        STREAMS.flatMap((stream) =>
            (
                [
                    [v2, 'v2', 0, false],
                    [v4plus, 'v4plus', 4, true],
                ] as const
            ).map(([profile, ...rest]) => [stream, settingOf(profile, stream), ...rest] as const)
        )
    )(
        '%s, on %#, model %s, %i Switch ports and fan monitored %s',
        async (_stream, profile: Profile, model, ports, fan) => {
            const info = await resultOf(await get(profile, '/api/info'));
            const atx = await resultOf(await get(profile, '/api/atx'));
            const listed = field(
                await resultOf(await get(profile, '/api/switch')),
                'model',
                'ports'
            );
            expect(field(info, 'hw', 'platform', 'model')).toBe(model);
            expect(Array.isArray(listed) ? listed.length : undefined).toBe(ports);
            expect(field(info, 'fan', 'monitored')).toBe(fan);
            expect(field(atx, 'enabled')).toBe(true);
        }
    );
});
