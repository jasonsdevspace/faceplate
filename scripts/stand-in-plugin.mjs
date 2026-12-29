/**
 * A Vite plugin that mounts the kvmd stand-in on the dev and preview servers, so the page, the API
 * and its session cookie share one origin, as they do on a device.
 *
 * It puts the page behind a login as kvmd's nginx does. Before serving anything outside `/api/`
 * and `/login`, it asks the stand-in's `/api/auth/check` with the request's cookie, as nginx asks
 * kvmd through `auth_request`, and sends a refusal to `/login`. The stand-in's `/login` logs in
 * with the stand-in's own login and always returns to the page, a convenience of the dev server's
 * own, since kvmd's login opens the start page and takes no return address.
 * `STAND_IN_PROFILE` chooses the device, as for the stand-in's own server.
 */
import { PASSWORD, USER } from '../src/stand-in/login.ts';
import { createStandIn } from '../src/stand-in/stand-in.ts';
import { profileNamed, standInHandlers, streamNamed } from './stand-in-server.mjs';

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { Plugin, PreviewServer, ViteDevServer } from 'vite' */
/** @import { Profile } from '../src/stand-in/stand-in.ts' */

/** Where the page sits on a device, under the PiKVM's root. */
export const PAGE = '/extras/faceplate/';

/** The path of the stand-in's login, at the root, as kvmd's is. */
const LOGIN = '/login';

/**
 * The plugin, serving the profile given, or the one `STAND_IN_PROFILE` names.
 *
 * @param {Profile} [profile]
 * @returns {Plugin}
 */
export const standInPlugin = (profile) => {
    /** @type {{ core: ReturnType<typeof createStandIn>, handlers: ReturnType<typeof standInHandlers> } | undefined} */
    let served;
    // The profile is read on the first request rather than here, since a build calls this too and
    // must never read STAND_IN_PROFILE.
    const serving = () => {
        if (!served) {
            const chosen =
                profile ??
                streamNamed(
                    profileNamed(process.env['STAND_IN_PROFILE']),
                    process.env['STAND_IN_STREAM']
                );
            served = { core: createStandIn(chosen), handlers: standInHandlers(chosen) };
        }
        return served;
    };

    /**
     * The stand-in's login: a session cookie, and the page.
     *
     * @param {ServerResponse} outgoing
     */
    const logIn = async (outgoing) => {
        const answer = await serving().core.fetch(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                body: new URLSearchParams({ user: USER, passwd: PASSWORD }),
            })
        );
        outgoing.statusCode = 302;
        outgoing.setHeader('Set-Cookie', answer.headers.getSetCookie());
        outgoing.setHeader('Location', PAGE);
        outgoing.end();
    };

    /**
     * Whether kvmd would refuse the request's session, by the stand-in's `/api/auth/check`. Any
     * answer but a 200 refuses it, as nginx's `auth_request` does.
     *
     * @param {IncomingMessage} incoming
     */
    const refused = async (incoming) => {
        const headers = new Headers();
        if (incoming.headers.cookie) headers.set('Cookie', incoming.headers.cookie);
        const check = await serving().core.fetch(
            new Request('http://localhost/api/auth/check', { headers })
        );
        return check.status !== 200;
    };

    /**
     * @param {IncomingMessage & { originalUrl?: string | undefined }} incoming
     * @param {ServerResponse} outgoing
     * @param {(error?: unknown) => void} next
     */
    const gate = async (incoming, outgoing, next) => {
        const path = new URL(incoming.originalUrl ?? incoming.url ?? '/', 'http://localhost')
            .pathname;
        // The stand-in answers every path that resolves into `/api/`, with no `next` to hand one
        // on, so a raw path such as `/extras/faceplate/x/../../../api/` never reaches the page.
        if (path.startsWith('/api/')) return serving().handlers.handleRequest(incoming, outgoing);
        if (path === LOGIN) return logIn(outgoing);
        if (await refused(incoming)) {
            outgoing.statusCode = 302;
            outgoing.setHeader('Location', LOGIN);
            outgoing.end();
            return;
        }
        next();
    };

    /** @param {ViteDevServer | PreviewServer} server */
    const mountOn = (server) => {
        server.middlewares.use((incoming, outgoing, next) => {
            gate(incoming, outgoing, next).catch(next);
        });
        server.httpServer?.on('upgrade', (incoming, socket, head) => {
            serving().handlers.handleUpgrade(incoming, socket, head);
        });
        // A scene's events still to come stop with the server, as a device that stops sends none.
        server.httpServer?.on('close', () => served?.handlers.close());
    };

    return {
        name: 'faceplate-stand-in',
        apply: 'serve',
        configureServer: mountOn,
        configurePreviewServer: mountOn,
    };
};
