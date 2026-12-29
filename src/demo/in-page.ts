/**
 * The means of reaching the API for the demo, with the stand-in's core running inside the page in
 * place of the network. Each request carries kvmd's login headers, since the demo has no login
 * page, and the socket replays the profile's opening events.
 */
import type { KvmdSocket, KvmdSocketEvents, KvmdTransport } from '../app/kvmd.ts';
import { PASSWORD, USER } from '../stand-in/login.ts';
import type { Profile, Scene } from '../stand-in/stand-in.ts';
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
 * event a task apart, as a socket's messages arrive, then each event a scene sends, and answers
 * what it is sent as the session does. A refused session closes without opening, as a browser's
 * socket refused at its upgrade does.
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
    // The frames still to hand over, one a task. A scene's events wait behind the opening ones, so
    // a switch made while they replay never arrives before the state it changes.
    readonly #queue: string[] = [];
    #draining = false;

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
            // The opening events are read as the listening starts, so no event falls between.
            this.#stop = opened.listen((frame) => this.#hand(frame));
            this.#queue.push(...opened.frames);
            for (const listener of this.#listeners.open) listener({});
            this.#drain();
        });
    }

    #deliver(data: string) {
        if (this.#closed) return;
        for (const listener of this.#listeners.message) listener({ data });
    }

    #hand(frame: string) {
        this.#queue.push(frame);
        if (!this.#draining) this.#drain();
    }

    #drain() {
        const frame = this.#closed ? undefined : this.#queue.shift();
        this.#draining = frame !== undefined;
        if (frame === undefined) return;
        this.#deliver(frame);
        setTimeout(() => this.#drain());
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

/**
 * The transport that answers from one profile inside the page, with the scenes `later` loads on
 * the first request that is not a GET.
 */
export const inPageTransport = (
    profile: Profile,
    later?: () => Promise<readonly Scene[]>
): KvmdTransport => {
    const standIn = createStandIn(profile, later);
    return {
        fetch: (request) => standIn.fetch(loggedIn(request)),
        openSocket: (url) => new InPageSocket(standIn, url),
        base: BASE,
    };
};
