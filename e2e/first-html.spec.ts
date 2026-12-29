import type { ElementHandle, Page } from '@playwright/test';

import {
    alertOf,
    DEMO,
    expect,
    expectShown,
    NOTICE,
    SHOWN,
    statusLineOf,
    switchReady,
    test,
} from './support.ts';

/*
 * The first HTML is the page's frame, which the script takes over in place. What it says before the
 * script arrives, word for word: the waiting line, the reload line once the script is plainly slow
 * or blocked, and the line for a browser with scripts off.
 */

const WAITING = 'Loading Faceplate.';
const RELOAD = 'Faceplate is taking longer than it should to load. Reload the page to try again.';
const NOSCRIPT = 'Faceplate needs JavaScript. Turn it on in this browser and reload the page.';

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
    await expect(page.getByText(RELOAD)).toBeHidden();
    release();
    await expectShown(page, SHOWN.v4plus);
    await expect(page.getByText(WAITING)).toHaveCount(0);
    await expect(page.getByText(RELOAD)).toHaveCount(0);
});

test('says to reload only after the waiting line, when the script is blocked', async ({ page }) => {
    await page.route(SCRIPT, (route) => route.abort());
    await page.goto('./');
    const waiting = page.getByText(WAITING);
    await expect(waiting).toBeVisible();
    await expect(waiting).toBeInViewport();
    const kept = await waiting.elementHandle();
    await expect(page.getByText(RELOAD)).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: RELOAD })).toHaveText(RELOAD);
    await expect(page.getByText(RELOAD)).toBeVisible({ timeout: 20_000 });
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
        await expect(page.getByText(WAITING)).toBeHidden();
        await expect(page.getByText(RELOAD)).toBeHidden();
        // It is read after the Device heading, outside any part a reader is told is busy.
        expect(await line.evaluate((element) => element.closest('[aria-busy]'))).toBeNull();
        expect(
            await line.evaluate(
                (element) => element.closest('section')?.querySelector('h2')?.textContent
            )
        ).toBe('Device');
    });
});

/** The parts of the frame the script takes over, each by its element. */
const FRAME = {
    bar: '.dk-app-bar',
    title: 'h1',
    heading: 'section > h2',
    room: '.dk-room',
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
    const statuses: ElementHandle[] = await page.locator('.dk-waiting').elementHandles();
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

test('writes nothing on the status line on the first load, however slow', async ({ page }) => {
    // Every change to the status line is kept from the first byte, before a test could look.
    await page.addInitScript(() => {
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
    expect(await page.evaluate((): unknown => Reflect.get(window, 'statusWrites'))).toEqual([]);
    await expect(statusLineOf(page)).toHaveText('');
});

test('says the device is loading only once Try again is pressed, and keeps the noscript line out of the busy part', async ({
    page,
}) => {
    await page.route('**/api/info', (route) => route.abort());
    await page.goto('./');
    await expect(alertOf(page)).toContainText('The PiKVM could not be reached');
    await page.unroute('**/api/info');
    const release = await hold(page, '**/api/info');
    await page.getByRole('button', { name: 'Try again' }).click();
    // The status line says it too, once the wait outlasts --dk-wait, so the line is found in the room.
    await expect(
        page.locator(FRAME.room).getByText('Loading the device.', { exact: true })
    ).toBeVisible();
    await expect(page.locator(FRAME.room)).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByText(WAITING)).toHaveCount(0);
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
