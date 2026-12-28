import type { KvmdTransport } from './kvmd.ts';

/**
 * The browser's own means of reaching the API, with the session in kvmd's `HttpOnly` cookie. The
 * page sits at `extras/faceplate/` under the PiKVM's root, so the root is two folders up, which
 * holds behind a proxy that adds a prefix too.
 */
export const deviceTransport = (): KvmdTransport => ({
    fetch: (request) => fetch(request),
    openSocket: (url) => new WebSocket(url),
    base: new URL('../../', document.baseURI),
});
