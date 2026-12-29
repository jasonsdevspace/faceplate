/**
 * The client for the kvmd API, which every part of the page reads the device through.
 *
 * It is handed the means to reach the API, a `fetch`, a socket opener and the address the API's
 * paths are read against, so the page on a device and every place that stands in for one run the
 * same client. It knows nothing of who answers.
 */

/** What a socket hands its listeners, as a browser's `WebSocket` and Node's `ws` both do. */
export interface KvmdSocketEvents {
    readonly open: Record<never, never>;
    readonly message: { readonly data: unknown };
    readonly close: Record<never, never>;
    readonly error: Record<never, never>;
}

/** The part of a socket the client uses, which a browser's `WebSocket` has, and Node's. */
export interface KvmdSocket {
    addEventListener<K extends keyof KvmdSocketEvents>(
        type: K,
        listener: (event: KvmdSocketEvents[K]) => void
    ): void;
    send(data: string): void;
    close(): void;
}

export interface KvmdTransport {
    readonly fetch: (request: Request) => Promise<Response>;
    readonly openSocket: (url: URL) => KvmdSocket;
    /** The address `api/` is read against, the PiKVM's root on a device. */
    readonly base: URL;
}

/** The two facts every answer from `/api/info` has to hold. */
export interface DeviceInfo {
    /** The device's host name, `node.host`, as kvmd's own pages show it. */
    readonly host: string;
    /** The version of kvmd it runs. */
    readonly kvmd: string;
}

/** The session has ended, so kvmd refused the request with a 401 or a 403. */
export class SessionEnded extends Error {
    readonly status: number;
    constructor(status: number) {
        super(`The kvmd API refused the session with ${status}.`);
        this.status = status;
    }
}

/** The API could not be reached, or answered with something other than the device's info. */
export class Unreachable extends Error {}

/** kvmd answered with its own refusal, a JSON body whose `ok` is false. */
export class Refused extends Unreachable {}

/** An object's own field, read without a cast. */
export const field = (value: unknown, ...path: string[]): unknown =>
    path.reduce<unknown>(
        (at, key) =>
            typeof at === 'object' && at !== null
                ? Object.getOwnPropertyDescriptor(at, key)?.value
                : undefined,
        value
    );

const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value !== '' ? value : undefined;

/**
 * The host name, `node.host`, which kvmd's own pages show. `meta.server.host` can differ from it,
 * and is never read in its place, so the name shown never swaps between the two as events arrive.
 */
export const hostOf = (info: unknown): string | undefined => text(field(info, 'node', 'host'));

export const versionOf = (info: unknown): string | undefined =>
    text(field(info, 'system', 'kvmd', 'version'));

/**
 * How long `/api/info`, and `/api/auth/check` before each new socket, may take before the page
 * calls the API unreachable, in milliseconds. For `/api/info` it comes before the first HTML's
 * reload line at 10 seconds, so a device that takes the connection and never answers shows the
 * failure and Try again, rather than a line that blames the page's script.
 */
export const INFO_DEADLINE = 8000;

/** The fields of kvmd's info, each as kvmd sent it. */
export type InfoFields = Readonly<Record<string, unknown>>;

/**
 * `hw` is the field kvmd's legacy `/api/info` answer moves `health` and `system.platform` into,
 * which the event socket never sends, so the store would keep it forever.
 */
const LEGACY_INFO = 'hw';

const isFields = (value: unknown): value is InfoFields =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export const createKvmdClient = ({ fetch, openSocket, base }: KvmdTransport) => {
    const api = (path: string) => new URL(`api/${path}`, base);

    /**
     * Reads one path of the API under `signal` and `INFO_DEADLINE`, and hands back the `result` of
     * its JSON. It throws `SessionEnded` when kvmd refuses the session, and `Unreachable` for
     * anything else, unless the signal given aborts, when it throws the signal's reason.
     */
    const read = async (path: string, signal?: AbortSignal, method = 'GET'): Promise<unknown> => {
        // A timer of the page's own rather than `AbortSignal.timeout`, so a test's fake clock
        // can run the deadline down.
        const timer = new AbortController();
        const deadline = timer.signal;
        const timeout = setTimeout(() => {
            timer.abort(new DOMException('The kvmd API did not answer in time.', 'TimeoutError'));
        }, INFO_DEADLINE);
        const bounded = signal ? AbortSignal.any([signal, deadline]) : deadline;
        const failure = (message: string, error: unknown): unknown => {
            if (signal?.aborted) {
                const reason: unknown = signal.reason;
                return reason;
            }
            return new Unreachable(
                deadline.aborted ? 'The kvmd API did not answer in time.' : message,
                { cause: error }
            );
        };
        try {
            let response: Response;
            try {
                response = await fetch(new Request(api(path), { method, signal: bounded }));
            } catch (error) {
                throw failure('The kvmd API could not be reached.', error);
            }
            if (response.status === 401 || response.status === 403)
                throw new SessionEnded(response.status);
            if (!response.ok) {
                const said: unknown = await response.json().catch(() => undefined);
                const Kind = field(said, 'ok') === false ? Refused : Unreachable;
                throw new Kind(`The kvmd API answered ${response.status}.`);
            }
            try {
                return field(await response.json(), 'result');
            } catch (error) {
                throw failure('The kvmd API answered with no JSON.', error);
            }
        } finally {
            clearTimeout(timeout);
        }
    };

    /**
     * The fields of the device's info from `/api/info`, once they hold the host name and the kvmd
     * version, with the legacy `hw` put back where the socket sends its fields, as kvmd's own
     * `get_state_legacy` moves them, read in reverse. It throws as `read` does, and `Unreachable`
     * for an answer without either.
     */
    const info = async (signal?: AbortSignal): Promise<InfoFields> => {
        const result = await read('info', signal);
        if (!isFields(result) || hostOf(result) === undefined || versionOf(result) === undefined)
            throw new Unreachable('The kvmd API answered with no host name or kvmd version.');
        const { [LEGACY_INFO]: legacy, ...rest } = result;
        const health = field(legacy, 'health');
        const platform = field(legacy, 'platform');
        const system = field(rest, 'system');
        return {
            ...rest,
            ...(health === undefined ? {} : { health }),
            ...(platform === undefined || !isFields(system)
                ? {}
                : { system: { ...system, platform } }),
        };
    };

    /**
     * Resolves while kvmd still takes the session, from `/api/auth/check`, and throws
     * `SessionEnded` once it does not. A socket cannot say so itself, since a browser shows a
     * refused upgrade only as a close.
     */
    const check = async (signal?: AbortSignal): Promise<void> => {
        await read('auth/check', signal);
    };

    /**
     * Opens kvmd's event socket with `stream=0`, so kvmd neither captures the screen for it nor
     * counts it among the viewers other users see.
     */
    const openEvents = (): KvmdSocket => {
        const url = api('ws');
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        url.searchParams.set('stream', '0');
        return openSocket(url);
    };

    /**
     * Asks kvmd to make a port of the Switch active, by its 0-based number, and resolves once kvmd
     * takes the request, before the Switch has moved. It throws as `read` does.
     */
    const setActive = async (port: number, signal?: AbortSignal): Promise<void> => {
        await read(
            `switch/set_active?${new URLSearchParams({ port: String(port) })}`,
            signal,
            'POST'
        );
    };

    /** PiKVM's login page, at the root, as kvmd's start page opens it. */
    const login = new URL('login', base);

    return { info, check, openEvents, setActive, login };
};

export type KvmdClient = ReturnType<typeof createKvmdClient>;
