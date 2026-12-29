import type { ElementHandle, Page } from '@playwright/test';

import {
    alertOf,
    DEMO,
    expect,
    expectOverview,
    expectShown,
    NOTICE,
    OVERVIEW,
    recordWrites,
    roomsOf,
    SECTION_NAMES,
    sectionOf,
    SHOWN,
    statusLineOf,
    switchReady,
    test,
    valuesOf,
    writesOf,
} from './support.ts';

/*
 * The first HTML is the page's frame, which the script takes over in place. What it says before the
 * script arrives, word for word: the waiting line, the reload line once the script is plainly slow
 * or blocked, and the line for a browser with scripts off.
 */

const WAITING = 'Loading Faceplate.';
const RELOAD = 'Slow to load. Reload the page.';
const NOSCRIPT = 'Faceplate needs JavaScript. Turn it on in this browser and reload the page.';

/**
 * The first HTML's two statuses, by their role, since the Model room's copy holds the reload line's
 * words too, hidden from sight and from readers. A hidden status is still found, so a test can hold
 * it hidden.
 */
const statusOf = (page: Page, words: string) =>
    page.getByRole('status', { includeHidden: true }).getByText(words, { exact: true });

/** The page's script, which a test holds back or blocks. */
const SCRIPT = '**/extras/faceplate/assets/*.js';

/** Holds back every request a pattern matches until released. */
const hold = async (page: Page, pattern: string) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route(pattern, async (route) => {
        await held;
        await route.fallback();
    });
    return () => release();
};

test('says the page is loading while its script is slow, and draws the page once it comes', async ({
    page,
}) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route(SCRIPT, async (route) => {
        await held;
        await route.fallback();
    });
    await page.goto('./', { waitUntil: 'commit' });
    await expect(page.getByRole('status').filter({ hasText: WAITING })).toHaveText(WAITING);
    await expect(statusOf(page, RELOAD)).toBeHidden();
    release();
    await expectShown(page, SHOWN.v4plus);
    await expect(statusOf(page, WAITING)).toHaveCount(0);
    await expect(statusOf(page, RELOAD)).toHaveCount(0);
});

test('says to reload only after the waiting line, when the script is blocked', async ({ page }) => {
    await page.route(SCRIPT, (route) => route.abort());
    await page.goto('./');
    const waiting = statusOf(page, WAITING);
    await expect(waiting).toBeVisible();
    await expect(waiting).toBeInViewport();
    const kept = await waiting.elementHandle();
    await expect(statusOf(page, RELOAD)).toBeHidden();
    await expect(statusOf(page, RELOAD)).toHaveText(RELOAD);
    await expect(statusOf(page, RELOAD)).toBeVisible({ timeout: 20_000 });
    // The room shows only the latest line to show, so the waiting line, the same node, is out of
    // sight once the reload line takes its place.
    expect(await kept.evaluate((element) => element.isConnected)).toBe(true);
    await expect(waiting).not.toBeInViewport();
});

test.describe('with scripts off', () => {
    test.use({ javaScriptEnabled: false });

    test('says the page needs JavaScript, and shows no waiting line', async ({ page }) => {
        await page.goto('./');
        // Playwright's text matching passes over a noscript's words, so the line is found by its place.
        const line = page.locator('noscript > p');
        await expect(line).toBeVisible();
        await expect(line).toHaveText(NOSCRIPT);
        await expect(statusOf(page, WAITING)).toBeHidden();
        await expect(statusOf(page, RELOAD)).toBeHidden();
        // It is read after the Device heading, outside any part a reader is told is busy.
        expect(await line.evaluate((element) => element.closest('[aria-busy]'))).toBeNull();
        expect(
            await line.evaluate(
                (element) => element.closest('section')?.querySelector('h2')?.textContent
            )
        ).toBe('Device');
    });
});

/**
 * The parts of the frame the script takes over, each by its element: the Device section's heading
 * and the Model room, which holds the first HTML's statuses, are the first of their kind.
 */
const FRAME = {
    bar: '.dk-app-bar',
    title: 'h1',
    heading: 'section:first-child > h2',
    room: 'section:first-child dd .dk-room >> nth=0',
    theme: '.dk-theme-switch',
} as const;

test("keeps the frame's boxes and nodes as the script takes it over, and its waiting lines until the list draws", async ({
    page,
}) => {
    const releaseScript = await hold(page, SCRIPT);
    const releaseInfo = await hold(page, '**/api/info');
    await page.goto('./', { waitUntil: 'commit' });
    await expect(page.getByRole('status').filter({ hasText: WAITING })).toBeVisible();
    const parts = Object.entries(FRAME).map(([name, selector]) => ({
        name,
        handle: page.locator(selector).elementHandle(),
        box: page.locator(selector).boundingBox(),
    }));
    const before = await Promise.all(
        parts.map(async ({ name, handle, box }) => ({ name, handle: await handle, box: await box }))
    );
    const statuses: ElementHandle[] = await page
        .locator('.dk-waiting[role="status"]')
        .elementHandles();
    expect(statuses).toHaveLength(2);

    releaseScript();
    // The switch shows once the script attaches it, so the page is the script's from here on.
    await expect(page.getByRole('radio', { name: 'System' })).toBeVisible();
    for (const { name, handle, box } of before) {
        expect(await handle.evaluate((element) => element.isConnected), name).toBe(true);
        expect(await handle.boundingBox(), name).toEqual(box);
    }
    for (const status of statuses)
        expect(await status.evaluate((element) => element.isConnected)).toBe(true);
    await expect(page.getByText(WAITING)).toBeVisible();
    await expect(page.getByText('Loading the device.')).toHaveCount(0);
    expect(await page.locator(FRAME.room).getAttribute('aria-busy')).toBeNull();

    releaseInfo();
    await expectShown(page, SHOWN.v4plus);
    for (const status of statuses)
        expect(await status.evaluate((element) => element.isConnected)).toBe(false);
    for (const { name, handle } of before)
        expect(await handle.evaluate((element) => element.isConnected), name).toBe(true);
});

test('keeps every section, list, heading and term the first HTML draws, the same nodes, once the values draw', async ({
    page,
}) => {
    const releaseScript = await hold(page, SCRIPT);
    const releaseInfo = await hold(page, '**/api/info');
    await page.goto('./', { waitUntil: 'commit' });
    await expect(page.getByRole('status').filter({ hasText: WAITING })).toBeVisible();
    // Each of them as the first HTML draws it, before the script runs.
    const PARTS = '.dk-sections > section, .dk-sections dl, .dk-sections h2, .dk-sections dt';
    const kept = await page.evaluate((selector) => {
        const found = [...document.querySelectorAll(selector)];
        Object.assign(window, { kept: found });
        return found.length;
    }, PARTS);
    // Four sections, each with its heading and its list, and the sixteen terms.
    expect(kept).toBe(28);

    releaseScript();
    await expect(page.getByRole('radio', { name: 'System' })).toBeVisible();
    releaseInfo();
    await expectShown(page, SHOWN.v4plus);
    await expectOverview(page, OVERVIEW.v4plus);
    expect(
        await page.evaluate((selector) => {
            const before: unknown = Reflect.get(window, 'kept');
            const now = [...document.querySelectorAll(selector)];
            return (
                Array.isArray(before) &&
                before.length === now.length &&
                before.every((element, at) => element === now[at] && now[at]?.isConnected)
            );
        }, PARTS)
    ).toBe(true);
});

test('writes nothing on the status line on the first load, however slow', async ({ page }) => {
    await recordWrites(page);
    await page.route('**/api/info', async (route) => {
        // Slower than design-kit's wait, so a loading line would have been written.
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.fallback();
    });
    await page.goto('./');
    expect(await statusLineOf(page).count()).toBe(1);
    await expectShown(page, SHOWN.v4plus);
    // Long enough after the list for a "loaded" line to have been written.
    await page.waitForTimeout(500);
    expect(await writesOf(page)).toEqual([]);
    await expect(statusLineOf(page)).toHaveText('');
});

test('says the device is loading only once Try again is pressed, and keeps the noscript line out of the busy part', async ({
    page,
}) => {
    await page.route('**/api/info', (route) => route.abort());
    await page.goto('./');
    await expect(alertOf(page)).toContainText("Faceplate couldn't reach the PiKVM");
    await page.unroute('**/api/info');
    const release = await hold(page, '**/api/info');
    await page.getByRole('button', { name: 'Try again' }).click();
    // The status line says it too, once the wait outlasts --dk-wait, so the line is found in the room.
    await expect(
        page.locator(FRAME.room).getByText('Loading the device.', { exact: true })
    ).toBeVisible();
    await expect(page.locator(FRAME.room)).toHaveAttribute('aria-busy', 'true');
    // Each other section's first room says it is loading too, and every room is busy.
    for (const name of SECTION_NAMES) {
        const rooms = roomsOf(sectionOf(page, name));
        await expect(rooms.first().getByText('Loading.', { exact: true }), name).toBeVisible();
        await expect(valuesOf(sectionOf(page, name)), name).toHaveText(['Loading.']);
        for (const room of await rooms.all())
            await expect(room).toHaveAttribute('aria-busy', 'true');
    }
    await expect(statusOf(page, WAITING)).toHaveCount(0);
    expect(
        await page.locator('noscript').evaluate((element) => element.closest('[aria-busy]'))
    ).toBeNull();
    release();
    await expectShown(page, SHOWN.v4plus);
    expect(await page.locator(FRAME.room).getAttribute('aria-busy')).toBeNull();
});

test.describe('the demo', () => {
    /** The demo's script, which a test holds back. */
    const DEMO_SCRIPT = '**/faceplate/assets/*.js';

    test('says it shows recorded data before its script runs, with the switch off until it does', async ({
        page,
    }) => {
        const release = await hold(page, DEMO_SCRIPT);
        await page.goto(DEMO, { waitUntil: 'commit' });
        const heading = page.getByRole('heading', { level: 2, name: NOTICE.heading });
        await expect(heading).toBeVisible();
        await expect(page.getByText(NOTICE.text, { exact: true })).toBeVisible();
        const choices = page.getByRole('radiogroup', { name: NOTICE.label });
        const v4plus = choices.getByRole('radio', { name: NOTICE.v4plus });
        const radios = [v4plus, choices.getByRole('radio', { name: NOTICE.v2 })];
        for (const radio of radios) await expect(radio).toBeDisabled();
        await expect(v4plus).toBeChecked();
        const nodes = [await heading.elementHandle(), await choices.elementHandle()];
        const box = await choices.boundingBox();

        release();
        await switchReady(page);
        await expectShown(page, SHOWN.v4plus);
        for (const radio of radios) await expect(radio).toBeEnabled();
        for (const node of nodes)
            expect(await node.evaluate((element) => element.isConnected)).toBe(true);
        expect(await choices.boundingBox()).toEqual(box);
    });
});

test("keeps the Computers file's heading, line, waiting statuses and theme switch through hydration, and says nothing", async ({
    page,
}) => {
    // The stand-in's login returns only to the overview, so the Computers file is opened after it.
    await page.goto('./');
    await recordWrites(page);
    const releaseScript = await hold(page, SCRIPT);
    const releaseInfo = await hold(page, '**/api/info');
    await page.goto('computers.html', { waitUntil: 'commit' });
    await expect(page.getByRole('status').filter({ hasText: WAITING })).toBeVisible();
    const heading = page.getByRole('heading', { name: 'Computers', exact: true });
    await expect(heading).toBeVisible();
    await expect(page.locator('section > p').first()).toHaveText(
        'Each port on the PiKVM Switch connects one computer. Press "Use" on a port to control that computer through the PiKVM. Its button then reads "In use".'
    );
    const parts = {
        heading: await heading.elementHandle(),
        line: await page.locator('section > p').first().elementHandle(),
        theme: await page.locator(FRAME.theme).elementHandle(),
    };
    const statuses = await page.locator('.dk-waiting[role="status"]').elementHandles();
    expect(statuses).toHaveLength(2);

    releaseScript();
    await expect(page.getByRole('radio', { name: 'System' })).toBeVisible();
    for (const [name, handle] of Object.entries(parts))
        expect(await handle.evaluate((element) => element.isConnected), name).toBe(true);
    for (const status of statuses)
        expect(await status.evaluate((element) => element.isConnected)).toBe(true);

    releaseInfo();
    await expect(page.getByRole('list', { name: 'Computers' }).getByRole('listitem')).toHaveCount(
        4
    );
    for (const [name, handle] of Object.entries(parts))
        expect(await handle.evaluate((element) => element.isConnected), name).toBe(true);
    expect(await writesOf(page)).toEqual([]);
});
