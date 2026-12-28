import { expect, expectShown, SHOWN, test } from './support.ts';

/*
 * What the first HTML says before the script draws the page, word for word: the waiting line, the
 * reload line once the script is plainly slow or blocked, and the line for a browser with scripts
 * off.
 */

const WAITING = 'Loading Faceplate.';
const RELOAD = 'Faceplate is taking longer than it should to load. Reload the page to try again.';
const NOSCRIPT = 'Faceplate needs JavaScript. Turn it on in this browser and reload the page.';

/** The page's script, which a test holds back or blocks. */
const SCRIPT = '**/extras/faceplate/assets/*.js';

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

test('says to reload, after the waiting line and never with it, when the script is blocked', async ({
    page,
}) => {
    await page.route(SCRIPT, (route) => route.abort());
    await page.goto('./');
    await expect(page.getByText(WAITING)).toBeVisible();
    await expect(page.getByText(RELOAD)).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: RELOAD })).toHaveText(RELOAD);
    await expect(page.getByText(RELOAD)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(WAITING)).toBeVisible();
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
    });
});
