/**
 * The means of reaching the API for the demo, with the stand-in's core running inside the page in
 * place of the network. Each request carries kvmd's login headers, since the demo has no login
 * page, and the socket replays the profile's opening events.
 */
import type { KvmdSocket, KvmdSocketEvents, KvmdTransport } from '../app/kvmd.ts';
import { PASSWORD, USER } from '../stand-in/login.ts';
import type { Profile } from '../stand-in/stand-in.ts';
import { createStandIn, type Session } from '../stand-in/stand-in.ts';

/** The address the API's paths are read against, which no request leaves the page for. */
const BASE = new URL('https://pikvm.demo/');

const loggedIn = (request: Request): Request => {
    const headers = new Headers(request.headers);
    headers.set('X-KVMD-User', USER);
    headers.set('X-KVMD-Passwd', PASSWORD);
    return new Request(request, { headers });
};

type Listeners = { [K in keyof KvmdSocketEvents]: Set<(event: KvmdSocketEvents[K]) => void> };

/**
 * A socket on the core's session, which opens a task after it is made, hands over each opening
 * event a task apart, as a socket's messages arrive, and answers what it is sent as the session
 * does. A refused session closes without opening, as a browser's socket refused at its upgrade
 * does.
 */
export class InPageSocket implements KvmdSocket {
    readonly #listeners: Listeners = {
        open: new Set(),
        message: new Set(),
        close: new Set(),
        error: new Set(),
    };
    #session: Session | undefined;
    #closed = false;
    #stop: (() => void) | undefined;

    constructor(standIn: ReturnType<typeof createStandIn>, url: URL, login = loggedIn) {
        const http = new URL(url);
        http.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
        const opened = standIn.connect(login(new Request(http)));
        setTimeout(() => {
            if (this.#closed) return;
            if (opened instanceof Response) {
                this.close();
                return;
            }
            this.#session = opened;
            this.#stop = opened.listen((frame) => this.#deliver(frame));
            for (const listener of this.#listeners.open) listener({});
            this.#replay(opened.frames, 0);
        });
    }

    #deliver(data: string) {
        if (this.#closed) return;
        for (const listener of this.#listeners.message) listener({ data });
    }

    #replay(frames: readonly string[], at: number) {
        const frame = frames[at];
        if (this.#closed || frame === undefined) return;
        this.#deliver(frame);
        setTimeout(() => this.#replay(frames, at + 1));
    }

    addEventListener<K extends keyof KvmdSocketEvents>(
        type: K,
        listener: (event: KvmdSocketEvents[K]) => void
    ) {
        this.#listeners[type].add(listener);
    }

    send(data: string) {
        const reply = this.#session?.receive(data);
        if (typeof reply === 'string') setTimeout(() => this.#deliver(reply));
    }

    close() {
        if (this.#closed) return;
        this.#closed = true;
        this.#stop?.();
        setTimeout(() => {
            for (const listener of this.#listeners.close) listener({});
        });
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
