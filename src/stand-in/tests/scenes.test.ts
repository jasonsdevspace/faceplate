import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PASSWORD, USER } from '../login.ts';
import v2 from '../profiles/v2.json' with { type: 'json' };
import v4plus from '../profiles/v4plus.json' with { type: 'json' };
import { ONLINE, settingOf, SETTINGS, V4PLUS } from '../settings.ts';
import { createStandIn, type Profile, type Scene, type Session, withStream } from '../stand-in.ts';

/*
 * The recorded scenes: each answer, each event at its recorded time and not before, the answers
 * and opening events after it, the refusals, and the stand-in's own answer to a scene it holds no
 * recording of, in every profile and setting, on a fake clock.
 */

const BASE = 'http://pikvm.test';
const LOGIN = { 'X-KVMD-User': USER, 'X-KVMD-Passwd': PASSWORD };
const ENDPOINTS = Object.keys(v4plus.http);

const field = (value: unknown, ...path: string[]): unknown =>
    path.reduce<unknown>(
        (at, key) =>
            typeof at === 'object' && at !== null
                ? Object.getOwnPropertyDescriptor(at, key)?.value
                : undefined,
        value
    );

type StandIn = ReturnType<typeof createStandIn>;

const requestFor = (scene: Scene, headers: Record<string, string> = LOGIN) =>
    new Request(`${BASE}${scene.request.path}?${scene.request.query}`, {
        method: scene.request.method,
        headers,
    });

const read = async (standIn: StandIn, path: string): Promise<unknown> =>
    field(
        await (await standIn.fetch(new Request(`${BASE}${path}`, { headers: LOGIN }))).json(),
        'result'
    );

const sessionOf = (standIn: StandIn): Session => {
    const opened = standIn.connect(new Request(`${BASE}/api/ws`, { headers: LOGIN }));
    if (opened instanceof Response) throw new Error(`refused with ${opened.status}`);
    return opened;
};

/** The frames a session is sent from now on. */
const heard = (session: Session) => {
    const frames: string[] = [];
    const stop = session.listen((frame) => frames.push(frame));
    return { frames, stop };
};

const lastOf = (scene: Scene) => Math.max(0, ...scene.events.map(({ at }) => at));

const firstScene = (profile: Profile): Scene => {
    const [scene] = profile.scenes ?? [];
    if (!scene) throw new Error('no scene');
    return scene;
};

/** The scene "to an empty port" in a V4 Plus setting. */
const toEmpty = (profile: Profile): Scene => {
    const scene = profile.scenes?.find(({ name }) => name === 'to an empty port');
    if (!scene) throw new Error('no scene to an empty port');
    return scene;
};

/** An object's own entries, or none for any other value. */
const entriesOf = (value: unknown): [string, unknown][] =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.entries(value)
        : [];

/** `hid`'s state with a whole `hid` event merged in, two levels deep as kvmd sends the part. */
const withHid = (state: unknown, event: unknown) =>
    Object.fromEntries([
        ...entriesOf(state),
        ...entriesOf(event).map(([key, each]): [string, unknown] => [
            key,
            entriesOf(each).length > 0
                ? {
                      ...Object.fromEntries(entriesOf(field(state, key))),
                      ...Object.fromEntries(entriesOf(each)),
                  }
                : each,
        ]),
    ]);

/** Every path to a value in a JSON value that is not an object, with the value as JSON. */
const leaves = (value: unknown, path = ''): [string, string][] =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.entries(value).flatMap(([key, each]) => leaves(each, `${path}.${key}`))
        : [[path, JSON.stringify(value)]];

/** A Switch answer's result without its `summary`. */
const withoutSummary = (result: unknown) =>
    Object.entries(typeof result === 'object' && result !== null ? result : {}).filter(
        ([key]) => key !== 'summary'
    );

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

describe.each(SETTINGS)('the %s scenes', (_name, profile) => {
    const scenes = profile.scenes ?? [];

    it('are recorded', () => {
        expect(scenes.length).toBeGreaterThan(0);
    });

    it('play in recorded order, each event at its time and not a millisecond before, and leave /api/switch as the events say', async () => {
        const standIn = createStandIn(profile);
        const session = sessionOf(standIn);
        for (const scene of scenes) {
            const before = await read(standIn, '/api/switch');
            const sent: [number, string][] = [];
            const started = Date.now();
            const stop = session.listen((frame) => sent.push([Date.now() - started, frame]));
            const response = await standIn.fetch(requestFor(scene));
            expect(response.status).toBe(scene.answer.status);
            expect(await response.json()).toEqual(scene.answer.body);
            for (const { at } of scene.events) {
                await vi.advanceTimersByTimeAsync(at - (Date.now() - started) - 1);
                expect(sent.length).toBe(scene.events.filter((each) => each.at < at).length);
                await vi.advanceTimersByTimeAsync(1);
            }
            await vi.advanceTimersByTimeAsync(1000);
            stop();
            expect(sent).toEqual(
                scene.events.map(({ at, event_type, event }) => [
                    at,
                    JSON.stringify({ event_type, event }),
                ])
            );
            const after = await read(standIn, '/api/switch');
            const last = scene.events.findLast(({ event_type }) => event_type === 'switch');
            expect(field(after, 'summary')).toEqual(
                last ? field(last.event, 'summary') : field(before, 'summary')
            );
            expect(withoutSummary(after)).toEqual(withoutSummary(before));
        }
    });

    it.each([
        ['no login', {}, 401, 'UnauthorizedError'],
        ['a wrong login', { 'X-KVMD-User': USER, 'X-KVMD-Passwd': 'wrong' }, 403, 'ForbiddenError'],
    ])(
        'refuse a request with %s, sending nothing and changing nothing',
        async (_login, headers, status, error) => {
            const standIn = createStandIn(profile);
            const scene = firstScene(profile);
            const before = await read(standIn, '/api/switch');
            const { frames } = heard(sessionOf(standIn));
            const response = await standIn.fetch(requestFor(scene, headers));
            expect(response.status).toBe(status);
            expect(field(await response.json(), 'result', 'error')).toBe(error);
            await vi.advanceTimersByTimeAsync(lastOf(scene) + 1000);
            expect(frames).toEqual([]);
            expect(await read(standIn, '/api/switch')).toEqual(before);
        }
    );

    it.each([
        ['POST', 'port=7'],
        ['POST', 'port=x'],
        ['POST', ''],
        ['GET', 'port=0'],
    ])('answer %s %j, which no scene holds, with 501 NotRecordedError', async (method, query) => {
        const standIn = createStandIn(profile);
        const { frames } = heard(sessionOf(standIn));
        const response = await standIn.fetch(
            new Request(`${BASE}/api/switch/set_active?${query}`, { method, headers: LOGIN })
        );
        expect(response.status).toBe(501);
        const body: unknown = await response.json();
        expect(field(body, 'ok')).toBe(false);
        expect(field(body, 'result', 'error')).toBe('NotRecordedError');
        expect(field(body, 'result', 'error_msg')).toContain('/api/switch/set_active');
        await vi.advanceTimersByTimeAsync(5000);
        expect(frames).toEqual([]);
    });

    it('send every event to each socket listening, and none to one that stopped', async () => {
        const standIn = createStandIn(profile);
        const [first, second, stopped] = [1, 2, 3].map(() => heard(sessionOf(standIn)));
        stopped?.stop();
        const scene = firstScene(profile);
        await standIn.fetch(requestFor(scene));
        await vi.advanceTimersByTimeAsync(lastOf(scene) + 1);
        const expected = scene.events.map(({ event_type, event }) =>
            JSON.stringify({ event_type, event })
        );
        expect(first?.frames).toEqual(expected);
        expect(second?.frames).toEqual(expected);
        expect(stopped?.frames).toEqual([]);
    });

    it('stop every event still to come once closed', async () => {
        const standIn = createStandIn(profile);
        const before = await read(standIn, '/api/switch');
        const { frames } = heard(sessionOf(standIn));
        await standIn.fetch(requestFor(firstScene(profile)));
        standIn.close();
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(5000);
        expect(frames).toEqual([]);
        expect(await read(standIn, '/api/switch')).toEqual(before);
    });

    it('answer the snapshot 503, since no picture is kept, a known difference from an online device', async () => {
        const response = await createStandIn(profile).fetch(
            new Request(`${BASE}/api/streamer/snapshot`, { headers: LOGIN })
        );
        expect(response.status).toBe(503);
        expect(field(await response.json(), 'result', 'error')).toBe('UnavailableError');
    });
});

describe.each(SETTINGS.filter(([name]) => name.startsWith('v4plus')))(
    'the %s scene to an empty port',
    (name, profile) => {
        const played = async () => {
            const standIn = createStandIn(profile);
            await standIn.fetch(requestFor(toEmpty(profile)));
            await vi.advanceTimersByTimeAsync(lastOf(toEmpty(profile)) + 1);
            return standIn;
        };

        it('leaves /api/hid as its last hid event left it, the keyboard and mouse offline', async () => {
            const last = toEmpty(profile).events.findLast(({ event_type }) => event_type === 'hid');
            const before = await read(createStandIn(profile), '/api/hid');
            const hid = await read(await played(), '/api/hid');
            expect(hid).toEqual(withHid(before, last?.event));
            expect([field(hid, 'keyboard', 'online'), field(hid, 'mouse', 'online')]).toEqual([
                false,
                false,
            ]);
        });

        if (name.endsWith('online'))
            it('leaves the video offline', async () => {
                const streamer = await read(await played(), '/api/streamer');
                expect(field(streamer, 'streamer', 'source', 'online')).toBe(false);
            });

        it('opens a later socket on the whole Switch state at the new port', async () => {
            const standIn = await played();
            const frames = sessionOf(standIn).frames.map((frame): unknown => JSON.parse(frame));
            const opening = frames.find(
                (frame) =>
                    field(frame, 'event_type') === 'switch' &&
                    field(frame, 'event', 'model') !== undefined
            );
            expect(field(opening, 'event', 'summary')).toEqual(
                field(await read(standIn, '/api/switch'), 'summary')
            );
            expect(field(opening, 'event', 'summary', 'active_port')).toBe(1);
            expect(field(opening, 'event', 'model')).toEqual(
                field(await read(createStandIn(profile), '/api/switch'), 'model')
            );
        });

        // Every port the Computers screen can start from, asked for every port and one past the
        // last: a switch to another port is recorded from each, and so is port 1 asked from itself.
        const MATRIX = [0, 1, 2, 3].flatMap((from) =>
            [0, 1, 2, 3, 4].map(
                (to) => [from + 1, to, (to <= 3 && to !== from) || to + from === 0] as const
            )
        );
        it.each(MATRIX)(
            'from port %i answers port=%i with a scene: %s',
            async (from, to, recorded) => {
                const answer = profile.http['/api/switch'];
                if (!answer) throw new Error('no /api/switch');
                const result = Object.fromEntries(entriesOf(field(answer.body, 'result')));
                const at: Profile = {
                    ...profile,
                    http: {
                        ...profile.http,
                        '/api/switch': {
                            ...answer,
                            body: {
                                ok: true,
                                result: {
                                    ...result,
                                    summary: {
                                        active_port: from - 1,
                                        active_id: String(from),
                                        synced: true,
                                    },
                                },
                            },
                        },
                    },
                };
                const response = await createStandIn(at).fetch(
                    new Request(`${BASE}/api/switch/set_active?port=${to}`, {
                        method: 'POST',
                        headers: LOGIN,
                    })
                );
                expect(response.status).toBe(recorded ? 200 : 501);
            }
        );

        it('answers the same request again, from the port it left the Switch on, with 501', async () => {
            const standIn = await played();
            const response = await standIn.fetch(requestFor(toEmpty(profile)));
            expect(response.status).toBe(501);
        });

        it('answers the same request sent again before its first event with 501, as the Switch is going to that port', async () => {
            const standIn = createStandIn(profile);
            const { frames } = heard(sessionOf(standIn));
            expect((await standIn.fetch(requestFor(toEmpty(profile)))).status).toBe(200);
            expect((await standIn.fetch(requestFor(toEmpty(profile)))).status).toBe(501);
            await vi.advanceTimersByTimeAsync(lastOf(toEmpty(profile)) + 1);
            expect(frames).toHaveLength(toEmpty(profile).events.length);
        });

        it('plays a switch back sent before the first has finished as from the port the first goes to', async () => {
            const standIn = createStandIn(profile);
            const back = profile.scenes?.find(
                ({ name }) => name === 'to the port with a computer on'
            );
            if (!back) throw new Error('no scene back to the computer');
            await standIn.fetch(requestFor(toEmpty(profile)));
            expect((await standIn.fetch(requestFor(back))).status).toBe(200);
            await vi.advanceTimersByTimeAsync(Math.max(lastOf(toEmpty(profile)), lastOf(back)) + 1);
            expect(field(await read(standIn, '/api/switch'), 'summary')).toEqual(
                field(
                    back.events.findLast(({ event_type }) => event_type === 'switch')?.event,
                    'summary'
                )
            );
        });
    }
);

describe.each(Object.entries(ONLINE))('the %s online answers', (name, online) => {
    const idle = name === 'v2' ? v2 : v4plus;

    it.each(ENDPOINTS)(
        'differ from the idle ones at %s only where the patch names',
        async (path) => {
            const patched = leaves(field(online.http, path)).map(([at]) => at);
            const named = (at: string) =>
                patched.some((each) => at.startsWith(each) || each.startsWith(`${at}.`));
            const before = new Map(leaves(await read(createStandIn(idle), path)));
            const after = new Map(
                leaves(await read(createStandIn(settingOf(idle, 'online')), path))
            );
            const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
                (at) => before.get(at) !== after.get(at)
            );
            expect(changed.filter((at) => !named(`.result${at}`))).toEqual([]);
            expect(changed.length > 0).toBe(field(online.http, path) !== undefined);
        }
    );

    it('open the socket on the stream online, the other events as idle', () => {
        const opened = (profile: Profile) =>
            sessionOf(createStandIn(profile)).frames.map((frame): unknown => JSON.parse(frame));
        const idleFrames = opened(idle);
        const onlineFrames = opened(settingOf(idle, 'online'));
        const streamer = onlineFrames.find((frame) => field(frame, 'event_type') === 'streamer');
        expect(field(streamer, 'event', 'streamer', 'source', 'online')).toBe(true);
        expect(onlineFrames.filter((frame) => field(frame, 'event_type') !== 'streamer')).toEqual(
            idleFrames.filter((frame) => field(frame, 'event_type') !== 'streamer')
        );
    });
});

describe('a profile with no online answers', () => {
    it('refuses the online setting, naming the profile', () => {
        expect(() => withStream(v4plus, 'online')).toThrow(/\bv4plus\b/);
    });
});

describe('the idle and online settings', () => {
    it('hold the same requests from the same states', () => {
        const keys = (profile: Profile) =>
            (profile.scenes ?? []).map(({ request, given }) => JSON.stringify({ request, given }));
        const idle = settingOf(V4PLUS, 'idle');
        const online = settingOf(V4PLUS, 'online');
        expect(keys(online)).toEqual(keys(idle));
    });
});

describe('a profile with no online scenes', () => {
    it('keeps its idle ones online', () => {
        expect(settingOf(v2, 'online').scenes).toEqual(v2.scenes);
    });
});

describe('scenes a profile leaves out', () => {
    it('are loaded again by the next switch when a load fails, which then answers from them', async () => {
        const scenes = V4PLUS.scenes ?? [];
        let loads = 0;
        const later = () => {
            loads += 1;
            return loads === 1
                ? Promise.reject(new Error('the scenes did not load'))
                : Promise.resolve(scenes);
        };
        const standIn = createStandIn({ ...V4PLUS, scenes: [] }, later);
        const scene = toEmpty(V4PLUS);
        await expect(standIn.fetch(requestFor(scene))).rejects.toThrow('the scenes did not load');
        expect((await standIn.fetch(requestFor(scene))).status).toBe(200);
        expect(loads).toBe(2);
        standIn.close();
    });
});
