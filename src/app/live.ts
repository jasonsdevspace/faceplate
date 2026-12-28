/**
 * The device's state, held in one store and kept current by kvmd's event socket.
 *
 * kvmd sends each part's whole state when a socket opens, and after that the fields of a part that
 * changed. The store holds only what kvmd sent, so a field it left out reads as unknown. Beside it,
 * the link says where the socket stands, so every screen can show when the store may be out of
 * date.
 */
import { field, type InfoFields, type KvmdClient, type KvmdSocket, SessionEnded } from './kvmd.ts';

/** The parts the store holds, by the event names kvmd sends them under. */
export const PARTS = ['info', 'hid', 'atx', 'msd', 'streamer', 'switch'] as const;
export type PartName = (typeof PARTS)[number];

export type Fields = Readonly<Record<string, unknown>>;
export type DeviceState = { readonly [Part in PartName]?: Fields };

/**
 * How many levels of each part's event merge into the part before a value replaces the one before
 * it whole, from kvmd's granularity tables: `info` sends each field whole, `hid` and `msd` send a
 * field of `keyboard`, `mouse` or `storage` on its own, and the rest send each field whole.
 */
const DEPTH: Readonly<Record<PartName, number>> = {
    info: 1,
    hid: 2,
    atx: 1,
    msd: 2,
    streamer: 1,
    switch: 1,
};

export const isFields = (value: unknown): value is Fields =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isPart = (name: unknown): name is PartName => PARTS.some((part) => part === name);

/**
 * `after` merged into `before` to `depth` levels. `Object.fromEntries` defines each field as data,
 * so a field named `__proto__` in kvmd's JSON stays a field.
 */
const merged = (before: unknown, after: Fields, depth: number): Fields => {
    if (!isFields(before)) return after;
    const fields = new Map(Object.entries(before));
    for (const [name, value] of Object.entries(after))
        fields.set(
            name,
            depth > 1 && isFields(value) ? merged(fields.get(name), value, depth - 1) : value
        );
    return Object.fromEntries(fields);
};

/** The names a part's fields are tracked by while the store waits to be current. */
const unitsOf = (part: PartName, event: Fields): string[] =>
    part === 'info' ? Object.keys(event).map((name) => `info.${name}`) : [part];

export const createDeviceStore = () => {
    let state: DeviceState = {};
    const listeners = new Set<() => void>();
    return {
        get: (): DeviceState => state,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        /**
         * Merges one event of a part into the store. Every event merges, a new socket's whole states
         * included, since kvmd adds a socket to those it sends changes to before it sends the whole
         * states, so a change can come first.
         */
        apply: (part: PartName, event: Fields) => {
            state = { ...state, [part]: merged(state[part], event, DEPTH[part]) };
            for (const listener of listeners) listener();
        },
    };
};

export type DeviceStore = ReturnType<typeof createDeviceStore>;

/** The store, with its `info` filled from `/api/info`'s answer. */
export const storeFrom = (info: InfoFields): DeviceStore => {
    const store = createDeviceStore();
    store.apply('info', info);
    return store;
};

/** How long after a pong the next `ping` goes, in milliseconds. */
export const PING_EVERY = 5000;
/** How long a socket has from being made, or from each `ping`, before it counts as closed. */
export const PONG_DEADLINE = 10_000;
/** The first wait before the socket opens again, which doubles with each try. */
export const FIRST_WAIT = 1000;
/** The longest the wait grows to. */
export const LONGEST_WAIT = 8000;
/**
 * How long the socket may be closed before the page says its values may be out of date, so a
 * socket that holds again at its first try says nothing.
 */
export const QUIET = 2000;

/** The title of the warning shown while the values may be out of date. */
export const LOST_TITLE = 'Faceplate lost its connection to the PiKVM';
/** The text of that warning. */
export const LOST_TEXT =
    'What this page shows might be out of date until Faceplate reconnects. It keeps trying on its own. Check that the PiKVM is on and connected to your network.';
/**
 * What the status line says once the values may be out of date: design-kit's tone word, then the
 * warning's title and text word for word, so the two never drift apart.
 */
export const OUT_OF_DATE = `Warning: ${LOST_TITLE}. ${LOST_TEXT}`;
/** What the status line says once they are current again. */
export const CURRENT =
    'Faceplate is connected to the PiKVM again, and what this page shows is up to date.';

/**
 * Where the socket stands: `opening` until the first socket holds, `live` while one holds,
 * `closed` for the first `QUIET` after it ends, and `stale` from then until one holds again.
 */
export type Link = 'opening' | 'live' | 'closed' | 'stale';

export const createLink = () => {
    let value: Link = 'opening';
    const listeners = new Set<() => void>();
    return {
        get: (): Link => value,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        set: (next: Link) => {
            if (next === value) return;
            value = next;
            for (const listener of listeners) listener();
        },
    };
};

export type LinkState = ReturnType<typeof createLink>;

/** The page's own events the upkeep listens to, each handing back how to stop listening. */
export interface PageEvents {
    /** The page became visible again, after its timers may have slept. */
    readonly onVisible: (listener: () => void) => () => void;
    /** The browser lost its network. */
    readonly onOffline: (listener: () => void) => () => void;
}

export interface LiveOptions {
    /** Says a line on the page's status line. */
    readonly say: (message: string) => void;
    /** kvmd refused the session, so nothing more is tried. */
    readonly onSessionEnded: () => void;
    readonly page?: PageEvents | undefined;
}

const PING = JSON.stringify({ event_type: 'ping', event: {} });

/** An event as kvmd sends it, or undefined for one the client cannot read. */
const eventOf = (data: unknown): { type: string; event: unknown } | undefined => {
    if (typeof data !== 'string') return undefined;
    let parsed: unknown;
    try {
        parsed = JSON.parse(data);
    } catch {
        return undefined;
    }
    const type = field(parsed, 'event_type');
    return typeof type === 'string' ? { type, event: field(parsed, 'event') } : undefined;
};

/**
 * Keeps the store current from kvmd's event socket until the signal aborts, and the link with it.
 *
 * A socket holds once every field the sockets before it sent has come on it, and then the `pong`
 * to a `ping` sent after the last of them. One that closes, or that misses its deadline, is opened
 * again after a wait that grows from `FIRST_WAIT` to `LONGEST_WAIT` and goes back to the first once
 * a socket holds, each time `/api/auth/check` says the session still holds. The status line says
 * once that the values may be out of date, `QUIET` after a socket ends with none holding since, and
 * once that they are current, when one holds after that.
 */
export const keepLive = (
    client: KvmdClient,
    { store, link }: { readonly store: DeviceStore; readonly link: LinkState },
    { say, onSessionEnded, page }: LiveOptions,
    signal: AbortSignal
) => {
    let wait = FIRST_WAIT;
    // Every field a socket has sent, which the next one has to send again before it holds.
    const required = new Set<string>();
    let retry: ReturnType<typeof setTimeout> | undefined;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    signal.addEventListener(
        'abort',
        () => {
            clearTimeout(retry);
            clearTimeout(quiet);
        },
        { once: true }
    );

    const later = (then: () => void) => {
        retry = setTimeout(then, wait);
        wait = Math.min(wait * 2, LONGEST_WAIT);
    };

    const open = () => {
        if (signal.aborted) return;
        const socket: KvmdSocket = client.openEvents();
        const got = new Set<string>();
        let next: ReturnType<typeof setTimeout> | undefined;
        let deadline: ReturnType<typeof setTimeout> | undefined;
        let opened = false;
        let ended = false;
        let held = false;
        let inFlight = false;
        let afterFields = false;
        const ready = () => [...required].every((unit) => got.has(unit));

        const ping = () => {
            clearTimeout(next);
            clearTimeout(deadline);
            socket.send(PING);
            inFlight = true;
            afterFields = ready();
            deadline = setTimeout(end, PONG_DEADLINE);
        };

        const holds = () => {
            held = true;
            wait = FIRST_WAIT;
            clearTimeout(quiet);
            if (link.get() === 'stale') say(CURRENT);
            link.set('live');
        };

        const answered = () => {
            // A pong with no ping waiting starts nothing, so one ping loop runs at a time.
            if (!inFlight) return;
            inFlight = false;
            clearTimeout(deadline);
            if (!held && afterFields) holds();
            if (!held && ready()) ping();
            else next = setTimeout(ping, PING_EVERY);
        };

        const stops: (() => void)[] = [];
        const end = () => {
            if (ended) return;
            ended = true;
            for (const stop of stops) stop();
            signal.removeEventListener('abort', end);
            clearTimeout(next);
            clearTimeout(deadline);
            socket.close();
            if (signal.aborted) return;
            for (const unit of got) required.add(unit);
            const now = link.get();
            if (now === 'live' || now === 'opening') {
                link.set('closed');
                quiet = setTimeout(() => {
                    link.set('stale');
                    say(OUT_OF_DATE);
                }, QUIET);
            }
            later(attempt);
        };

        deadline = setTimeout(end, PONG_DEADLINE);
        socket.addEventListener('open', () => {
            if (ended) return;
            opened = true;
            ping();
        });
        socket.addEventListener('close', end);
        socket.addEventListener('error', end);
        socket.addEventListener('message', ({ data }) => {
            if (ended) return;
            const read = eventOf(data);
            if (!read) return;
            if (read.type === 'pong') {
                answered();
                return;
            }
            if (!isPart(read.type) || !isFields(read.event)) return;
            store.apply(read.type, read.event);
            for (const unit of unitsOf(read.type, read.event)) got.add(unit);
            if (!held && !inFlight && opened && ready()) ping();
        });
        signal.addEventListener('abort', end, { once: true });
        if (page)
            stops.push(
                page.onVisible(() => {
                    if (opened && !ended) ping();
                }),
                page.onOffline(end)
            );
    };

    const attempt = () => {
        client.check(signal).then(open, (error: unknown) => {
            if (signal.aborted) return;
            if (error instanceof SessionEnded) {
                onSessionEnded();
                return;
            }
            later(attempt);
        });
    };

    open();
};

/** The browser's own page events, for `keepLive`. */
export const browserPage = (): PageEvents => ({
    onVisible: (listener) => {
        const changed = () => {
            if (document.visibilityState === 'visible') listener();
        };
        document.addEventListener('visibilitychange', changed);
        return () => document.removeEventListener('visibilitychange', changed);
    },
    onOffline: (listener) => {
        window.addEventListener('offline', listener);
        return () => window.removeEventListener('offline', listener);
    },
});
