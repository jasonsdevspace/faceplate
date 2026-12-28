/**
 * A stand-in for the kvmd API, which replays the answers recorded from one PiKVM.
 *
 * It takes a web `Request` and returns a `Response`, and opens a socket session the same way, so
 * the dev server's Node adapter and the demo's page-side transport both run it as it is. It imports
 * nothing from Node for that reason. An instance holds no state: every answer comes from the
 * profile, and a login holds only the fixed token every instance shares.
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

/** What one PiKVM answered: each endpoint's answer by its path, and the socket's opening events. */
export interface Profile {
    readonly name: string;
    readonly http: Readonly<Record<string, RecordedAnswer>>;
    readonly events: readonly RecordedEvent[];
}

/** A socket a client opened with a good login. */
export interface Session {
    /** The opening events, each as the JSON text kvmd sends, in the order they were recorded. */
    readonly frames: readonly string[];
    /** The answer to a message from the client, or undefined when kvmd sends none. */
    receive(message: string | Uint8Array): string | Uint8Array | undefined;
}

export interface StandIn {
    fetch(request: Request): Promise<Response>;
    /** A session, or the refusal kvmd sends in place of an upgrade. */
    connect(request: Request): Response | Session;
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

export const createStandIn = (profile: Profile): StandIn => {
    const frames = profile.events.map((event) => JSON.stringify(event));

    // The router knows a path before it checks a login, so an unknown path answers 404 to anyone,
    // as kvmd's does.
    const replay = (request: Request): Response => {
        const path = pathOf(request);
        const recorded = Object.hasOwn(profile.http, path) ? profile.http[path] : undefined;
        if (recorded === undefined && path !== SNAPSHOT_PATH) return notFound();
        const refused = refusal(loginOf(request.headers));
        if (refused) return refused;
        // The stream was idle when the profiles were recorded, so a snapshot has no frame to give.
        if (recorded === undefined) return failure(503, 'UnavailableError', 'Service Unavailable');
        return new Response(JSON.stringify(recorded.body), {
            status: recorded.status,
            headers: { 'Content-Type': recorded.contentType },
        });
    };

    return {
        fetch: (request) =>
            pathOf(request) === LOGIN_PATH ? logIn(request) : Promise.resolve(replay(request)),
        connect: (request) => {
            if (pathOf(request) !== SOCKET_PATH) return notFound();
            return refusal(loginOf(request.headers)) ?? { frames, receive: answer };
        },
    };
};
