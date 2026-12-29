import type { Page } from '@playwright/test';

import {
    alertOf,
    answerInfo,
    axeFindings,
    DEMO,
    expect,
    expectShown,
    infoWithHost,
    infoWithVersion,
    NOTICE,
    relaySocket,
    SHOWN,
    switchReady,
    test,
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

/** Sets the page's text size as a browser's setting does, by the root's font size. */
const textSize = (page: Page, times: number) =>
    page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size * 100}%`;
    }, times);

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
                    await expectShown(page, { host: LONG_HOST, kvmd: SHOWN.v4plus.kvmd });
                    expect(await overflow(page)).toEqual([]);
                    await page.unroute('**/api/info');
                    await page.route('**/api/info', (route) => route.abort());
                    await page.reload();
                    await textSize(page, times);
                    await expect(alertOf(page)).toContainText('The PiKVM could not be reached');
                    expect(await overflow(page)).toEqual([]);
                });
});

test.describe('the fit with the warning shown', () => {
    for (const width of [320, 1280])
        for (const times of [1, 2])
            test(`${width} pixels, ${times}x text`, async ({ page }) => {
                await page.setViewportSize({ width, height: 800 });
                let down = false;
                // A kvmd below the floor, so the notice for it shows beside the warning.
                const sockets = await relaySocket(page, () => down, OLD_KVMD);
                await answerInfoOnly(page, infoWithVersion(OLD_KVMD));
                await page.goto('./');
                await textSize(page, times);
                await expectShown(page, { host: SHOWN.v4plus.host, kvmd: OLD_KVMD });
                down = true;
                await expect.poll(() => sockets.length).toBe(1);
                await sockets[0]?.route.close();
                await expect(warningOf(page)).toBeVisible();
                const floor = page.locator('.dk-app-body > :last-child');
                await expect(floor).toContainText(OLD_TITLE);
                await expect(page.locator('section').locator(warningOf(page))).toBeVisible();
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
            await expectShown(page, { host: UNBROKEN_HOST, kvmd: SHOWN.v4plus.kvmd });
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

/** WCAG's text spacing, on every element, by a sheet the page adopts, which its policy allows. */
const textSpacing = (page: Page) =>
    page.evaluate(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
            '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }'
        );
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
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

/**
 * How tall what a room's child holds is, from the child's top to its last piece's lower margin, so
 * a child the room's grid stretches is measured by its content.
 */
const contentHeight = (page: Page, selector: string) =>
    page.locator(selector).evaluate((element) => {
        const last = element.lastElementChild;
        if (!last) return 0;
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
    const reload = page.locator('.dk-room > .dk-waiting.stalled');
    await expect(page.getByText('Loading Faceplate.', { exact: true })).toBeVisible();
    const before = (await theme.boundingBox())?.y;
    expect(before).toBeGreaterThan(0);
    await expect(reload.locator('.dk-loading')).toBeVisible({ timeout: 20_000 });
    expect((await theme.boundingBox())?.y).toBe(before);
    expect(await contentHeight(page, '.dk-room > .dk-waiting.stalled')).toBeLessThanOrEqual(
        await contentHeight(page, '.dk-room > .dk-room-copy')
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
    await expect(alertOf(page)).toContainText('The PiKVM could not be reached');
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
    await expect(alertOf(page)).toContainText('The PiKVM could not be reached');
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

/** The page's tree, with the device's section as given, each line at the region's depth. */
const tree = (device: string) => `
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
${device}${THEME}
        `;

test.describe('the tree', () => {
    test('while loading, in both themes', async ({ page }) => {
        for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme });
            const release = await holdInfo(page);
            await page.goto('./');
            await expect(page.getByText('Loading Faceplate.', { exact: true })).toBeVisible();
            await expect(page.locator('body')).toMatchAriaSnapshot(
                tree(`              - alert
              - status:
                - paragraph: Loading Faceplate.
              - status`)
            );
            expect(await axeFindings(page)).toEqual([]);
            release();
            await page.unroute('**/api/info');
        }
    });

    test('once loaded', async ({ page }) => {
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        await expect(page.locator('body')).toMatchAriaSnapshot(
            tree(`              - alert
              - term: Host name
              - definition: ${SHOWN.v4plus.host}
              - term: kvmd version
              - definition: "${SHOWN.v4plus.kvmd}"`)
        );
    });

    test('once failed', async ({ page }) => {
        await page.route('**/api/info', (route) => route.abort());
        await page.goto('./');
        await expect(alertOf(page)).toContainText('The PiKVM could not be reached');
        await expect(page.locator('body')).toMatchAriaSnapshot(
            tree(`              - alert:
                - paragraph: "Error: The PiKVM could not be reached"
                - paragraph: Check that the PiKVM is on and connected to your network.
              - button "Try again"`)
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
                    expect(await overflow(page)).toEqual([]);
                    await switchReady(page);
                    await page.getByRole('radio', { name: NOTICE.v2 }).check();
                    await expectShown(page, SHOWN.v2);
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
        await expect(page.getByRole('heading')).toHaveText(['Faceplate', NOTICE.heading, 'Device']);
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
        `);
    });
});
