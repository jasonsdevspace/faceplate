import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket as NodeSocket } from 'ws';

import { createStandInServer } from '../../../scripts/stand-in-server.mjs';
import { InPageSocket, inPageTransport } from '../../demo/in-page.ts';
import { PASSWORD, USER } from '../../stand-in/login.ts';
import v2 from '../../stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../../stand-in/profiles/v4plus.json' with { type: 'json' };
import { createStandIn, type Profile } from '../../stand-in/stand-in.ts';
import {
    createKvmdClient,
    hostOf,
    INFO_DEADLINE,
    type KvmdSocket,
    type KvmdSocketEvents,
    type KvmdTransport,
    versionOf,
} from '../kvmd.ts';
import {
    createDeviceStore,
    type DeviceStore,
    FIRST_WAIT,
    isFields,
    LONGEST_WAIT,
    type PartName,
    PARTS,
    PING_EVERY,
    PONG_DEADLINE,
    storeFrom,
} from '../live.ts';
import { BACK, LOST, QUIET, start } from './harness.ts';

/*
 * The store and the socket's upkeep: the opening events of both profiles through the demo's
 * transport and the stand-in's Node server with its cookie, and every timing and merge rule on a
 * socket the test drives, on a fake clock.
 */

const PROFILES: [string, Profile][] = [
    ['v2', v2],
    ['v4plus', v4plus],
];

const reversed = (profile: Profile): Profile => ({
    ...profile,
    events: [...profile.events].reverse(),
});

const ORDERS: [string, (profile: Profile) => Profile][] = [
    ['recorded', (profile) => profile],
    ['reverse', reversed],
];

/** The store a profile's opening events come to: each part as sent, and every info field. */
const expectedOf = (profile: Profile) => {
    const info: Record<string, unknown> = {};
    const parts: Record<string, unknown> = {};
    for (const { event_type, event } of profile.events)
        if (event_type === 'info') Object.assign(info, event);
        else if (PARTS.some((part) => part === event_type)) parts[event_type] = event;
    return { ...parts, info };
};

/** Every page load's signal, aborted once its test ends, so no socket outlives its test. */
const controllers: AbortController[] = [];
const signal = () => {
    const controller = new AbortController();
    controllers.push(controller);
    return controller;
};

afterEach(() => {
    for (const controller of controllers.splice(0)) controller.abort();
    vi.useRealTimers();
});

/** Waits until the store holds every info field and part the profile's opening sends. */
const opened = (store: DeviceStore, profile: Profile) =>
    vi.waitFor(() => expect(store.get()).toEqual(expectedOf(profile)), { timeout: 2000 });

/** A Node stand-in server on a port, logged in, with the transport a browser would be. */
const nodeServer = async (profile: Profile, port = 0) => {
    const server = createStandInServer(profile);
    await new Promise<void>((resolve) => server.listen(port, 'localhost', resolve));
    const address = server.address();
    const at = typeof address === 'object' && address ? address.port : 0;
    const base = new URL(`http://localhost:${at}/`);
    const login = await fetch(new URL('api/auth/login', base), {
        method: 'POST',
        body: new URLSearchParams({ user: USER, passwd: PASSWORD }),
    });
    const session = { cookie: login.headers.getSetCookie()[0]?.split(';')[0] ?? '' };
    // Node keeps no cookie jar, so the test carries the cookie a browser would.
    const transport: KvmdTransport = {
        fetch: (request) => {
            const headers = new Headers(request.headers);
            headers.set('Cookie', session.cookie);
            return fetch(new Request(request, { headers }));
        },
        openSocket: (url) => new NodeSocket(url, { headers: { Cookie: session.cookie } }),
        base,
    };
    return { server, port: at, session, transport };
};

type StandInServer = Awaited<ReturnType<typeof nodeServer>>['server'];

const stop = (server: StandInServer) =>
    new Promise<void>((resolve) => server.close(() => resolve()));

describe.each(PROFILES)('the %s profile', (_name, profile) => {
    describe.each(ORDERS)('its opening events in the %s order', (_order, order) => {
        it('fill the store through the demo transport', async () => {
            const client = createKvmdClient(inPageTransport(order(profile)));
            const store = storeFrom(await client.info());
            start(client, store, signal().signal);
            await opened(store, profile);
        });

        it("fill the store through the stand-in's Node server with its cookie", async () => {
            const { server, transport } = await nodeServer(order(profile));
            const client = createKvmdClient(transport);
            const store = storeFrom(await client.info());
            const load = signal();
            start(client, store, load.signal);
            await opened(store, profile);
            load.abort();
            await stop(server);
        });
    });

    it.each<[string, () => Promise<{ transport: KvmdTransport; done: () => Promise<void> }>]>([
        [
            'the demo transport',
            () =>
                Promise.resolve({
                    transport: inPageTransport(profile),
                    done: () => Promise.resolve(),
                }),
        ],
        [
            "the stand-in's Node server",
            async () => {
                const { server, transport } = await nodeServer(profile);
                return { transport, done: () => stop(server) };
            },
        ],
    ])('answers a ping with a pong through %s', async (_through, make) => {
        const { transport, done } = await make();
        const socket = createKvmdClient(transport).openEvents();
        const pong = new Promise<unknown>((resolve) => {
            socket.addEventListener('message', ({ data }) => {
                if (typeof data !== 'string' && !Buffer.isBuffer(data)) return;
                const parsed: unknown = JSON.parse(String(data));
                if (isFields(parsed) && parsed['event_type'] === 'pong') resolve(parsed);
            });
        });
        socket.addEventListener('open', () =>
            socket.send(JSON.stringify({ event_type: 'ping', event: {} }))
        );
        expect(await pong).toEqual({ event_type: 'pong', event: {} });
        socket.close();
        await done();
    });

    it('opens again after a dropped link with its cookie, and holds the whole store', async () => {
        const { server, transport } = await nodeServer(profile);
        const client = createKvmdClient(transport);
        const store = storeFrom(await client.info());
        const load = signal();
        const live = start(client, store, load.signal);
        await opened(store, profile);
        await vi.waitFor(() => expect(live.links).toContain('live'));
        live.links.length = 0;
        server.closeSockets();
        await vi.waitFor(() => expect(live.links).toEqual(['closed', 'live']), { timeout: 4000 });
        expect(store.get()).toEqual(expectedOf(profile));
        expect(live.ended()).toBe(0);
        load.abort();
        await stop(server);
    });

    it("opens PiKVM's login after a kvmd restart, which ends the session", async () => {
        const { server, transport, session, port } = await nodeServer(profile);
        const client = createKvmdClient(transport);
        const store = storeFrom(await client.info());
        const live = start(client, store, signal().signal);
        await opened(store, profile);
        session.cookie = '';
        await stop(server);
        const again = createStandInServer(profile);
        await new Promise<void>((resolve) => again.listen(port, 'localhost', resolve));
        await vi.waitFor(() => expect(live.ended()).toBe(1), { timeout: 4000 });
        await stop(again);
    });

    it("opens PiKVM's login once the demo's socket and check are refused", async () => {
        const standIn = createStandIn(profile);
        const client = createKvmdClient({
            ...inPageTransport(profile),
            fetch: (request) => standIn.fetch(request),
            openSocket: (url) => new InPageSocket(standIn, url, (request) => request),
        });
        const live = start(client, createDeviceStore(), signal().signal);
        await vi.waitFor(() => expect(live.ended()).toBe(1), { timeout: 3000 });
    });
});

/** A socket the test drives, which records what the client sends it. */
class DrivenSocket implements KvmdSocket {
    readonly sent: string[] = [];
    readonly listeners: {
        [K in keyof KvmdSocketEvents]: ((event: KvmdSocketEvents[K]) => void)[];
    } = { open: [], message: [], close: [], error: [] };
    closed = false;
    readonly url: URL;
    constructor(url: URL) {
        this.url = url;
    }
    addEventListener<K extends keyof KvmdSocketEvents>(
        type: K,
        listener: (event: KvmdSocketEvents[K]) => void
    ) {
        this.listeners[type].push(listener);
    }
    send(data: string) {
        this.sent.push(data);
    }
    close() {
        this.closed = true;
    }
    open() {
        for (const listener of this.listeners.open) listener({});
    }
    receive(data: unknown) {
        for (const listener of this.listeners.message) listener({ data });
    }
    event(event_type: string, event: unknown) {
        this.receive(JSON.stringify({ event_type, event }));
    }
    pong() {
        this.event('pong', {});
    }
    hangUp() {
        for (const listener of this.listeners.close) listener({});
    }
    fail() {
        for (const listener of this.listeners.error) listener({});
    }
}

const OK = () => new Response('{"ok":true,"result":{}}');

/** A client whose sockets the test drives, with each check answered by `checks`. */
const driven = (checks: (request: Request) => Response | Promise<Response> = OK) => {
    const sockets: DrivenSocket[] = [];
    const fetched = vi.fn((request: Request) => Promise.resolve(checks(request)));
    const client = createKvmdClient({
        fetch: fetched,
        openSocket: (url) => {
            const socket = new DrivenSocket(url);
            sockets.push(socket);
            return socket;
        },
        base: new URL('http://pikvm.test/'),
    });
    const socket = (at: number) => {
        const found = sockets[at];
        if (!found) throw new Error(`no socket ${at}`);
        return found;
    };
    return { client, sockets, socket, fetched };
};

/** What kvmd sends a new socket, as the V2 recorded it: each part's whole state, `info` by field. */
const OPENING = v2.events.flatMap(({ event_type, event }) => {
    const part = PARTS.find((name) => name === event_type);
    return part && isFields(event) ? [{ part, event }] : [];
});

/** The name of each whole state in `OPENING`, `info` by field and every other part whole. */
const nameOf = ({ part, event }: (typeof OPENING)[number]) =>
    part === 'info' ? `info.${Object.keys(event).join()}` : part;

/** Sends a socket what kvmd sends a new one, leaving out the whole states named. */
const sendFields = (socket: DrivenSocket, ...without: string[]) => {
    for (const opening of OPENING)
        if (!without.includes(nameOf(opening))) socket.event(opening.part, opening.event);
};

/** A page whose events the test fires, each by its name. */
const firedPage = () => {
    type Fired = 'visible' | 'offline' | 'online';
    const listeners: Record<Fired, (() => void)[]> = { visible: [], offline: [], online: [] };
    const on = (name: Fired) => (listener: () => void) => {
        listeners[name].push(listener);
        return () => {
            listeners[name] = listeners[name].filter((each) => each !== listener);
        };
    };
    return {
        page: { onVisible: on('visible'), onOffline: on('offline'), onOnline: on('online') },
        fire: (name: Fired) => {
            for (const listener of listeners[name]) listener();
        },
    };
};

/**
 * Opens a socket, sends its fields and holds it: the pong to the ping sent as it opened, then the
 * pong to the ping sent after the last field.
 */
const hold = (socket: DrivenSocket) => {
    socket.open();
    sendFields(socket);
    socket.pong();
    socket.pong();
};

describe('the socket', () => {
    it('is opened at api/ws with stream=0, so the dashboard counts as no viewer', () => {
        const { client, socket } = driven();
        start(client, createDeviceStore(), signal().signal);
        expect(socket(0).url.pathname).toBe('/api/ws');
        expect(socket(0).url.protocol).toBe('ws:');
        expect(socket(0).url.searchParams.get('stream')).toBe('0');
    });
});

describe('the keepalive', () => {
    it('sends no ping before the socket opens, one as it opens, and the next at PING_EVERY after a pong', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        start(client, createDeviceStore(), signal().signal);
        expect(socket(0).sent).toEqual([]);
        socket(0).open();
        expect(socket(0).sent.map((sent): unknown => JSON.parse(sent))).toEqual([
            { event_type: 'ping', event: {} },
        ]);
        socket(0).pong();
        await vi.advanceTimersByTimeAsync(PING_EVERY - 1);
        expect(socket(0).sent).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(socket(0).sent).toHaveLength(2);
    });

    it('starts no second ping loop for a stray pong', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        start(client, createDeviceStore(), signal().signal);
        socket(0).open();
        socket(0).pong();
        socket(0).pong();
        await vi.advanceTimersByTimeAsync(PING_EVERY);
        expect(socket(0).sent).toHaveLength(2);
    });

    it('ends a socket that never opens at the pong deadline', async () => {
        vi.useFakeTimers();
        const { client, socket, fetched } = driven();
        start(client, createDeviceStore(), signal().signal);
        await vi.advanceTimersByTimeAsync(PONG_DEADLINE - 1);
        expect(socket(0).closed).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(socket(0).closed).toBe(true);
        await vi.advanceTimersByTimeAsync(FIRST_WAIT);
        expect(fetched).toHaveBeenCalledTimes(1);
    });

    it('ends a socket PONG_DEADLINE after a later ping that is never answered, and not before', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        start(client, createDeviceStore(), signal().signal);
        socket(0).open();
        socket(0).pong();
        await vi.advanceTimersByTimeAsync(PING_EVERY);
        expect(socket(0).sent).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(PONG_DEADLINE - 1);
        expect(socket(0).closed).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(socket(0).closed).toBe(true);
    });

    it('counts a pong that does not come by the deadline as a closed socket', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        start(client, createDeviceStore(), signal().signal);
        socket(0).open();
        await vi.advanceTimersByTimeAsync(PONG_DEADLINE - 1);
        expect(socket(0).closed).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(socket(0).closed).toBe(true);
    });

    it('pings at once when the page becomes visible, and the deadline counts from then', async () => {
        vi.useFakeTimers();
        const { page, fire } = firedPage();
        const { client, socket } = driven();
        start(client, createDeviceStore(), signal().signal, page);
        socket(0).open();
        socket(0).pong();
        await vi.advanceTimersByTimeAsync(PING_EVERY - 1000);
        fire('visible');
        expect(socket(0).sent).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(PONG_DEADLINE - 1);
        expect(socket(0).closed).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(socket(0).closed).toBe(true);
    });

    it('ends the socket at once when the browser goes offline', () => {
        const { page, fire } = firedPage();
        const { client, socket } = driven();
        start(client, createDeviceStore(), signal().signal, page);
        socket(0).open();
        fire('offline');
        expect(socket(0).closed).toBe(true);
    });
});

describe('a socket that ends', () => {
    it.each<[string, (socket: DrivenSocket) => Promise<void>]>([
        [
            'by an error, then a close',
            (socket) => {
                socket.fail();
                socket.hangUp();
                return Promise.resolve();
            },
        ],
        [
            'by a close, then an error',
            (socket) => {
                socket.hangUp();
                socket.fail();
                return Promise.resolve();
            },
        ],
        [
            'by a missed pong, then a close',
            async (socket) => {
                await vi.advanceTimersByTimeAsync(PONG_DEADLINE);
                socket.hangUp();
            },
        ],
    ])('%s ends once', async (_case, end) => {
        vi.useFakeTimers();
        const { client, socket, sockets, fetched } = driven();
        const live = start(client, createDeviceStore(), signal().signal);
        socket(0).open();
        await end(socket(0));
        await vi.advanceTimersByTimeAsync(FIRST_WAIT);
        expect(fetched).toHaveBeenCalledTimes(1);
        expect(sockets).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(QUIET);
        expect(live.said).toEqual([LOST]);
        expect(fetched).toHaveBeenCalledTimes(1);
        expect(sockets).toHaveLength(2);
    });

    it('is tried again at 1, 3, 7, 15, 23 and 31 seconds while the check fails, and never sooner', async () => {
        vi.useFakeTimers();
        const { client, socket, fetched } = driven(() => new Response('', { status: 502 }));
        start(client, createDeviceStore(), signal().signal);
        socket(0).open();
        socket(0).hangUp();
        let now = 0;
        for (const [tries, at] of [1000, 3000, 7000, 15_000, 23_000, 31_000].entries()) {
            await vi.advanceTimersByTimeAsync(at - 1 - now);
            expect(fetched).toHaveBeenCalledTimes(tries);
            await vi.advanceTimersByTimeAsync(1);
            expect(fetched).toHaveBeenCalledTimes(tries + 1);
            now = at;
        }
    });

    it.each<['online' | 'visible', string]>([
        ['online', 'the network comes back'],
        ['visible', 'the page becomes visible'],
    ])(
        'is tried at once when %s during a wait, and the wait after it is unchanged',
        async (name) => {
            vi.useFakeTimers();
            const { page, fire } = firedPage();
            const { client, socket, fetched } = driven(() => new Response('', { status: 502 }));
            start(client, createDeviceStore(), signal().signal, page);
            socket(0).open();
            socket(0).hangUp();
            // The checks at 1, 3, 7 and 15 seconds fail, so the next waits 8 seconds.
            await vi.advanceTimersByTimeAsync(15_000);
            expect(fetched).toHaveBeenCalledTimes(4);
            fire(name);
            await vi.advanceTimersByTimeAsync(0);
            expect(fetched).toHaveBeenCalledTimes(5);
            await vi.advanceTimersByTimeAsync(LONGEST_WAIT - 1);
            expect(fetched).toHaveBeenCalledTimes(5);
            await vi.advanceTimersByTimeAsync(1);
            expect(fetched).toHaveBeenCalledTimes(6);
        }
    );

    it('gives up on a check that never answers at INFO_DEADLINE, and tries again', async () => {
        vi.useFakeTimers();
        const { client, socket, fetched } = driven(
            (request) =>
                new Promise<Response>((_resolve, reject) => {
                    request.signal.addEventListener('abort', () => {
                        reject(
                            new Error('The check was aborted.', { cause: request.signal.reason })
                        );
                    });
                })
        );
        start(client, createDeviceStore(), signal().signal);
        socket(0).open();
        socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(FIRST_WAIT + INFO_DEADLINE - 1);
        expect(fetched).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1 + 2 * FIRST_WAIT);
        expect(fetched).toHaveBeenCalledTimes(2);
    });

    it('keeps its growing wait for a socket that closes before it holds, and resets once one holds', async () => {
        vi.useFakeTimers();
        const { client, socket, sockets } = driven();
        start(client, createDeviceStore(), signal().signal);
        hold(socket(0));
        socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(FIRST_WAIT);
        // A pong, but not every field, so the socket never holds.
        socket(1).open();
        socket(1).pong();
        socket(1).hangUp();
        await vi.advanceTimersByTimeAsync(2 * FIRST_WAIT - 1);
        expect(sockets).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(sockets).toHaveLength(3);
        hold(socket(2));
        socket(2).hangUp();
        await vi.advanceTimersByTimeAsync(FIRST_WAIT);
        expect(sockets).toHaveLength(4);
    });

    it.each([401, 403])(
        "opens PiKVM's login once on a %i, and tries nothing more",
        async (status) => {
            vi.useFakeTimers();
            const { client, socket, sockets, fetched } = driven(
                () => new Response('{"ok":false}', { status })
            );
            const live = start(client, createDeviceStore(), signal().signal);
            socket(0).open();
            socket(0).hangUp();
            await vi.advanceTimersByTimeAsync(60_000);
            expect(live.ended()).toBe(1);
            expect(fetched).toHaveBeenCalledTimes(1);
            expect(sockets).toHaveLength(1);
            expect(live.said).toEqual([]);
        }
    );

    it.each<[string, (setup: ReturnType<typeof driven>) => Promise<void>]>([
        ['with the socket open', () => Promise.resolve()],
        [
            'while it waits to try again',
            ({ socket }) => {
                socket(0).hangUp();
                return Promise.resolve();
            },
        ],
        [
            'while its check is under way',
            async ({ socket }) => {
                socket(0).hangUp();
                await vi.advanceTimersByTimeAsync(FIRST_WAIT);
            },
        ],
    ])('says nothing and tries nothing once the load aborts %s', async (_case, before) => {
        vi.useFakeTimers();
        let answer = (_response: Response) => {};
        const setup = driven(
            () =>
                new Promise<Response>((resolve) => {
                    answer = resolve;
                })
        );
        const load = signal();
        const live = start(setup.client, createDeviceStore(), load.signal);
        setup.socket(0).open();
        await before(setup);
        const fetchedThen = setup.fetched.mock.calls.length;
        const saidThen = live.said.length;
        load.abort();
        expect(setup.socket(0).closed).toBe(true);
        answer(OK());
        await vi.advanceTimersByTimeAsync(60_000);
        expect(setup.fetched).toHaveBeenCalledTimes(fetchedThen);
        expect(setup.sockets).toHaveLength(1);
        expect(live.said).toHaveLength(saidThen);
    });
});

describe('the status line', () => {
    it('says nothing for a socket that holds again within QUIET', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        const live = start(client, createDeviceStore(), signal().signal);
        hold(socket(0));
        socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(FIRST_WAIT);
        hold(socket(1));
        await vi.advanceTimersByTimeAsync(QUIET);
        expect(live.said).toEqual([]);
        expect(live.link()).toBe('live');
    });

    it('says it may be out of date once the socket has been closed for QUIET, and not before', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven(() => new Response('', { status: 502 }));
        const live = start(client, createDeviceStore(), signal().signal);
        hold(socket(0));
        socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(QUIET - 1);
        expect(live.said).toEqual([]);
        expect(live.link()).toBe('closed');
        await vi.advanceTimersByTimeAsync(1);
        expect(live.said).toEqual([LOST]);
        expect(live.link()).toBe('stale');
        await vi.advanceTimersByTimeAsync(60_000);
        expect(live.said).toEqual([LOST]);
    });

    /** A held socket closed for QUIET, so the status line has said the values may be stale. */
    const lost = async () => {
        vi.useFakeTimers();
        const setup = driven();
        const live = start(setup.client, createDeviceStore(), signal().signal);
        hold(setup.socket(0));
        setup.socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(QUIET);
        expect(live.said).toEqual([LOST]);
        return { live, again: setup.socket(1) };
    };

    it.each(OPENING.map(nameOf))(
        'is not current while %s is still to come, and is once it has come and a pong after it',
        async (name) => {
            const { live, again } = await lost();
            again.open();
            sendFields(again, name);
            again.pong();
            again.pong();
            expect(live.said).toEqual([LOST]);
            const left = OPENING.find((opening) => nameOf(opening) === name);
            if (!left) throw new Error(`no ${name}`);
            again.event(left.part, left.event);
            expect(live.said).toEqual([LOST]);
            // The pong to the ping sent after the last whole state.
            again.pong();
            expect(live.said).toEqual([LOST, BACK]);
            expect(live.link()).toBe('live');
        }
    );

    it.each(OPENING.filter(({ part }) => part !== 'info').map(nameOf))(
        'takes no change of %s that comes before its whole state for the whole state',
        async (name) => {
            const { live, again } = await lost();
            const whole = OPENING.find((opening) => nameOf(opening) === name);
            if (!whole) throw new Error(`no ${name}`);
            again.open();
            // A change carries what changed, never the field only a whole state holds.
            const {
                enabled: _enabled,
                features: _features,
                model: _model,
                ...change
            } = whole.event;
            again.event(whole.part, change);
            sendFields(again, name);
            again.pong();
            again.pong();
            expect(live.said).toEqual([LOST]);
            again.event(whole.part, whole.event);
            again.pong();
            expect(live.said).toEqual([LOST, BACK]);
        }
    );

    it('holds a later socket on what kvmd sends a new one, though an earlier socket had more', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        const live = start(client, createDeviceStore(), signal().signal);
        socket(0).open();
        sendFields(socket(0));
        // A field kvmd's socket handler never sends a new socket, as a kvmd before it might have.
        socket(0).event('info', { gone: { was: true } });
        socket(0).pong();
        socket(0).pong();
        socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(QUIET);
        expect(live.said).toEqual([LOST]);
        hold(socket(1));
        expect(live.said).toEqual([LOST, BACK]);
    });

    it('says lost once and current never for a link that keeps flapping, then current once when it holds', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        const live = start(client, createDeviceStore(), signal().signal);
        hold(socket(0));
        socket(0).hangUp();
        let wait = FIRST_WAIT;
        for (let cycle = 1; cycle <= 3; cycle++) {
            await vi.advanceTimersByTimeAsync(wait);
            socket(cycle).open();
            sendFields(socket(cycle));
            socket(cycle).hangUp();
            wait *= 2;
        }
        expect(live.said).toEqual([LOST]);
        await vi.advanceTimersByTimeAsync(wait);
        hold(socket(4));
        expect(live.said).toEqual([LOST, BACK]);
    });
});

describe('an event that carries part of a state', () => {
    it.each<[string, PartName, Record<string, unknown>, Record<string, unknown>, unknown]>([
        [
            'atx leds, replaced whole one level down',
            'atx',
            { enabled: true, busy: false, leds: { power: false, hdd: true } },
            { leds: { power: true } },
            { enabled: true, busy: false, leds: { power: true } },
        ],
        [
            "hid's keyboard leds, replaced whole two levels down",
            'hid',
            { online: true, keyboard: { online: true, leds: { caps: false, num: true } } },
            { keyboard: { leds: { caps: true } } },
            { online: true, keyboard: { online: true, leds: { caps: true } } },
        ],
        [
            'a Switch port removed with the model',
            'switch',
            { model: { ports: [{ name: 'a' }, { name: 'b' }] }, summary: { active_port: 0 } },
            { model: { ports: [{ name: 'a' }] } },
            { model: { ports: [{ name: 'a' }] }, summary: { active_port: 0 } },
        ],
        [
            'an msd storage diff after a null storage',
            'msd',
            { online: true, storage: null },
            { storage: { images: { a: {} } } },
            { online: true, storage: { images: { a: {} } } },
        ],
        [
            'an msd image deleted, since images is sent whole',
            'msd',
            { online: true, storage: { images: { a: {}, b: {} }, parts: { root: {} } } },
            { storage: { images: { a: {} } } },
            { online: true, storage: { images: { a: {} }, parts: { root: {} } } },
        ],
    ])(
        'changes only that part, to the depth kvmd sends it: %s',
        (_case, part, whole, diff, after) => {
            const store = createDeviceStore();
            store.apply(part, whole);
            store.apply(part, diff);
            expect(store.get()[part]).toEqual(after);
        }
    );

    describe.each(PROFILES)("with the %s profile's info", (_name, profile) => {
        it.each(ORDERS)(
            'leaves the store, sent in parts in the %s order, as one whole answer would',
            (_order, order) => {
                const inParts = driven();
                const whole = driven();
                const partsStore = createDeviceStore();
                const wholeStore = createDeviceStore();
                start(inParts.client, partsStore, signal().signal);
                start(whole.client, wholeStore, signal().signal);
                inParts.socket(0).open();
                whole.socket(0).open();
                const fields: Record<string, unknown> = {};
                for (const { event_type, event } of order(profile).events)
                    if (event_type === 'info' && isFields(event)) {
                        inParts.socket(0).event('info', event);
                        Object.assign(fields, event);
                    }
                whole.socket(0).event('info', fields);
                expect(partsStore.get().info).toEqual(fields);
                expect(partsStore.get()).toEqual(wholeStore.get());
            }
        );
    });

    it('keeps the other fields when a partial event comes before the whole state on a new socket', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        const store = createDeviceStore();
        start(client, store, signal().signal);
        socket(0).open();
        socket(0).event('msd', { online: true, busy: false, drive: { connected: false } });
        socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(FIRST_WAIT);
        socket(1).open();
        socket(1).event('msd', { busy: true });
        expect(store.get().msd).toEqual({ online: true, busy: true, drive: { connected: false } });
    });

    it('keeps a field a whole state on a new socket leaves out, as every event merges', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        const store = createDeviceStore();
        start(client, store, signal().signal);
        socket(0).open();
        socket(0).event('atx', { enabled: true, busy: false, leds: { power: true } });
        socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(FIRST_WAIT);
        socket(1).open();
        socket(1).event('atx', { enabled: true, leds: { power: false } });
        expect(store.get().atx).toEqual({ enabled: true, busy: false, leds: { power: false } });
    });

    it('keeps the version from before a reconnect until the new system field comes', async () => {
        vi.useFakeTimers();
        const { client, socket } = driven();
        const store = createDeviceStore();
        start(client, store, signal().signal);
        socket(0).open();
        socket(0).event('info', { system: { kvmd: { version: '1' } } });
        socket(0).hangUp();
        await vi.advanceTimersByTimeAsync(FIRST_WAIT);
        socket(1).open();
        socket(1).event('info', { node: { host: 'renamed' } });
        expect(hostOf(store.get().info)).toBe('renamed');
        expect(versionOf(store.get().info)).toBe('1');
        socket(1).event('info', { system: { kvmd: { version: '2' } } });
        expect(versionOf(store.get().info)).toBe('2');
    });

    it('keeps the host name node.host when a later event carries meta alone', () => {
        const { client, socket } = driven();
        const store = createDeviceStore();
        start(client, store, signal().signal);
        socket(0).open();
        socket(0).event('info', { meta: { server: { host: 'a-label' } } });
        socket(0).event('info', { node: { host: 'pikvm-node' } });
        socket(0).event('info', { meta: { server: { host: 'another-label' } } });
        expect(hostOf(store.get().info)).toBe('pikvm-node');
    });

    it.each<[string, PartName, string]>([
        ['in an info field', 'info', '{"__proto__":{"polluted":true}}'],
        ['in msd storage', 'msd', '{"storage":{"__proto__":{"polluted":true}}}'],
    ])('keeps a field named __proto__ a field, %s', (_case, part, text) => {
        const store = createDeviceStore();
        store.apply(part, { storage: {} });
        const event: unknown = JSON.parse(text);
        if (!isFields(event)) throw new Error('no fields');
        store.apply(part, event);
        const held = part === 'msd' ? store.get().msd?.['storage'] : store.get().info;
        expect(Object.getPrototypeOf(held)).toBe(Object.prototype);
        expect(Object.hasOwn(isFields(held) ? held : {}, '__proto__')).toBe(true);
        expect('polluted' in {}).toBe(false);
    });
});

describe('an event the client cannot read', () => {
    it.each<[string, unknown]>([
        ['text that is no JSON', 'not json'],
        ['JSON that is no object', '[1,2]'],
        ['no event type', '{"event":{}}'],
        ['a part whose event is no object', '{"event_type":"hid","event":5}'],
        ['a part whose event is an array', '{"event_type":"hid","event":[1]}'],
        ['a part whose event is null', '{"event_type":"atx","event":null}'],
        ['bytes', new Uint8Array([1, 2])],
    ])('changes nothing, with %s, and the events after it arrive', (_case, data) => {
        const { client, socket } = driven();
        const store = createDeviceStore();
        start(client, store, signal().signal);
        socket(0).open();
        socket(0).event('atx', { enabled: true });
        const before = store.get();
        socket(0).receive(data);
        expect(store.get()).toBe(before);
        socket(0).event('atx', { busy: true });
        expect(store.get().atx).toEqual({ enabled: true, busy: true });
    });
});
