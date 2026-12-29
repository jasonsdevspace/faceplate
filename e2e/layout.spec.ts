import type { Page } from '@playwright/test';

import { LOST_TITLE } from '../src/app/live.ts';
import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import {
    alertOf,
    answerInfo,
    axeFindings,
    DEMO,
    DEVICE_TERMS,
    expect,
    expectOverview,
    expectShown,
    infoBodyOf,
    infoWithHost,
    infoWithVersion,
    isObject,
    NOTICE,
    OVERVIEW,
    type OverviewShown,
    relaySocket,
    SECTION_NAMES,
    sectionOf,
    SHOWN,
    SOCKET,
    switchReady,
    TERMS,
    test,
    textSize,
    valuesOf,
    warningOf,
} from './support.ts';

/** Holds `/api/info` back until released, so a test sees the page while it loads. */
const holdInfo = async (page: Page) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route('**/api/info', async (route) => {
        await held;
        await route.fallback();
    });
    return () => release();
};

/** Whatever scrolls sideways or clips a description, by its name. */
const overflow = (page: Page) =>
    page.evaluate(() => {
        const found: string[] = [];
        const root = document.documentElement;
        if (root.scrollWidth > root.clientWidth) found.push('the page scrolls sideways');
        const body = document.querySelector('.dk-app-body');
        if (body && body.scrollWidth > body.clientWidth) found.push('the body scrolls sideways');
        for (const dd of document.querySelectorAll('dd'))
            if (dd.scrollWidth > dd.clientWidth)
                found.push(`a description is clipped: ${dd.textContent}`);
        return found;
    });

/** A kvmd below the floor, and the title of the notice it shows. */
const OLD_KVMD = '4.99';
const OLD_TITLE = "This PiKVM's kvmd is older than Faceplate supports";

/**
 * Answers `/api/info` with the body given and, unlike `answerInfo`, routes no socket, so
 * `relaySocket` keeps it.
 */
const answerInfoOnly = (page: Page, body: string) =>
    page.route('**/api/info', (route) => route.fulfill({ contentType: 'application/json', body }));

const LONG_HOST = 'pikvm-with-a-host-name-far-longer-than-any-screen-is-wide-in-the-lab';

/** A host name of one label of 40 letters, which has no place to break. */
const UNBROKEN_HOST = 'pikvmwithahostnameofonelabelandnobreaksx';

test.describe('the fit', () => {
    for (const width of [320, 1280])
        for (const times of [1, 2])
            for (const look of ['light', 'dark', 'forced'] as const)
                test(`${width} pixels, ${times}x text, ${look}`, async ({ page }) => {
                    await page.setViewportSize({ width, height: 800 });
                    await page.emulateMedia(
                        look === 'forced'
                            ? { forcedColors: 'active' }
                            : { colorScheme: look, forcedColors: 'none' }
                    );
                    await answerInfo(page, infoWithHost(LONG_HOST));
                    await page.goto('./');
                    expect(
                        await page.evaluate(() => matchMedia('(forced-colors: active)').matches)
                    ).toBe(look === 'forced');
                    await textSize(page, times);
                    await expectShown(page, { ...SHOWN.v4plus, host: LONG_HOST });
                    expect(await overflow(page)).toEqual([]);
                    await page.unroute('**/api/info');
                    await page.route('**/api/info', (route) => route.abort());
                    await page.reload();
                    await textSize(page, times);
                    await expect(alertOf(page)).toContainText("Faceplate couldn't reach the PiKVM");
                    expect(await overflow(page)).toEqual([]);
                });
});

test.describe('the fit with the warning shown', () => {
    for (const [screen, address] of [
        ['the overview', './'],
        ['the Computers screen', 'computers.html'],
    ] as const)
        for (const width of [320, 1280])
            for (const times of [1, 2])
                test(`${screen}, ${width} pixels, ${times}x text`, async ({ page }) => {
                    await page.setViewportSize({ width, height: 800 });
                    let down = false;
                    // A kvmd below the floor, so the notice for it shows beside the warning.
                    const sockets = await relaySocket(page, () => down, OLD_KVMD);
                    await answerInfoOnly(page, infoWithVersion(OLD_KVMD));
                    await page.goto('./');
                    await textSize(page, times);
                    await expectShown(page, {
                        ...SHOWN.v4plus,
                        kvmd: `${OLD_KVMD}, Older than supported`,
                    });
                    if (address !== './') {
                        await page.getByRole('link', { name: 'Computers' }).click();
                        await expect(
                            page.getByRole('heading', { name: 'Computers' })
                        ).toBeVisible();
                    }
                    down = true;
                    await expect.poll(() => sockets.length).toBe(1);
                    await sockets[0]?.route.close();
                    await expect(warningOf(page)).toBeVisible();
                    const floor = page.locator('.dk-app-body > :last-child');
                    await expect(floor).toContainText(OLD_TITLE);
                    // One warning for the whole page, first in the body and outside every screen.
                    await expect(warningOf(page)).toHaveCount(1);
                    await expect(page.locator('.dk-app-body > :first-child')).toContainText(
                        LOST_TITLE
                    );
                    await expect(page.locator('section').locator(warningOf(page))).toHaveCount(0);
                    await expect(warningOf(page)).toBeInViewport();
                    expect(await overflow(page)).toEqual([]);
                });
});

test.describe('a host name with no break in it', () => {
    for (const times of [1, 2])
        test(`wraps inside the column at 320 pixels and ${times}x text`, async ({ page }) => {
            expect(UNBROKEN_HOST).toMatch(/^[a-z]{40}$/);
            await page.setViewportSize({ width: 320, height: 800 });
            await answerInfo(page, infoWithHost(UNBROKEN_HOST));
            await page.goto('./');
            await textSize(page, times);
            await expectShown(page, { ...SHOWN.v4plus, host: UNBROKEN_HOST });
            expect(await overflow(page)).toEqual([]);
        });
});

for (const times of [1, 2])
    test(`keeps the theme switch still when the list arrives on the first load, at ${times}x text`, async ({
        page,
    }) => {
        const release = await holdInfo(page);
        await page.goto('./');
        await textSize(page, times);
        // The group draws no box of its own, so the switch is placed by its first choice.
        const theme = page.getByRole('radio', { name: 'System' });
        await expect(theme).toBeVisible();
        // The first HTML's waiting line shows once the wait outlasts --dk-wait.
        await expect(page.getByText('Loading Faceplate.', { exact: true })).toBeVisible();
        const before = (await theme.boundingBox())?.y;
        expect(before).toBeGreaterThan(0);
        release();
        await expectShown(page, SHOWN.v4plus);
        const after = (await theme.boundingBox())?.y;
        expect(after).toBe(before);
    });

/**
 * Holds the event socket until released, then sends the events given, as kvmd sends a new socket
 * each part's whole state, and a pong for each ping, the one sent while it was held included.
 */
const holdSocket = async (page: Page, events: readonly unknown[]) => {
    let released = false;
    const held: (() => void)[] = [];
    const pong = JSON.stringify({ event_type: 'pong', event: {} });
    await page.routeWebSocket(SOCKET, (socket) => {
        let pinged = false;
        socket.onMessage((message) => {
            if (typeof message !== 'string' || !message.includes('"ping"')) return;
            if (released) socket.send(pong);
            else pinged = true;
        });
        const answer = () => {
            for (const event of events) socket.send(JSON.stringify(event));
            if (pinged) socket.send(pong);
        };
        if (released) answer();
        else held.push(answer);
    });
    return () => {
        released = true;
        for (const answer of held.splice(0)) answer();
    };
};

/** A V2 whose virtual drive is turned off in kvmd's settings, the event as its socket sends it. */
const driveOff = (events: readonly { event_type: string; event: unknown }[]) =>
    events.map((event) =>
        event.event_type === 'msd'
            ? {
                  event_type: 'msd',
                  event: { ...(isObject(event.event) ? event.event : {}), enabled: false },
              }
            : event
    );

const PROFILES = {
    'the V4 Plus': {
        info: infoBodyOf('v4plus'),
        events: v4plus.events,
        device: SHOWN.v4plus,
        overview: OVERVIEW.v4plus,
    },
    'the V2': {
        info: infoBodyOf('v2'),
        events: v2.events,
        device: SHOWN.v2,
        overview: OVERVIEW.v2,
    },
    'a V2 with its drive off': {
        info: infoBodyOf('v2'),
        events: driveOff(v2.events),
        device: SHOWN.v2,
        overview: {
            ...OVERVIEW.v2,
            Services: ['Stopped, no one is watching', 'Online', 'Online', "Off in kvmd's settings"],
        },
    },
} as const;

/** Where every heading and the theme switch sit, by their boxes. */
const places = async (page: Page) => {
    const boxes = [];
    for (const heading of await page.getByRole('heading').all())
        boxes.push(await heading.boundingBox());
    boxes.push(await page.getByRole('radio', { name: 'System' }).boundingBox());
    return boxes;
};

/** WCAG's text spacing, on every element, by a sheet the page adopts, which its policy allows. */
const textSpacing = (page: Page) =>
    page.evaluate(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
            '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }'
        );
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });

test.describe('nothing moves as the values come', () => {
    for (const [name, profile] of Object.entries(PROFILES))
        for (const width of [320, 1280])
            for (const times of [1, 2])
                for (const spaced of [false, true])
                    test(`${name}, at ${width} pixels and ${times}x text${spaced ? ', under WCAG text spacing' : ''}`, async ({
                        page,
                    }) => {
                        await page.setViewportSize({ width, height: 800 });
                        const releaseSocket = await holdSocket(page, profile.events);
                        let releaseInfo = () => {};
                        const info = new Promise<void>((resolve) => {
                            releaseInfo = resolve;
                        });
                        await page.route('**/api/info', async (route) => {
                            await info;
                            await route.fulfill({
                                contentType: 'application/json',
                                body: profile.info,
                            });
                        });
                        await page.goto('./');
                        await textSize(page, times);
                        if (spaced) await textSpacing(page);
                        await expect(page.getByRole('radio', { name: 'System' })).toBeVisible();
                        await expect(
                            page.getByText('Loading Faceplate.', { exact: true })
                        ).toBeVisible();
                        const before = await places(page);
                        expect(before).toHaveLength(6);

                        releaseInfo();
                        await expectShown(page, profile.device);
                        await expect(valuesOf(sectionOf(page, 'Services'))).toHaveText([
                            'Loading.',
                        ]);
                        expect(await places(page)).toEqual(before);

                        releaseSocket();
                        await expectOverview(page, profile.overview);
                        expect(await places(page)).toEqual(before);
                    });
});

/** The Computers screen's ports, which stand beside their copy in the room. */
const portsOf = (page: Page) => page.getByRole('list', { name: 'Computers' }).getByRole('listitem');

/**
 * Whatever on the Computers screen leaves the body or cuts a word, by its name: a tile outside the
 * body's box, a button outside its tile's, or a title or detail wider than its box.
 */
const tilesOutside = (page: Page) =>
    page.evaluate(() => {
        const found: string[] = [];
        const body = document.querySelector('.dk-app-body')?.getBoundingClientRect();
        if (!body) return ['no body'];
        const inside = (inner: DOMRect, outer: DOMRect) =>
            inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5;
        const tiles = document.querySelectorAll(
            '.dk-room > :not(.dk-room-copy) .dk-rows-tiles .dk-row'
        );
        if (tiles.length === 0) found.push('no tiles');
        for (const tile of tiles) {
            const box = tile.getBoundingClientRect();
            const title = tile.querySelector('.dk-row-title')?.textContent ?? '';
            if (!inside(box, body)) found.push(`the tile ${title} leaves the body`);
            const button = tile.querySelector('button')?.getBoundingClientRect();
            if (!button || !inside(button, box))
                found.push(`the button of ${title} leaves its tile`);
            for (const part of tile.querySelectorAll(
                '.dk-row-title, .dk-row-detail, .dk-button-label'
            ))
                if (part.scrollWidth > part.clientWidth + 0.5)
                    found.push(`a word is cut in ${part.textContent}`);
        }
        return found;
    });

test.describe('the Computers screen', () => {
    for (const width of [320, 1280])
        for (const times of [1, 2])
            for (const spaced of [false, true])
                test(`keeps the theme switch still as the ports come, at ${width} pixels and ${times}x text${spaced ? ', under WCAG text spacing' : ''}`, async ({
                    page,
                }) => {
                    await page.setViewportSize({ width, height: 800 });
                    await page.goto('./');
                    const releaseSocket = await holdSocket(page, v4plus.events);
                    const releaseInfo = await holdInfo(page);
                    await page.goto('computers.html');
                    await textSize(page, times);
                    if (spaced) await textSpacing(page);
                    const theme = page.getByRole('radio', { name: 'System' });
                    await expect(theme).toBeVisible();
                    await expect(
                        page.getByText('Loading Faceplate.', { exact: true })
                    ).toBeVisible();
                    const before = (await theme.boundingBox())?.y;
                    expect(before).toBeGreaterThan(0);
                    releaseInfo();
                    await expect(
                        page.getByText('Loading the computers.', { exact: true })
                    ).toBeVisible();
                    expect((await theme.boundingBox())?.y).toBe(before);
                    releaseSocket();
                    await expect(portsOf(page)).toHaveCount(4);
                    expect((await theme.boundingBox())?.y).toBe(before);
                });

    for (const width of [320, 1280])
        for (const times of [1, 2])
            for (const look of ['light', 'dark', 'forced'] as const)
                test(`fits at ${width} pixels, ${times}x text, ${look}`, async ({ page }) => {
                    await page.setViewportSize({ width, height: 800 });
                    await page.emulateMedia(
                        look === 'forced'
                            ? { forcedColors: 'active' }
                            : { colorScheme: look, forcedColors: 'none' }
                    );
                    await page.goto('./');
                    await page.goto('computers.html');
                    await textSize(page, times);
                    await expect(portsOf(page)).toHaveCount(4);
                    expect(await overflow(page)).toEqual([]);
                    expect(await tilesOutside(page)).toEqual([]);
                });

    for (const times of [1, 2])
        test(`fits at 320 pixels and ${times}x text under WCAG text spacing`, async ({ page }) => {
            await page.setViewportSize({ width: 320, height: 800 });
            await page.goto('./');
            await page.goto('computers.html');
            await textSize(page, times);
            await textSpacing(page);
            await expect(portsOf(page)).toHaveCount(4);
            expect(await overflow(page)).toEqual([]);
            expect(await tilesOutside(page)).toEqual([]);
        });
});

test('keeps the switch still and fits at 320 pixels and twice the text under WCAG text spacing, on the first load', async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 800 });
    const release = await holdInfo(page);
    await page.goto('./');
    await textSize(page, 2);
    await textSpacing(page);
    const theme = page.getByRole('radio', { name: 'System' });
    await expect(page.getByText('Loading Faceplate.', { exact: true })).toBeVisible();
    await expect(theme).toBeVisible();
    const before = (await theme.boundingBox())?.y;
    expect(before).toBeGreaterThan(0);
    expect(await overflow(page)).toEqual([]);
    release();
    await expectShown(page, SHOWN.v4plus);
    expect((await theme.boundingBox())?.y).toBe(before);
    expect(await overflow(page)).toEqual([]);
});

/** The first HTML's reload line, and the copy of the Model room it stands in. */
const STALLED = '.dk-room > .dk-waiting.stalled';
const MODEL_COPY = '.dk-room:has(> .dk-waiting.stalled) > .dk-room-copy';

/**
 * How tall what a room's child holds is, from the child's top to its deepest last piece's lower
 * margin, so a child the room's grid stretches is measured by its content.
 */
const contentHeight = (page: Page, selector: string) =>
    page.locator(selector).evaluate((element) => {
        // The deepest last piece, since the Model room's copy holds the reload line in its status's
        // markup, whose paragraph's margin passes through the box around it.
        let last = element.lastElementChild;
        if (!last) return 0;
        while (last.lastElementChild) last = last.lastElementChild;
        const margin = Number.parseFloat(getComputedStyle(last).marginBlockEnd);
        return last.getBoundingClientRect().bottom + margin - element.getBoundingClientRect().top;
    });

test('keeps the switch still at 320 pixels and twice the text under WCAG text spacing, as the reload line shows with the script blocked', async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.route('**/extras/faceplate/assets/*.js', (route) => route.abort());
    await page.goto('./');
    await textSize(page, 2);
    await textSpacing(page);
    // With no script the switch is never attached, so it is placed by the room it keeps.
    const theme = page.locator('.dk-theme-switch');
    const reload = page.locator(STALLED);
    await expect(page.getByText('Loading Faceplate.', { exact: true })).toBeVisible();
    const before = (await theme.boundingBox())?.y;
    expect(before).toBeGreaterThan(0);
    await expect(reload.locator('.dk-loading')).toBeVisible({ timeout: 20_000 });
    expect((await theme.boundingBox())?.y).toBe(before);
    expect(await contentHeight(page, STALLED)).toBeLessThanOrEqual(
        await contentHeight(page, MODEL_COPY)
    );
    expect(await overflow(page)).toEqual([]);
});

test('keeps the switch still and fits at 320 pixels and twice the text under WCAG text spacing, on a load after Try again', async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.route('**/api/info', (route) => route.abort());
    await page.goto('./');
    await textSize(page, 2);
    await textSpacing(page);
    await expect(alertOf(page)).toContainText("Faceplate couldn't reach the PiKVM");
    await page.unroute('**/api/info');
    const release = await holdInfo(page);
    await page.getByRole('button', { name: 'Try again' }).click();
    const theme = page.getByRole('radio', { name: 'System' });
    await expect(
        page.locator('.dk-room').getByText('Loading the device.', { exact: true })
    ).toBeVisible();
    await expect(theme).toBeVisible();
    const before = (await theme.boundingBox())?.y;
    expect(before).toBeGreaterThan(0);
    expect(await overflow(page)).toEqual([]);
    release();
    await expectShown(page, SHOWN.v4plus);
    expect((await theme.boundingBox())?.y).toBe(before);
    expect(await overflow(page)).toEqual([]);
});

test('takes the keyboard from the skip link to main, Try again and the theme group', async ({
    page,
}) => {
    await page.route('**/api/info', (route) => route.abort());
    await page.goto('./');
    await expect(alertOf(page)).toContainText("Faceplate couldn't reach the PiKVM");
    // The switch's choices show a frame or two after it is attached.
    await expect(page.getByRole('radio', { name: 'System' })).toBeVisible();
    const reached: string[] = [];
    for (let at = 0; at < 4; at += 1) {
        await page.keyboard.press('Tab');
        reached.push(
            await page.evaluate(() => {
                const focused = document.activeElement;
                if (!focused) return '';
                if (focused.matches('input[type=radio]')) return 'the theme group';
                if (focused.matches('main')) return 'main';
                return `${focused.tagName.toLowerCase()} ${focused.textContent.trim()}`;
            })
        );
    }
    expect(reached).toEqual(['a Skip to content', 'main', 'button Try again', 'the theme group']);
});

test('takes the keyboard from the skip link to main and the theme group once loaded', async ({
    page,
}) => {
    await page.goto('./');
    await expectShown(page, SHOWN.v4plus);
    // The switch's choices show a frame or two after it is attached.
    await expect(page.getByRole('radio', { name: 'System' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('radio', { name: 'System' })).toBeFocused();
});

/** The theme switch's part of the tree, the same in every state. */
const THEME = `
            - radiogroup "Theme":
              - radio "System" [checked]
              - text: System
              - radio "Light"
              - text: Light
              - radio "Dark"
              - text: Dark Your choice is saved in this browser.`;

/** The terms of a section and their values as the tree reads them, each line at a term's depth. */
const terms = (pairs: readonly (readonly [string, string])[]) =>
    pairs
        .map(
            ([term, value]) =>
                `              - term: ${term}\n              - definition${value === '' ? '' : `: ${JSON.stringify(value)}`}`
        )
        .join('\n');

/** The three sections below the Device section, each with its terms and the values given. */
const below = (values: OverviewShown) =>
    SECTION_NAMES.map(
        (name) => `            - region "${name}":
              - /children: equal
              - heading "${name}" [level=2]
${terms(TERMS[name].map((term, at) => [term, values[name][at] ?? '']))}`
    ).join('\n');

/** The page's tree, with the Device section's parts and the sections below as given. */
const tree = (device: string, rest: string) => `
          - log
          - link "Skip to content":
            - /url: "#main-content"
          - banner:
            - heading "Faceplate" [level=1]
          - main:
            - /children: equal
            - region "Device":
              - /children: equal
              - heading "Device" [level=2]
${device}
${rest}${THEME}
        `;

/** Each section below the Device section with no value in any room. */
const EMPTY: OverviewShown = { Health: [], Services: [], 'Computer lights': [] };

/** Each section below the Device section after a failed load. */
const UNREACHED: OverviewShown = {
    Health: [
        "Faceplate couldn't reach the PiKVM",
        'Not known',
        'Not known',
        'Not known',
        'Not known',
    ],
    Services: ["Faceplate couldn't reach the PiKVM", 'Not known', 'Not known', 'Not known'],
    'Computer lights': ["Faceplate couldn't reach the PiKVM", 'Not known'],
};

test.describe('the tree', () => {
    test('while loading, in both themes', async ({ page }) => {
        for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme });
            const release = await holdInfo(page);
            await page.goto('./');
            await expect(page.getByText('Loading Faceplate.', { exact: true })).toBeVisible();
            await expect(page.locator('body')).toMatchAriaSnapshot(
                tree(
                    `              - alert
              - term: Model
              - definition:
                - status:
                  - paragraph: Loading Faceplate.
                - status
${terms(DEVICE_TERMS.slice(1).map((term) => [term, '']))}`,
                    below(EMPTY)
                )
            );
            expect(await axeFindings(page)).toEqual([]);
            release();
            await page.unroute('**/api/info');
        }
    });

    test('once loaded', async ({ page }) => {
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        await expectOverview(page, OVERVIEW.v4plus);
        const { model, board, host, kvmd, uptime } = SHOWN.v4plus;
        await expect(page.locator('body')).toMatchAriaSnapshot(
            tree(
                `              - alert
${terms([
    ['Model', model],
    ['Board', board],
    ['Host name', host],
    ['kvmd version', kvmd],
    ['Uptime', uptime],
])}`,
                below(OVERVIEW.v4plus)
            )
        );
    });

    test('once failed', async ({ page }) => {
        await page.route('**/api/info', (route) => route.abort());
        await page.goto('./');
        await expect(alertOf(page)).toContainText("Faceplate couldn't reach the PiKVM");
        await expect(page.locator('body')).toMatchAriaSnapshot(
            tree(
                `              - alert:
                - paragraph: "Error: Faceplate couldn't reach the PiKVM"
                - paragraph: Check that the PiKVM is on and connected to your network.
              - button "Try again"
${terms(DEVICE_TERMS.map((term) => [term, '']))}`,
                below(UNREACHED)
            )
        );
    });
});

test.describe('the demo', () => {
    for (const width of [320, 1280])
        for (const times of [1, 2])
            for (const look of ['light', 'dark', 'forced'] as const)
                test(`fits with either device at ${width} pixels, ${times}x text, ${look}`, async ({
                    page,
                }) => {
                    await page.setViewportSize({ width, height: 800 });
                    await page.emulateMedia(
                        look === 'forced'
                            ? { forcedColors: 'active' }
                            : { colorScheme: look, forcedColors: 'none' }
                    );
                    await page.goto(DEMO);
                    await textSize(page, times);
                    await expectShown(page, SHOWN.v4plus);
                    await expectOverview(page, OVERVIEW.v4plus);
                    expect(await overflow(page)).toEqual([]);
                    await switchReady(page);
                    await page.getByRole('radio', { name: NOTICE.v2 }).check();
                    await expectShown(page, SHOWN.v2);
                    await expectOverview(page, OVERVIEW.v2);
                    expect(await overflow(page)).toEqual([]);
                });

    test('fits at 320 pixels and twice the text under WCAG text spacing', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 800 });
        await page.goto(DEMO);
        await textSize(page, 2);
        await textSpacing(page);
        await expectShown(page, SHOWN.v4plus);
        expect(await overflow(page)).toEqual([]);
    });

    test('reads the notice and its switch under a heading of their own, before the device', async ({
        page,
    }) => {
        await page.goto(DEMO);
        await expectShown(page, SHOWN.v4plus);
        await switchReady(page);
        await expect(page.getByRole('heading')).toHaveText([
            'Faceplate',
            NOTICE.heading,
            'Device',
            'Health',
            'Services',
            'Computer lights',
        ]);
        await expect(page.locator('main')).toMatchAriaSnapshot(`
            - main:
              - heading "${NOTICE.heading}" [level=2]
              - paragraph: ${NOTICE.text}
              - radiogroup "${NOTICE.label}":
                - text: ${NOTICE.label}
                - radio "${NOTICE.v4plus}" [checked]
                - text: ${NOTICE.v4plus}
                - radio "${NOTICE.v2}"
                - text: ${NOTICE.v2}
              - region "Device":
                - heading "Device" [level=2]
              - region "Health":
                - heading "Health" [level=2]
              - region "Services":
                - heading "Services" [level=2]
              - region "Computer lights":
                - heading "Computer lights" [level=2]
        `);
    });
});
