import type { Page } from '@playwright/test';

import { titleOf } from '../src/app/ports.ts';
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import { DEMO, expect, recordSaid, relaySocket, saidOf, test } from './support.ts';

/*
 * The Computers screen: its buttons' names as the accessibility tree gives them, the walk the
 * recordings hold played through the demo's own stand-in, the chunk failing to load, and the
 * buttons while the socket is not holding.
 */

const SWITCH = v4plus.http['/api/switch'].body.result;
const TITLES = [0, 1, 2, 3].map((port) => titleOf(SWITCH, port).text);
/** The Computers screen on the preview, after its login, which returns only to the overview. */
const openComputers = async (page: Page) => {
    await page.goto('./');
    await page.goto('computers.html');
};

const listOf = (page: Page) => page.getByRole('list', { name: 'Computers' });

test('names each port’s button by its words and the port’s title, with no stray space', async ({
    page,
}) => {
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    const session = await page.context().newCDPSession(page);
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    const names = nodes
        .filter(({ role }) => role?.value === 'button')
        .map(({ name }) => String(name?.value ?? ''))
        .filter((name) => TITLES.some((title) => name.endsWith(title)));
    expect(names).toEqual(TITLES.map((title, port) => `${port === 0 ? 'In use' : 'Use'} ${title}`));
});

test('says each port in use once as the recorded walk plays, focus kept on the button pressed', async ({
    page,
}) => {
    await recordSaid(page);
    await page.goto(`${DEMO}computers.html`);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    const said: string[] = [];
    for (const to of [3, 2, 3, 4, 2, 4, 1, 4, 3, 1]) {
        const title = TITLES[to - 1] ?? '';
        const button = listOf(page).getByRole('button', { name: `Use ${title}`, exact: true });
        await button.click();
        await expect(
            listOf(page).getByRole('button', { name: `In use ${title}`, exact: true })
        ).toHaveAttribute('aria-current', 'true');
        said.push(`${title} is in use now.`);
        await expect.poll(() => saidOf(page)).toEqual(said);
        await expect(
            button.or(page.getByRole('button', { name: `In use ${title}` }))
        ).toBeFocused();
    }
});

test('shows the danger callout with a reload when the chunk fails, and the page stays', async ({
    page,
}) => {
    await page.route('**/assets/computers-*.js', (route) => route.abort());
    await openComputers(page);
    // The alert reads the title and the line, and the reload sits beside it in the callout.
    const alert = page.getByRole('alert').filter({ hasText: "Faceplate couldn't open Computers" });
    const callout = page.locator('.dk-callout', { has: alert });
    await expect(alert).toContainText(
        'Faceplate might have been updated since this tab opened, or you were signed out.'
    );
    await expect(alert).toHaveCount(1);
    await expect(callout.getByRole('button', { name: 'Reload the page' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Computers' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
});

test('turns every button off while the socket is not holding, and sends nothing', async ({
    page,
}) => {
    let down = false;
    const asked: string[] = [];
    await page.route('**/api/switch/set_active*', (route) => {
        asked.push(route.request().url());
        return route.abort();
    });
    const sockets = await relaySocket(page, () => down);
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    down = true;
    // The login's visit to the overview opened a socket of its own, so the screen's is the last.
    await sockets.at(-1)?.route.close();
    const buttons = listOf(page).getByRole('button');
    for (const button of await buttons.all())
        await expect(button).toHaveAttribute('aria-disabled', 'true');
    await buttons.nth(2).click({ force: true });
    await page.keyboard.press('Enter');
    expect(asked).toEqual([]);
});

test('moves focus to the heading of the screen Back and Forward open', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('link', { name: 'Computers' }).click();
    await expect(page.getByRole('heading', { name: 'Computers' })).toBeFocused();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeFocused();
    await page.goForward();
    await expect(page.getByRole('heading', { name: 'Computers' })).toBeFocused();
});
