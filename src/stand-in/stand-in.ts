/**
 * A stand-in for the kvmd API, which replays the answers recorded from one PiKVM.
 *
 * It takes a web `Request` and returns a `Response`, and opens a socket session the same way, so
 * the dev server's Node adapter and the demo's page-side transport both run it as it is. It imports
 * nothing from Node for that reason. An instance holds the device's answers and opening events as
 * the scenes played so far have left them, and a login holds only the fixed token every instance
 * shares.
 */
import { isOwnLogin, type Login, loginOf, SESSION_COOKIE } from './login.ts';

/** One recorded HTTP answer. */
export interface RecordedAnswer {
    readonly status: number;
    readonly contentType: string;
    readonly body: unknown;
}

/** One event kvmd sent on `/api/ws`, in the shape it sends them. */
export interface RecordedEvent {
    readonly event_type: string;
    readonly event: unknown;
}

/** An event kvmd sent after a recorded request, with the milliseconds after the answer it came. */
export interface TimedEvent extends RecordedEvent {
    readonly at: number;
}

/**
 * One recorded action: the request, keyed by its method, path and query, the fields of the answers
 * the device held before it, by path, the answer it gave and the events that followed.
 */
export interface Scene {
    readonly name: string;
    readonly request: { readonly method: string; readonly path: string; readonly query: string };
    readonly given: Readonly<Record<string, unknown>>;
    readonly answer: RecordedAnswer;
    readonly events: readonly TimedEvent[];
}

/** What one PiKVM answered: each endpoint's answer by its path, and the socket's opening events. */
export interface Profile {
    readonly name: string;
    readonly http: Readonly<Record<string, RecordedAnswer>>;
    readonly events: readonly RecordedEvent[];
    readonly scenes?: readonly Scene[];
}

/** What differs while the computer is on and its stream online. */
export interface Online {
    /** A merge patch over the idle answer's body, by path. */
    readonly http: Readonly<Record<string, unknown>>;
    /** A merge patch over the idle opening event of its type. */
    readonly events: Readonly<Record<string, unknown>>;
    /** The scenes recorded online, or none when the idle ones hold. */
    readonly scenes?: readonly Scene[];
}

export type Stream = 'idle' | 'online';

/** A socket a client opened with a good login. */
export interface Session {
    /**
     * The opening events, each as the JSON text kvmd sends, in the order they were recorded, as the
     * scenes played so far have left them when read. An adapter reads them as it starts to listen,
     * so no event a scene sends falls between the two.
     */
    readonly frames: readonly string[];
    /** The answer to a message from the client, or undefined when kvmd sends none. */
    receive(message: string | Uint8Array): string | Uint8Array | undefined;
    /** Hands each event a scene sends to `send`, as JSON text, until the returned stop is called. */
    listen(send: (frame: string) => void): () => void;
}

export interface StandIn {
    fetch(request: Request): Promise<Response>;
    /** A session, or the refusal kvmd sends in place of an upgrade. */
    connect(request: Request): Response | Session;
    /** Stops every scene's events still to come, as a device that stops sends no more. */
    close(): void;
}

const LOGIN_PATH = '/api/auth/login';
const SNAPSHOT_PATH = '/api/streamer/snapshot';
const SOCKET_PATH = '/api/ws';
const JSON_TYPE = 'application/json; charset=utf-8';

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': JSON_TYPE, ...headers },
    });

/** kvmd's JSON error, as it answers every refusal of its own. */
const failure = (status: number, error: string, message: string): Response =>
    json(status, { ok: false, result: { error, error_msg: message } });

/** kvmd's answer to a path it does not know, which comes from its web server and not as JSON. */
const notFound = (): Response =>
    new Response('404: Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });

/** The refusal for a login that is missing or wrong, or undefined for a good one. */
const refusal = (login: Login): Response | undefined => {
    switch (login) {
        case 'accepted':
            return undefined;
        case 'missing':
            return failure(401, 'UnauthorizedError', 'Unauthorized');
        case 'refused':
            return failure(403, 'ForbiddenError', 'Forbidden');
    }
};

const pathOf = (request: Request): string => new URL(request.url).pathname;

/** The form a login posts, or null when the body is not a form. */
const formOf = async (request: Request): Promise<FormData | null> => {
    try {
        return await request.formData();
    } catch {
        return null;
    }
};

const fieldOf = (form: FormData | null, name: string): string | null => {
    const value = form?.get(name);
    return typeof value === 'string' ? value : null;
};

/** A login posted as kvmd's login page posts it, which sets the session cookie when it is good. */
const logIn = async (request: Request): Promise<Response> => {
    const form = await formOf(request);
    return isOwnLogin(fieldOf(form, 'user'), fieldOf(form, 'passwd'))
        ? json(200, { ok: true, result: {} }, { 'Set-Cookie': SESSION_COOKIE })
        : failure(403, 'ForbiddenError', 'Forbidden');
};

/** A pong for a `ping` event, as text, or for kvmd's one-byte binary ping, as bytes. */
const answer = (message: string | Uint8Array): string | Uint8Array | undefined => {
    if (typeof message !== 'string')
        return message.length === 1 && message[0] === 0 ? new Uint8Array([255]) : undefined;
    try {
        const parsed: unknown = JSON.parse(message);
        if (typeof parsed === 'object' && parsed !== null && 'event_type' in parsed)
            return parsed.event_type === 'ping'
                ? JSON.stringify({ event_type: 'pong', event: {} })
                : undefined;
    } catch {
        return undefined;
    }
    return undefined;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** RFC 7386's merge patch, which the online answers are written in. */
const patched = (target: unknown, patch: unknown): unknown => {
    if (!isRecord(patch)) return patch;
    const out: Record<string, unknown> = isRecord(target) ? { ...target } : {};
    for (const [key, value] of Object.entries(patch))
        if (value === null) delete out[key];
        else out[key] = patched(out[key], value);
    return out;
};

/**
 * The profile in one setting, idle as recorded, or online as the device answered with its computer
 * on and its stream online. A profile with no online scenes keeps its idle ones, as the V2's, whose
 * Switch request does nothing whatever the stream.
 */
export const withStream = (profile: Profile, stream: Stream, online?: Online): Profile => {
    if (stream === 'idle') return profile;
    if (!online) throw new Error(`The ${profile.name} profile holds no online answers.`);
    const http = Object.fromEntries(
        Object.entries(profile.http).map(([path, answer]) => [
            path,
            Object.hasOwn(online.http, path)
                ? { ...answer, body: patched(answer.body, online.http[path]) }
                : answer,
        ])
    );
    const events = profile.events.map((event) =>
        Object.hasOwn(online.events, event.event_type)
            ? {
                  event_type: event.event_type,
                  event: patched(event.event, online.events[event.event_type]),
              }
            : event
    );
    return { name: profile.name, http, events, scenes: online.scenes ?? profile.scenes ?? [] };
};

/**
 * The endpoint whose answer each part's events change, and how many levels of an event merge
 * before a value replaces the one before it whole, the same depths the page's store merges by.
 */
export const EVENT_PARTS: Readonly<
    Record<string, { readonly path: string; readonly depth: number }>
> = {
    hid: { path: '/api/hid', depth: 2 },
    atx: { path: '/api/atx', depth: 1 },
    msd: { path: '/api/msd', depth: 2 },
    streamer: { path: '/api/streamer', depth: 1 },
    switch: { path: '/api/switch', depth: 1 },
};

/** An event merged into a value to the depth kvmd sends its part to. */
const merged = (value: unknown, event: unknown, depth: number): unknown => {
    if (!isRecord(event) || !isRecord(value) || depth === 0) return event;
    const out = new Map(Object.entries(value));
    for (const [key, each] of Object.entries(event))
        out.set(key, merged(out.get(key), each, depth - 1));
    return Object.fromEntries(out);
};

/** Whether every field `given` names holds the same value in `value`. */
const holds = (value: unknown, given: unknown): boolean =>
    isRecord(given)
        ? isRecord(value) && Object.entries(given).every(([key, each]) => holds(value[key], each))
        : JSON.stringify(value) === JSON.stringify(given);

const queryOf = (url: URL): string => {
    const query = new URLSearchParams(url.search);
    query.sort();
    return query.toString();
};

/** The key a scene's request is found by. */
export const sceneKey = (method: string, path: string, query: string): string =>
    `${method} ${path}?${query}`;

/**
 * A stand-in for one profile. `later` loads scenes the profile leaves out, as the demo keeps the V4
 * Plus's out of its entry. It is called on the first request that is not a GET, since only such a
 * request plays a scene, and every request that is not a GET waits for it. A load that fails is
 * called again by the next such request.
 */
export const createStandIn = (
    profile: Profile,
    later?: () => Promise<readonly Scene[]>
): StandIn => {
    let scenes = profile.scenes ?? [];
    let scenePaths = new Set<string>();
    let sceneRoutes = new Set<string>();
    const index = () => {
        scenePaths = new Set(scenes.map((scene) => scene.request.path));
        sceneRoutes = new Set(scenes.map(({ request }) => `${request.method} ${request.path}`));
    };
    index();
    let taking: Promise<void> | undefined;
    const take = (load: () => Promise<readonly Scene[]>) =>
        (taking ??= load().then(
            (loaded) => {
                scenes = [...scenes, ...loaded];
                index();
            },
            (error: unknown) => {
                // A load that failed is tried again by the next request, so one lost fetch does
                // not refuse every later switch.
                taking = undefined;
                throw error;
            }
        ));
    // The answers and the opening events as the scenes played so far have left them, so a read or
    // a socket opened after a scene sees the state the device reported after it.
    const answers = new Map(Object.entries(profile.http));
    // The answers as they will stand once every event already scheduled is sent. A scene is matched
    // against these, as kvmd carries out a command behind the one before it, so a second switch
    // sent before the first has finished starts from the port the first goes to.
    let due = new Map(answers);
    let opening: readonly RecordedEvent[] = profile.events;
    const listeners = new Set<(frame: string) => void>();
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const resultOf = (path: string): unknown => {
        const body = due.get(path)?.body;
        return isRecord(body) ? body['result'] : undefined;
    };

    const partOf = (event: RecordedEvent) =>
        Object.hasOwn(EVENT_PARTS, event.event_type) ? EVENT_PARTS[event.event_type] : undefined;

    /** Merges an event into the answer of its endpoint in `held`. */
    const mergeInto = (held: Map<string, RecordedAnswer>, event: RecordedEvent) => {
        const part = partOf(event);
        const answer = part && held.get(part.path);
        if (part && answer && isRecord(answer.body))
            held.set(part.path, {
                ...answer,
                body: {
                    ...answer.body,
                    result: merged(answer.body['result'], event.event, part.depth),
                },
            });
    };

    const apply = (event: TimedEvent) => {
        const part = partOf(event);
        if (part) {
            mergeInto(answers, event);
            const at = opening.findIndex(({ event_type }) => event_type === event.event_type);
            if (at !== -1)
                opening = opening.map((each, index) =>
                    index === at
                        ? {
                              event_type: each.event_type,
                              event: merged(each.event, event.event, part.depth),
                          }
                        : each
                );
        }
        const frame = JSON.stringify({ event_type: event.event_type, event: event.event });
        for (const send of listeners) send(frame);
    };

    const notRecorded = (request: Request, url: URL) =>
        failure(
            501,
            'NotRecordedError',
            `The stand-in holds no recording of ${sceneKey(request.method, url.pathname, queryOf(url))} from the state it is in`
        );

    /** The recorded scene's answer, with its events sent after it at their recorded times. */
    const play = (request: Request): Response => {
        const url = new URL(request.url);
        if (!sceneRoutes.has(`${request.method} ${url.pathname}`)) return notRecorded(request, url);
        const key = sceneKey(request.method, url.pathname, queryOf(url));
        const scene = scenes.find(
            ({ request: recorded, given }) =>
                sceneKey(recorded.method, recorded.path, recorded.query) === key &&
                Object.entries(given).every(([path, fields]) => holds(resultOf(path), fields))
        );
        if (!scene) return notRecorded(request, url);
        for (const event of scene.events) {
            mergeInto(due, event);
            const timer = setTimeout(() => {
                timers.delete(timer);
                apply(event);
            }, event.at);
            timers.add(timer);
        }
        return new Response(JSON.stringify(scene.answer.body), {
            status: scene.answer.status,
            headers: { 'Content-Type': scene.answer.contentType },
        });
    };

    // The router knows a path before it checks a login, so an unknown path answers 404 to anyone,
    // as kvmd's does.
    const replay = (request: Request): Response => {
        const path = pathOf(request);
        const recorded = answers.get(path);
        if (recorded === undefined && path !== SNAPSHOT_PATH && !scenePaths.has(path))
            return notFound();
        const refused = refusal(loginOf(request.headers));
        if (refused) return refused;
        if (scenePaths.has(path)) return play(request);
        // No picture of a real screen is kept, so a snapshot answers as the idle stream did, in
        // both settings, where an online device would answer with a frame.
        if (recorded === undefined) return failure(503, 'UnavailableError', 'Service Unavailable');
        return new Response(JSON.stringify(recorded.body), {
            status: recorded.status,
            headers: { 'Content-Type': recorded.contentType },
        });
    };

    return {
        fetch: (request) =>
            pathOf(request) === LOGIN_PATH
                ? logIn(request)
                : later && request.method !== 'GET'
                  ? take(later).then(() => replay(request))
                  : Promise.resolve(replay(request)),
        connect: (request) => {
            if (pathOf(request) !== SOCKET_PATH) return notFound();
            return (
                refusal(loginOf(request.headers)) ?? {
                    get frames() {
                        return opening.map((event) => JSON.stringify(event));
                    },
                    receive: answer,
                    listen: (send) => {
                        listeners.add(send);
                        return () => listeners.delete(send);
                    },
                }
            );
        },
        close: () => {
            for (const timer of timers) clearTimeout(timer);
            timers.clear();
            listeners.clear();
            due = new Map(answers);
        },
    };
};
