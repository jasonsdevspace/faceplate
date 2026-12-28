/**
 * The client for the kvmd API, which every part of the page reads the device through.
 *
 * It is handed the means to reach the API, a `fetch`, a socket opener and the address the API's
 * paths are read against, so the page on a device and every place that stands in for one run the
 * same client. It knows nothing of who answers.
 */

/** The part of a socket the client uses, which a browser's `WebSocket` has, and Node's. */
export interface KvmdSocket {
    addEventListener(
        type: 'message',
        listener: (message: { readonly data: unknown }) => void
    ): void;
    close(): void;
}

export interface KvmdTransport {
    readonly fetch: (request: Request) => Promise<Response>;
    readonly openSocket: (url: URL) => KvmdSocket;
    /** The address `api/` is read against, the PiKVM's root on a device. */
    readonly base: URL;
}

/** What the Device section shows of the device. */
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

/** An object's own field, read without a cast. */
const field = (value: unknown, ...path: string[]): unknown =>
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
const hostOf = (info: unknown): string | undefined => text(field(info, 'node', 'host'));

const versionOf = (info: unknown): string | undefined =>
    text(field(info, 'system', 'kvmd', 'version'));

/**
 * How long `/api/info` may take before the page calls the API unreachable, in milliseconds. It
 * comes before the first HTML's reload line at 10 seconds, so a device that takes the connection and
 * never answers shows the failure and Try again, rather than a line that blames the page's script.
 */
export const INFO_DEADLINE = 8000;

export const createKvmdClient = ({ fetch, openSocket, base }: KvmdTransport) => {
    const api = (path: string) => new URL(`api/${path}`, base);

    /**
     * Reads `/api/info` under the signal given, with `failure` naming what an error on the way
     * throws.
     */
    const read = async (
        bounded: AbortSignal,
        failure: (message: string, error: unknown) => unknown
    ): Promise<DeviceInfo> => {
        let response: Response;
        try {
            response = await fetch(new Request(api('info'), { signal: bounded }));
        } catch (error) {
            throw failure('The kvmd API could not be reached.', error);
        }
        if (response.status === 401 || response.status === 403)
            throw new SessionEnded(response.status);
        if (!response.ok) throw new Unreachable(`The kvmd API answered ${response.status}.`);
        let body: unknown;
        try {
            body = await response.json();
        } catch (error) {
            throw failure('The kvmd API answered with no JSON.', error);
        }
        const result = field(body, 'result');
        const host = hostOf(result);
        const kvmd = versionOf(result);
        if (host === undefined || kvmd === undefined)
            throw new Unreachable('The kvmd API answered with no host name or kvmd version.');
        return { host, kvmd };
    };

    /**
     * The device's host name and kvmd version from `/api/info`. It throws `SessionEnded` when kvmd
     * refuses the session, and `Unreachable` for anything else that keeps the page from them, an
     * answer that has not come by `INFO_DEADLINE` included. Once the signal given aborts, it throws
     * that abort instead, since the page itself stopped the load.
     */
    const info = async (signal?: AbortSignal): Promise<DeviceInfo> => {
        // A timer of the page's own rather than `AbortSignal.timeout`, so a test's fake clock
        // can run the deadline down.
        const timer = new AbortController();
        const deadline = timer.signal;
        const timeout = setTimeout(() => {
            timer.abort(new DOMException('The kvmd API did not answer in time.', 'TimeoutError'));
        }, INFO_DEADLINE);
        const bounded = signal ? AbortSignal.any([signal, deadline]) : deadline;
        try {
            return await read(bounded, (message, error) => {
                if (signal?.aborted) {
                    const reason: unknown = signal.reason;
                    return reason;
                }
                return new Unreachable(
                    deadline.aborted ? 'The kvmd API did not answer in time.' : message,
                    { cause: error }
                );
            });
        } finally {
            clearTimeout(timeout);
        }
    };

    /**
     * Hands each part of the device's info that kvmd's event socket sends to `onInfo`, until the
     * signal aborts. An event that carries neither the host name nor the version hands nothing.
     */
    const watchInfo = (onInfo: (info: Partial<DeviceInfo>) => void, signal: AbortSignal) => {
        if (signal.aborted) return;
        const url = api('ws');
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = openSocket(url);
        socket.addEventListener('message', (message) => {
            if (signal.aborted || typeof message.data !== 'string') return;
            let parsed: unknown;
            try {
                parsed = JSON.parse(message.data);
            } catch {
                return;
            }
            if (field(parsed, 'event_type') !== 'info') return;
            const event = field(parsed, 'event');
            const host = hostOf(event);
            const kvmd = versionOf(event);
            if (host !== undefined || kvmd !== undefined)
                onInfo({
                    ...(host === undefined ? {} : { host }),
                    ...(kvmd === undefined ? {} : { kvmd }),
                });
        });
        signal.addEventListener('abort', () => socket.close(), { once: true });
    };

    /** PiKVM's login page, at the root, as kvmd's start page opens it. */
    const login = new URL('login', base);

    return { info, watchInfo, login };
};

export type KvmdClient = ReturnType<typeof createKvmdClient>;
