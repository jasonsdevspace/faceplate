import type { Locator, Page, Request, WebSocketRoute } from '@playwright/test';

import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import {
    answerSocket,
    DEMO,
    expect,
    expectShown,
    infoBodyOf,
    isObject,
    NOTICE,
    recordSaid,
    relaySocket,
    saidOf,
    SHOWN,
    SOCKET,
    switchReady,
    test,
} from './support.ts';

/*
 * The page's screens, each a file of its own: the tab bar, each screen's address and title, Back,
 * Forward and a reload, a press the browser keeps, and the overview in place of the Computers
 * screen on a device with no Switch.
 */

const NO_SWITCH = 'This PiKVM has no Switch, so Faceplate shows its overview.';

const tabsOf = (page: Page) => page.getByRole('navigation', { name: 'Screens' });
const overviewHeading = (page: Page) => page.getByRole('heading', { name: 'Device', exact: true });
const computersHeading = (page: Page) =>
    page.getByRole('heading', { name: 'Computers', exact: true });

/** Counts each request for the Computers chunk. */
const countChunk = (page: Page) => {
    const asked: string[] = [];
    page.on('request', (request: Request) => {
        if (/\/assets\/computers-[\w-]+\.js$/.test(request.url())) asked.push(request.url());
    });
    return asked;
};

/** The lines said that are the one given. */
const saidTimes = async (page: Page, line: string) => {
    const said = await saidOf(page);
    return Array.isArray(said) ? said.filter((each) => each === line).length : 0;
};

test('shows a tab for each screen on a Switch with ports, the open one marked as the page', async ({
    page,
}) => {
    await page.goto('./');
    const tabs = tabsOf(page);
    await expect(tabs.getByRole('link')).toHaveText(['Overview', 'Computers']);
    await expect(tabs.getByRole('link', { name: 'Overview' })).toHaveAttribute(
        'aria-current',
        'page'
    );
    await expect(tabs.getByRole('link', { name: 'Computers' })).not.toHaveAttribute(
        'aria-current',
        /.*/
    );
    await tabs.getByRole('link', { name: 'Computers' }).click();
    await expect(tabs.getByRole('link', { name: 'Computers' })).toHaveAttribute(
        'aria-current',
        'page'
    );
    await expect(tabs.getByRole('link', { name: 'Overview' })).not.toHaveAttribute(
        'aria-current',
        /.*/
    );
});

for (const [name, start] of [
    ['the extra', './'],
    ['the demo', DEMO],
] as const)
    test(`opens each screen at its own address in ${name}, with its title, through a tab, Back, Forward and a reload`, async ({
        page,
    }) => {
        await page.goto(start);
        const home = page.url();
        await expect(page).toHaveTitle('Faceplate');
        await expect(overviewHeading(page)).toBeVisible();
        await tabsOf(page).getByRole('link', { name: 'Computers' }).click();
        await expect(page).toHaveURL(/\/computers\.html$/);
        await expect(page).toHaveTitle('Computers - Faceplate');
        await expect(computersHeading(page)).toBeFocused();
        await page.reload();
        await expect(page).toHaveURL(/\/computers\.html$/);
        await expect(page).toHaveTitle('Computers - Faceplate');
        await expect(computersHeading(page)).toBeVisible();
        await expect(
            page.getByRole('list', { name: 'Computers' }).getByRole('listitem')
        ).toHaveCount(4);
        await page.goBack();
        await expect(page).toHaveURL(home);
        await expect(page).toHaveTitle('Faceplate');
        await expect(overviewHeading(page)).toBeVisible();
        await page.reload();
        await expect(page).toHaveURL(home);
        await expect(overviewHeading(page)).toBeVisible();
        await page.goForward();
        await expect(page).toHaveURL(/\/computers\.html$/);
        await expect(page).toHaveTitle('Computers - Faceplate');
        await expect(computersHeading(page)).toBeVisible();
    });

/** Each press of a link that asks the browser for a new tab or window. */
const PRESSES: [string, NonNullable<Parameters<Locator['click']>[0]>][] = [
    // Control on Linux and Windows, and Meta on macOS, where Control with a press opens a menu.
    ['Control or Meta', { modifiers: ['ControlOrMeta'] }],
    ['Meta', { modifiers: ['Meta'] }],
    ['Shift', { modifiers: ['Shift'] }],
    ['the middle button', { button: 'middle' }],
];

for (const [name, press] of PRESSES)
    test(`leaves a press of a tab with ${name} to the browser`, async ({ page, context }) => {
        // Each press as a listener on the window hears it, after the page's own: whether the page
        // kept the browser from following the link, and how often it pushed an address. It is
        // reported out of the page, since on Linux the browser follows a press with Meta in place.
        const heard: { prevented: boolean; pushed: number }[] = [];
        await page.exposeFunction('heardPress', (prevented: boolean, pushed: number) =>
            heard.push({ prevented, pushed })
        );
        await page.addInitScript(() => {
            let pushed = 0;
            const push = history.pushState.bind(history);
            history.pushState = (...args: Parameters<History['pushState']>) => {
                pushed += 1;
                push(...args);
            };
            for (const type of ['click', 'auxclick'])
                window.addEventListener(type, (event) => {
                    const report: unknown = Reflect.get(window, 'heardPress');
                    if (typeof report === 'function')
                        Reflect.apply(report, window, [event.defaultPrevented, pushed]);
                });
        });
        await page.goto('./');
        await expect(tabsOf(page)).toBeVisible();
        const opened: Page[] = [];
        context.on('page', (other) => opened.push(other));
        await tabsOf(page).getByRole('link', { name: 'Computers' }).click(press);
        await expect.poll(() => heard.length).toBeGreaterThan(0);
        expect(heard.filter(({ prevented, pushed }) => prevented || pushed > 0)).toEqual([]);
        for (const other of opened) await other.close();
    });

test('opens the overview at the Computers address on a device with no Switch, and says why once', async ({
    page,
}) => {
    const chunk = countChunk(page);
    await recordSaid(page);
    await page.route('**/api/info', (route) =>
        route.fulfill({ contentType: 'application/json', body: infoBodyOf('v2') })
    );
    await answerSocket(page, v2.events);
    // The stand-in's login returns only to the overview, so the Computers address is opened after it.
    await page.goto('./');
    await expectShown(page, SHOWN.v2);
    await page.goto('computers.html');
    await expect(page).toHaveURL(/\/extras\/faceplate\/$/);
    await expect(page).toHaveTitle('Faceplate');
    await expectShown(page, SHOWN.v2);
    await expect.poll(() => saidTimes(page, NO_SWITCH)).toBe(1);
    await expect(tabsOf(page)).toHaveCount(0);
    await expect(computersHeading(page)).toHaveCount(0);
    expect(chunk).toEqual([]);
});

test('opens the overview when the Switch goes away under a port, focus on its heading', async ({
    page,
}) => {
    const sockets = await relaySocket(page);
    await recordSaid(page);
    await page.goto('./');
    await page.goto('computers.html');
    const list = page.getByRole('list', { name: 'Computers' });
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await list.getByRole('button').nth(1).focus();
    const whole = v4plus.events.find(({ event_type }) => event_type === 'switch');
    const event = { ...(isObject(whole?.event) ? whole.event : {}), model: { ports: [] } };
    sockets.at(-1)?.route.send(JSON.stringify({ event_type: 'switch', event }));
    await expect(page).toHaveURL(/\/extras\/faceplate\/$/);
    await expect(overviewHeading(page)).toBeFocused();
    await expect.poll(() => saidTimes(page, NO_SWITCH)).toBe(1);
    await expect(tabsOf(page)).toHaveCount(0);
});

test('opens the overview when the demo switches to the V2 on the Computers screen, focus kept on the picker', async ({
    page,
}) => {
    const chunk = countChunk(page);
    await recordSaid(page);
    await page.goto(`${DEMO}computers.html`);
    await expect(page.getByRole('list', { name: 'Computers' }).getByRole('listitem')).toHaveCount(
        4
    );
    await switchReady(page);
    const picked = page.getByRole('radio', { name: NOTICE.v2 });
    await picked.check();
    await expect(page).toHaveURL(DEMO);
    await expect(page).toHaveTitle('Faceplate');
    await expectShown(page, SHOWN.v2);
    await expect.poll(() => saidTimes(page, NO_SWITCH)).toBe(1);
    await expect(picked).toBeFocused();
    await expect(tabsOf(page)).toHaveCount(0);
    expect(chunk).toHaveLength(1);
});

test("keeps the Computers address while the Switch's whole state is on its way", async ({
    page,
}) => {
    const chunk = countChunk(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    const pong = JSON.stringify({ event_type: 'pong', event: {} });
    await page.routeWebSocket(SOCKET, (socket: WebSocketRoute) => {
        socket.onMessage((message) => {
            if (typeof message === 'string' && message.includes('"ping"')) socket.send(pong);
        });
        void held.then(() => {
            for (const event of v4plus.events) socket.send(JSON.stringify(event));
        });
    });
    await page.goto('./');
    await expectShown(page, SHOWN.v4plus);
    await page.goto('computers.html');
    await expect(page.getByText('Loading the computers.', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/computers\.html$/);
    expect(chunk).toEqual([]);
    release();
    await expect(page.getByRole('list', { name: 'Computers' }).getByRole('listitem')).toHaveCount(
        4
    );
    await expect(page).toHaveURL(/\/computers\.html$/);
    expect(chunk).toHaveLength(1);
});
