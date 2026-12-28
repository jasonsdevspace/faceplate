/**
 * The means of reaching the API for the demo, with the stand-in's core running inside the page in
 * place of the network. Each request carries kvmd's login headers, since the demo has no login
 * page, and the socket replays the profile's opening events.
 */
import type { KvmdSocket, KvmdTransport } from '../app/kvmd.ts';
import { PASSWORD, USER } from '../stand-in/login.ts';
import { createStandIn, type Profile } from '../stand-in/stand-in.ts';

/** The address the API's paths are read against, which no request leaves the page for. */
const BASE = new URL('https://pikvm.demo/');

const loggedIn = (request: Request): Request => {
    const headers = new Headers(request.headers);
    headers.set('X-KVMD-User', USER);
    headers.set('X-KVMD-Passwd', PASSWORD);
    return new Request(request, { headers });
};

/**
 * A socket on the core's session, which hands over each opening event a task apart, as a socket's
 * messages arrive, and stops once it is closed. A refused session sends nothing, as a socket
 * refused at its upgrade does.
 */
class InPageSocket implements KvmdSocket {
    readonly #listeners = new Set<(message: { readonly data: unknown }) => void>();
    #closed = false;

    constructor(standIn: ReturnType<typeof createStandIn>, url: URL) {
        const http = new URL(url);
        http.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
        const opened = standIn.connect(loggedIn(new Request(http)));
        if (!(opened instanceof Response)) setTimeout(() => this.#replay(opened.frames, 0));
    }

    #replay(frames: readonly string[], at: number) {
        const frame = frames[at];
        if (this.#closed || frame === undefined) return;
        for (const listener of this.#listeners) listener({ data: frame });
        setTimeout(() => this.#replay(frames, at + 1));
    }

    addEventListener(_type: 'message', listener: (message: { readonly data: unknown }) => void) {
        this.#listeners.add(listener);
    }

    close() {
        this.#closed = true;
    }
}

/** The transport that answers from one profile inside the page. */
export const inPageTransport = (profile: Profile): KvmdTransport => {
    const standIn = createStandIn(profile);
    return {
        fetch: (request) => standIn.fetch(loggedIn(request)),
        openSocket: (url) => new InPageSocket(standIn, url),
        base: BASE,
    };
};
