// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createBuildServer, WAYS } from './serve.mjs';

/*
 * The server the browser tests and the Lighthouse audit run against. It answers whatever path it
 * is sent, since a run that ends the server ends every test behind it.
 */

/** The port a server listens on, from what its address gives. */
const portOf = (address: unknown): number =>
    typeof address === 'object' &&
    address !== null &&
    'port' in address &&
    typeof address.port === 'number'
        ? address.port
        : 0;

describe.each(['pikvm', 'static'] as const)('the %s way', (way) => {
    const server = createBuildServer(way);
    let origin = '';
    beforeAll(async () => {
        await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
        origin = `http://localhost:${portOf(server.address())}`;
    });
    afterAll(
        () =>
            new Promise<void>((resolve, reject) =>
                server.close((error) => (error ? reject(error) : resolve()))
            )
    );

    it('answers a malformed escape with a 404, and still answers after it', async () => {
        const prefix = way === 'pikvm' ? '/extras/faceplate/' : '/faceplate/';
        expect((await fetch(`${origin}${prefix}%E0%A4%A`)).status).toBe(404);
        expect((await fetch(`${origin}${prefix}%`)).status).toBe(404);
        expect((await fetch(`${origin}${prefix}missing.js`)).status).toBe(404);
    });
});

describe('the paths', () => {
    it('serve the extra at its device path, and the demo at the path GitHub Pages serves it under', () => {
        expect(WAYS.pikvm.prefix).toBe('/extras/faceplate/');
        expect(WAYS.static.prefix).toBe('/faceplate/');
    });
});
