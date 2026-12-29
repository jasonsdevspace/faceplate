/**
 * The dev server's adapter for the kvmd stand-in: Node's requests and socket upgrades in, the
 * stand-in's answers out.
 *
 * Its handlers mount on any Node HTTP server, so the page, the API and its cookie can share one
 * origin. Run as a command, it serves the API alone on `STAND_IN_PORT`, or 8081 when that is
 * unset. `STAND_IN_PROFILE` chooses the device, `v2` or `v4plus`, and unset means `v4plus`.
 */
import { createServer, STATUS_CODES } from 'node:http';

import { WebSocketServer } from 'ws';

import { PROFILES as profiles, settingOf } from '../src/stand-in/settings.ts';
import { createStandIn } from '../src/stand-in/stand-in.ts';

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { Duplex } from 'node:stream' */
/** @import { Profile } from '../src/stand-in/stand-in.ts' */

/**
 * The profile `STAND_IN_PROFILE` names, or v4plus when it names none.
 *
 * @param {string | undefined} name
 * @returns {Profile}
 * @throws {Error} naming both profiles, when it names neither
 */
export const profileNamed = (name) => {
    const chosen = Object.hasOwn(profiles, name ?? 'v4plus') ? profiles[name ?? 'v4plus'] : null;
    if (!chosen)
        throw new Error(
            `STAND_IN_PROFILE is ${JSON.stringify(name)}, and it has to be v2 or v4plus, or unset for v4plus.`
        );
    return chosen;
};

/**
 * The profile as `STAND_IN_STREAM` names its stream, `idle` or `online`, or idle when it names
 * none.
 *
 * @param {Profile} profile
 * @param {string | undefined} stream
 * @returns {Profile}
 * @throws {Error} naming both, when it names neither
 */
export const streamNamed = (profile, stream) => {
    if (stream !== undefined && stream !== 'idle' && stream !== 'online')
        throw new Error(
            `STAND_IN_STREAM is ${JSON.stringify(stream)}, and it has to be idle or online, or unset for idle.`
        );
    return settingOf(profile, stream ?? 'idle');
};

/** Only requests under this path are the stand-in's, so a server it is mounted on keeps the rest. */
const API = '/api/';

/**
 * A web `Request` with the method, address, headers and body of a Node request.
 *
 * @param {IncomingMessage & { originalUrl?: string | undefined }} incoming
 * @param {Buffer | null} body
 */
const requestOf = (incoming, body) => {
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers))
        for (const each of [value ?? []].flat()) headers.append(name, each);
    const host = incoming.headers.host ?? 'localhost';
    return new Request(new URL(incoming.originalUrl ?? incoming.url ?? '/', `http://${host}`), {
        method: incoming.method ?? 'GET',
        headers,
        body,
    });
};

/** @param {IncomingMessage} incoming */
const bodyOf = async (incoming) => {
    if (incoming.method === 'GET' || incoming.method === 'HEAD') return null;
    const chunks = [];
    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
};

/** @param {IncomingMessage & { originalUrl?: string | undefined }} incoming */
const isApi = (incoming) => (incoming.originalUrl ?? incoming.url ?? '').startsWith(API);

/**
 * The handlers that serve one profile: one for requests, which hands a request outside `/api/` to
 * `next` when there is one, and one for upgrades, which leaves an upgrade outside `/api/` alone, so
 * the server's own sockets, such as a dev server's reload socket, still reach it.
 *
 * @param {Profile} profile
 */
export const standInHandlers = (profile) => {
    const standIn = createStandIn(profile);
    const sockets = new WebSocketServer({ noServer: true });

    /**
     * @param {IncomingMessage & { originalUrl?: string | undefined }} incoming
     * @param {ServerResponse} outgoing
     */
    const serve = async (incoming, outgoing) => {
        const response = await standIn.fetch(requestOf(incoming, await bodyOf(incoming)));
        outgoing.statusCode = response.status;
        for (const [name, value] of response.headers)
            if (name !== 'set-cookie') outgoing.setHeader(name, value);
        const cookies = response.headers.getSetCookie();
        if (cookies.length > 0) outgoing.setHeader('Set-Cookie', cookies);
        outgoing.end(Buffer.from(await response.arrayBuffer()));
    };

    /**
     * Serves a request, or hands it on. A request the web's `Request` cannot hold, such as one with
     * a method it forbids or a host that is no address, answers 400 rather than ending the
     * process, or goes to `next` as an error when the handler is mounted.
     *
     * @param {IncomingMessage & { originalUrl?: string | undefined }} incoming
     * @param {ServerResponse} outgoing
     * @param {(error?: unknown) => void} [next]
     */
    const handleRequest = async (incoming, outgoing, next) => {
        if (next && !isApi(incoming)) return next();
        try {
            await serve(incoming, outgoing);
        } catch (error) {
            if (next) return next(error);
            if (!outgoing.headersSent) outgoing.statusCode = 400;
            outgoing.end();
        }
    };

    /**
     * @param {IncomingMessage} incoming
     * @param {Duplex} socket
     * @param {Buffer} head
     */
    const upgrade = async (incoming, socket, head) => {
        const session = standIn.connect(requestOf(incoming, null));
        if (session instanceof Response) {
            const body = Buffer.from(await session.arrayBuffer());
            const lines = [
                `HTTP/1.1 ${session.status} ${STATUS_CODES[session.status] ?? ''}`,
                ...[...session.headers].map(([name, value]) => `${name}: ${value}`),
                `Content-Length: ${body.length}`,
                'Connection: close',
            ];
            socket.end(Buffer.concat([Buffer.from(`${lines.join('\r\n')}\r\n\r\n`), body]));
            return;
        }
        sockets.handleUpgrade(incoming, socket, head, (client) => {
            // A scene's events go to every open socket, as kvmd sends a change to each. The opening
            // events are read here, as the listening starts, so an event a scene sends while the
            // upgrade is answered is in them, and each later one follows them.
            const stop = session.listen((frame) => client.send(frame));
            client.on('close', stop);
            client.on('message', (data, isBinary) => {
                const bytes = Array.isArray(data)
                    ? Buffer.concat(data)
                    : data instanceof ArrayBuffer
                      ? Buffer.from(data)
                      : data;
                const reply = session.receive(isBinary ? new Uint8Array(bytes) : bytes.toString());
                if (reply !== undefined) client.send(reply, { binary: typeof reply !== 'string' });
            });
            for (const frame of session.frames) client.send(frame);
        });
    };

    /**
     * Whether the upgrade was the stand-in's, which it then answers.
     *
     * @param {IncomingMessage} incoming
     * @param {Duplex} socket
     * @param {Buffer} head
     * @returns {boolean}
     */
    const handleUpgrade = (incoming, socket, head) => {
        if (!isApi(incoming)) return false;
        // An upgrade the web's `Request` cannot hold ends its socket rather than the process.
        upgrade(incoming, socket, head).catch(() => socket.destroy());
        return true;
    };

    /** Closes every socket it accepted, as kvmd closes its sockets when it stops. */
    const closeSockets = () => {
        for (const client of sockets.clients) client.close();
    };

    /** Closes every socket and stops every scene's events still to come. */
    const close = () => {
        closeSockets();
        standIn.close();
    };

    return { handleRequest, handleUpgrade, closeSockets, close };
};

/**
 * A server that serves the stand-in alone, listening on a port.
 *
 * @param {Profile} profile
 */
export const createStandInServer = (profile) => {
    const { handleRequest, handleUpgrade, closeSockets, close: stop } = standInHandlers(profile);
    const server = createServer((incoming, outgoing) => void handleRequest(incoming, outgoing));
    // A server that stops closes its sockets too, as kvmd does on a restart, since `close()`
    // neither ends a socket taken over by an upgrade nor calls back while one is open.
    const close = server.close.bind(server);
    server.close = (callback) => {
        stop();
        return close(callback);
    };
    server.on('upgrade', (incoming, socket, head) => {
        if (!handleUpgrade(incoming, socket, head)) socket.destroy();
    });
    // A test drops the link without stopping the server by closing the sockets alone.
    return Object.assign(server, { closeSockets });
};

/**
 * The port `STAND_IN_PORT` names, or 8081 when it names none.
 *
 * @param {string | undefined} value
 * @returns {number}
 * @throws {Error} naming the variable, when it is not a whole number from 0 to 65535
 */
export const portNamed = (value) => {
    if (value === undefined) return 8081;
    const port = /^\d{1,5}$/.test(value) ? Number(value) : NaN;
    if (!(port <= 65535))
        throw new Error(
            `STAND_IN_PORT is ${JSON.stringify(value)}, and it has to be a whole number from 0 to 65535, or unset for 8081.`
        );
    return port;
};

if (import.meta.main) {
    let profile;
    let port;
    try {
        profile = streamNamed(
            profileNamed(process.env['STAND_IN_PROFILE']),
            process.env['STAND_IN_STREAM']
        );
        port = portNamed(process.env['STAND_IN_PORT']);
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    }
    const server = createStandInServer(profile);
    server.listen(port, 'localhost', () => {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : '';
        console.log(`The stand-in serves the ${profile.name} profile at http://localhost:${port}`);
    });
}
