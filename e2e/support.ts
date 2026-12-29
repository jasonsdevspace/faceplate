import AxeBuilder from '@axe-core/playwright';
import {
    expect,
    type Locator,
    type Page,
    test as base,
    type WebSocketRoute,
} from '@playwright/test';

import { LOST_TITLE } from '../src/app/live.ts';
import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };

/** Where the demo's build is served, at the path GitHub Pages serves it under. */
export const DEMO = 'http://localhost:4174/faceplate/';

/** What the demo's notice says, word for word, and its switch's label and choices. */
export const NOTICE = {
    heading: 'This demo shows recorded data',
    text: 'Faceplate runs on a PiKVM, a small device that lets you use another computer from a browser. None is connected here. What this page shows was recorded from two real PiKVMs, with their names and addresses replaced.',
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

export const isObject = (value: unknown): value is Record<string, unknown> =>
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
 * Answers the event socket with the events given, as kvmd sends a new socket each part's whole
 * state, and a pong for each ping, with no server behind it, so a test can play a device the
 * preview's stand-in does not serve. It hands back each socket opened, to send it more events.
 */
export const answerSocket = async (page: Page, events: readonly unknown[]) => {
    const sockets: WebSocketRoute[] = [];
    await page.routeWebSocket(SOCKET, (socket) => {
        sockets.push(socket);
        socket.onMessage((message) => {
            if (typeof message === 'string' && message.includes('"ping"'))
                socket.send(JSON.stringify({ event_type: 'pong', event: {} }));
        });
        for (const event of events) socket.send(JSON.stringify(event));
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

/** What the Device section shows of a device, each value as a visitor reads it. */
export interface DeviceShown {
    readonly model: string;
    readonly board: string;
    readonly host: string;
    readonly kvmd: string;
    readonly uptime: string;
}

/** What each profile's Device section shows. */
export const SHOWN = {
    v2: {
        model: 'PiKVM V2',
        board: 'Raspberry Pi 4',
        host: v2.http['/api/info'].body.result.node.host,
        kvmd: '4.248',
        uptime: '50 minutes',
    },
    v4plus: {
        model: 'PiKVM V4 Plus',
        board: 'Raspberry Pi 4',
        host: v4plus.http['/api/info'].body.result.node.host,
        kvmd: '4.248',
        uptime: '49 minutes',
    },
} as const satisfies Record<string, DeviceShown>;

/** The terms of each section below the Device section, in order. */
export const TERMS = {
    Health: ['CPU temperature', 'Memory in use', 'Undervoltage', 'Throttling', 'Fan'],
    Services: ['Video stream', 'Keyboard', 'Mouse', 'Virtual drive'],
    'Computer lights': ['Power light', 'Drive light'],
} as const;

export type SectionName = keyof typeof TERMS;

/** The sections below the Device section, in order. */
export const SECTION_NAMES: readonly SectionName[] = ['Health', 'Services', 'Computer lights'];

/** The values of each section below the Device section, in the order of its terms. */
export type OverviewShown = { readonly [Name in SectionName]: readonly string[] };

/**
 * What each profile's sections below the Device section show once the socket's whole states have
 * come, as the stand-in and the demo send them.
 */
export const OVERVIEW = {
    v2: {
        Health: [
            '36 °C',
            '22% of 1.9 GB',
            'None since the device started',
            'None since the device started',
            'Not monitored on this PiKVM',
        ],
        Services: ['Stopped, no one is watching', 'Online', 'Online', 'Offline'],
        'Computer lights': ['Off', 'Off'],
    },
    v4plus: {
        Health: ['38 °C', '20% of 1.8 GB', 'None now', 'None now', 'Working at 1,950 RPM'],
        Services: ['No signal', 'Online', 'Online', "Off in kvmd's settings"],
        'Computer lights': ['Off', 'Off'],
    },
} as const satisfies Record<string, OverviewShown>;

/** A section of the overview, by its heading. */
export const sectionOf = (page: Page, name: 'Device' | SectionName) =>
    page.getByRole('region', { name, exact: true });

/**
 * Each value of a section, the one child of each room that is not its copy, so a value drawn as
 * several children or beside a line that should have gone is a count that does not match.
 */
export const valuesOf = (section: Locator) =>
    section.getByRole('definition').locator('.dk-room > :not(.dk-room-copy)');

/** Each room of a section, the first holding the line that says why its values are missing. */
export const roomsOf = (section: Locator) => section.locator('dd > .dk-room');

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

/** The Device section's terms, in order. */
export const DEVICE_TERMS = ['Model', 'Board', 'Host name', 'kvmd version', 'Uptime'];

/** Waits for the Device section to show the values given, its terms exactly and in order. */
export const expectShown = async (page: Page, shown: DeviceShown) => {
    const device = sectionOf(page, 'Device');
    await expect(device.getByRole('term')).toHaveText(DEVICE_TERMS);
    await expect(valuesOf(device)).toHaveText([
        shown.model,
        shown.board,
        shown.host,
        shown.kvmd,
        shown.uptime,
    ]);
};

/**
 * Waits for the sections below the Device section to show the values given, each section's terms
 * exactly and in order.
 */
export const expectOverview = async (page: Page, shown: OverviewShown) => {
    for (const name of SECTION_NAMES) {
        const section = sectionOf(page, name);
        await expect(section.getByRole('term'), name).toHaveText([...TERMS[name]]);
        await expect(valuesOf(section), name).toHaveText([...shown[name]]);
    }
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

/** Sets the page's text size as a browser's setting does, by the root's font size. */
export const textSize = (page: Page, times: number) =>
    page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size * 100}%`;
    }, times);
