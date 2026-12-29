import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test as base, type WebSocketRoute } from '@playwright/test';

import { LOST_TITLE } from '../src/app/live.ts';
import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };

/** Where the demo's build is served, at the path GitHub Pages serves it under. */
export const DEMO = 'http://localhost:4174/faceplate/';

/** What the demo's notice says, word for word, and its switch's label and choices. */
export const NOTICE = {
    heading: 'This demo shows recorded data',
    text: 'Faceplate runs on a PiKVM, a small device that lets you use another computer from a browser. None is connected here. The data under Device was recorded from two real PiKVMs, with their names and addresses replaced.',
    label: 'Recorded from',
    v4plus: 'PiKVM V4 Plus',
    v2: 'DIY PiKVM V2',
} as const;

/** Waits for the demo's switch to be turned on, which the script does once it takes the page over. */
export const switchReady = (page: Page) =>
    expect(page.getByRole('radio', { name: NOTICE.v2 })).toBeEnabled();

/** kvmd's event socket, whatever its query. */
export const SOCKET = /\/api\/ws(\?|$)/;

/**
 * Answers `/api/info` with the body given, and holds the event socket open with nothing on it but
 * a `pong` for each `ping`, so no event the stand-in replays shows another profile's host name over
 * the answer, and the socket stays live however long a test runs. It hands back how many pongs it
 * has sent.
 */
export const answerInfo = async (page: Page, body: string) => {
    const answered = { pongs: 0 };
    await page.routeWebSocket(SOCKET, (socket) => {
        socket.onMessage((message) => {
            if (typeof message === 'string' && message.includes('"ping"')) {
                answered.pongs += 1;
                socket.send(JSON.stringify({ event_type: 'pong', event: {} }));
            }
        });
    });
    await page.route('**/api/info', (route) =>
        route.fulfill({ contentType: 'application/json', body })
    );
    return answered;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null;

/**
 * An event from kvmd's socket, as JSON text, with `system.kvmd.version` set to `kvmd` where it is an
 * `info` event that carries `system`, and unchanged otherwise.
 */
const withKvmd = (message: string, kvmd: string) => {
    const parsed: unknown = JSON.parse(message);
    if (!isObject(parsed) || parsed['event_type'] !== 'info') return message;
    const event = parsed['event'];
    const system = isObject(event) ? event['system'] : undefined;
    const found = isObject(system) ? system['kvmd'] : undefined;
    if (!isObject(found)) return message;
    found['version'] = kvmd;
    return JSON.stringify(parsed);
};

/**
 * Passes the event socket through to the stand-in, counting each socket's pongs. While `down`
 * says so, each socket closes as soon as it is made, as when the link is down. With `kvmd` given,
 * each `info` event that carries `system` names that kvmd version, so the socket agrees with an
 * `/api/info` answered with it, as a device's would.
 */
export const relaySocket = async (page: Page, down: () => boolean = () => false, kvmd?: string) => {
    const sockets: { route: WebSocketRoute; pongs: number }[] = [];
    await page.routeWebSocket(SOCKET, (route) => {
        if (down()) {
            void route.close();
            return;
        }
        const server = route.connectToServer();
        const relayed = { route, pongs: 0 };
        sockets.push(relayed);
        route.onMessage((message) => server.send(message));
        server.onMessage((message) => {
            if (typeof message === 'string' && message.includes('"pong"')) relayed.pongs += 1;
            route.send(
                typeof message === 'string' && kvmd !== undefined
                    ? withKvmd(message, kvmd)
                    : message
            );
        });
    });
    return sockets;
};

/**
 * Records each line the status line is given, in `window.said`, from before the page's script
 * runs, so a test reads every line said once and in order.
 */
export const recordSaid = (page: Page) =>
    page.addInitScript(() => {
        const said: string[] = [];
        Object.assign(window, { said });
        new MutationObserver((records) => {
            for (const record of records)
                for (const node of record.addedNodes) {
                    const parent = node.parentElement;
                    const text = node.textContent?.trim() ?? '';
                    if (parent?.closest('[role="log"]') && text !== '') said.push(text);
                }
        }).observe(document, { childList: true, subtree: true });
    });

/**
 * Records every change to the status line's text, in `window.statusWrites`, from the first byte,
 * before a test could look, so a test can hold the status line to having been given nothing.
 */
export const recordWrites = (page: Page) =>
    page.addInitScript(() => {
        const written: string[] = [];
        Object.defineProperty(window, 'statusWrites', { value: written });
        document.addEventListener('DOMContentLoaded', () => {
            const log = document.querySelector('[role="log"]');
            if (!log) return;
            new MutationObserver(() => written.push(log.textContent)).observe(log, {
                childList: true,
                subtree: true,
                characterData: true,
            });
        });
    });

/** The changes `recordWrites` has recorded. */
export const writesOf = (page: Page) =>
    page.evaluate((): unknown => Reflect.get(window, 'statusWrites'));

/** The lines `recordSaid` has recorded. */
export const saidOf = (page: Page) => page.evaluate((): unknown => Reflect.get(window, 'said'));

/** The warning that the values may be out of date. */
export const warningOf = (page: Page) => page.locator('.dk-callout', { hasText: LOST_TITLE });

/** What each profile's page shows. */
export const SHOWN = {
    v2: { host: v2.http['/api/info'].body.result.node.host, kvmd: '4.248' },
    v4plus: { host: v4plus.http['/api/info'].body.result.node.host, kvmd: '4.248' },
};

/** The V4 Plus profile's `/api/info` answer with another host name, as JSON text. */
export const infoWithHost = (host: string) => {
    const body = structuredClone(v4plus.http['/api/info'].body);
    body.result.node.host = host;
    return JSON.stringify(body);
};

/** The V4 Plus profile's `/api/info` answer with another kvmd version, as JSON text. */
export const infoWithVersion = (version: string) => {
    const body = structuredClone(v4plus.http['/api/info'].body);
    body.result.system.kvmd.version = version;
    return JSON.stringify(body);
};

/** The `/api/info` answer each profile recorded, as JSON text. */
export const infoBodyOf = (profile: 'v2' | 'v4plus') =>
    JSON.stringify((profile === 'v2' ? v2 : v4plus).http['/api/info'].body);

/**
 * Every test, with each page's policy watched from its first byte: a `securitypolicyviolation`
 * event, or a console error that names the policy, fails the test when it ends, as does an error
 * the page did not catch.
 */
export const test = base.extend<{ watched: undefined }>({
    watched: [
        async ({ page }, use) => {
            const problems: string[] = [];
            await page.addInitScript(() => {
                document.addEventListener('securitypolicyviolation', (event) => {
                    console.error(
                        `Content Security Policy violation: ${event.violatedDirective} ${event.blockedURI}`
                    );
                });
            });
            page.on('console', (message) => {
                if (
                    message.type() === 'error' &&
                    /Content Security Policy|Trusted Type/i.test(message.text())
                )
                    problems.push(message.text());
            });
            page.on('pageerror', (error) => problems.push(error.message));
            await use(undefined);
            expect(problems).toEqual([]);
        },
        { auto: true },
    ],
});

export { expect };

/** Waits for the device's host name and version to be shown. */
export const expectShown = async (page: Page, shown: { host: string; kvmd: string }) => {
    await expect(page.getByRole('term')).toHaveText(['Host name', 'kvmd version']);
    await expect(page.getByRole('definition')).toHaveText([shown.host, shown.kvmd]);
};

/** axe's findings on the page as it stands, which a test expects to be none. */
export const axeFindings = async (page: Page) =>
    (await new AxeBuilder({ page }).analyze()).violations.map(
        ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`
    );

/** The page's danger callout, by its alert. */
export const alertOf = (page: Page) => page.getByRole('alert');

/** The screen's status line, which design-kit's `StatusProvider` draws. */
export const statusLineOf = (page: Page) => page.getByRole('log');
