/**
 * Serves a build for the browser tests and the Lighthouse audit, in one of two ways.
 *
 *   node scripts/serve.mjs pikvm PORT
 *   node scripts/serve.mjs static PORT
 *
 * `pikvm` serves the extra as kvmd 4.248's nginx does: the page under `/extras/faceplate/`, every
 * file whole, with no compression, sent again on each visit by `Cache-Control: no-store`, and the
 * stand-in on `/api/` beside it on the same origin. It puts no login in front of the page, so a
 * visit brings the stand-in's session cookie itself, as the audit does. `static` serves the demo as
 * GitHub Pages does, under `/faceplate/`, compressed at gzip's level 6 and kept by the browser.
 */
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { PAGE } from './stand-in-plugin.mjs';
import { profileNamed, standInHandlers } from './stand-in-server.mjs';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

/** Where each way's files are, and the path they are served under. */
export const WAYS = {
    pikvm: { root: join(DIST, 'extra/usr/share/kvmd/web/extras/faceplate'), prefix: PAGE },
    static: { root: join(DIST, 'demo'), prefix: '/faceplate/' },
};

/** @type {Readonly<Record<string, string>>} */
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
};

/**
 * The file a path asks for under the build, or null where it asks for none. A path that climbs out
 * of the build, or holds a malformed escape, asks for none.
 *
 * @param {string} root
 * @param {string} prefix
 * @param {string} path
 */
const fileAt = (root, prefix, path) => {
    if (!path.startsWith(prefix)) return null;
    let asked;
    try {
        asked = decodeURIComponent(path.slice(prefix.length));
    } catch {
        // A malformed escape names no file.
        return null;
    }
    const file = normalize(join(root, asked || 'index.html'));
    if (file !== root && !file.startsWith(root + sep)) return null;
    try {
        return statSync(file).isFile() ? file : null;
    } catch {
        return null;
    }
};

/**
 * A server for one way, not yet listening. Given a key and its certificate it serves HTTPS, over
 * HTTP/1.1 as kvmd's nginx does, since `node:https` speaks no HTTP/2.
 *
 * @param {'pikvm' | 'static'} way
 * @param {{ readonly key: string, readonly cert: string }} [tls]
 */
export const createBuildServer = (way, tls) => {
    const { root, prefix } = WAYS[way];
    const api = way === 'pikvm' ? standInHandlers(profileNamed('v4plus')) : null;
    /** @type {import('node:http').RequestListener} */
    const listener = (incoming, outgoing) => {
        const path = new URL(incoming.url ?? '/', 'http://localhost').pathname;
        if (api && path.startsWith('/api/')) {
            void api.handleRequest(incoming, outgoing);
            return;
        }
        const file = fileAt(root, prefix, path);
        if (!file) {
            outgoing.statusCode = 404;
            outgoing.end();
            return;
        }
        let body = readFileSync(file);
        outgoing.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        if (way === 'pikvm') {
            outgoing.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        } else {
            outgoing.setHeader(
                'Cache-Control',
                path.startsWith(`${prefix}assets/`) ? 'max-age=31536000, immutable' : 'max-age=600'
            );
            if (
                extname(file) in TYPES &&
                /\bgzip\b/.test(String(incoming.headers['accept-encoding'] ?? ''))
            ) {
                body = gzipSync(body, { level: 6 });
                outgoing.setHeader('Content-Encoding', 'gzip');
            }
        }
        outgoing.setHeader('Content-Length', body.length);
        outgoing.end(body);
    };
    const server = tls ? createSecureServer(tls, listener) : createServer(listener);
    server.on('upgrade', (incoming, socket, head) => {
        if (!api?.handleUpgrade(incoming, socket, head)) socket.destroy();
    });
    return server;
};

if (import.meta.main) {
    const [way, port] = process.argv.slice(2);
    if ((way !== 'pikvm' && way !== 'static') || !/^\d+$/.test(port ?? '')) {
        console.error('Run it as: node scripts/serve.mjs pikvm|static PORT');
        process.exit(1);
    }
    const server = createBuildServer(way);
    server.listen(Number(port), 'localhost', () => {
        console.log(`Serving the ${way} build at http://localhost:${port}${WAYS[way].prefix}`);
    });
}
