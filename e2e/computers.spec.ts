import type { Page } from '@playwright/test';

import { titleOf } from '../src/app/ports.ts';
import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import {
    alertOf,
    answerSocket,
    axeFindings,
    DEMO,
    expect,
    expectOverview,
    expectShown,
    infoBodyOf,
    isObject,
    NOTICE,
    OVERVIEW,
    recordSaid,
    relaySocket,
    saidOf,
    SHOWN,
    switchReady,
    test,
} from './support.ts';

/*
 * The Computers screen: its buttons' names as the accessibility tree gives them, a switch and the
 * recorded walk played through the demo's own stand-in, a switch refused, unreported or made
 * elsewhere on the preview, the chunk failing to load, the buttons while the socket is not
 * holding, the keyboard path, a device with no Switch, and axe in each state.
 */

const SWITCH = v4plus.http['/api/switch'].body.result;
const TITLES = [0, 1, 2, 3].map((port) => titleOf(SWITCH, port).text);
/** The Computers screen on the preview, after its login, which returns only to the overview. */
const openComputers = async (page: Page) => {
    await page.goto('./');
    await page.goto('computers.html');
};

const listOf = (page: Page) => page.getByRole('list', { name: 'Computers' });

/** A port's button, by the words it reads and the port's number from 1. */
const buttonOf = (page: Page, words: 'Use' | 'In use', port: number) =>
    listOf(page).getByRole('button', { name: `${words} ${TITLES[port - 1] ?? ''}`, exact: true });

/** The demo's scenes file, which it loads on its first switch. */
const SCENES = /\/assets\/v4plus-scenes-[\w-]+\.js$/;

/** Counts each request for the demo's scenes file. */
const countScenes = (page: Page) => {
    const asked: string[] = [];
    page.on('request', (request) => {
        if (SCENES.test(request.url())) asked.push(request.url());
    });
    return asked;
};

/** Counts each request for the Computers chunk. */
const countChunk = (page: Page) => {
    const asked: string[] = [];
    page.on('request', (request) => {
        if (/\/assets\/computers-[\w-]+\.js$/.test(request.url())) asked.push(request.url());
    });
    return asked;
};

/** kvmd's answer to a request it takes, and to one it refuses. */
const TAKEN = { contentType: 'application/json', body: JSON.stringify({ ok: true, result: {} }) };
const REFUSAL = {
    status: 400,
    contentType: 'application/json',
    body: JSON.stringify({
        ok: false,
        result: { error: 'ValidatorError', error_msg: 'The port is not valid' },
    }),
};

const SET_ACTIVE = '**/api/switch/set_active*';

/** A `switch` event as kvmd sends a change, with the summary given. */
const summary = (port: number, synced: boolean) =>
    JSON.stringify({
        event_type: 'switch',
        event: { summary: { active_port: port - 1, active_id: String(port), synced } },
    });

/** The callout a switch that failed shows, by its title. */
const failedOf = (page: Page, port: number) =>
    page
        .getByRole('alert')
        .filter({ hasText: `Faceplate couldn't switch to ${TITLES[port - 1] ?? ''}` });

const UNREACHED_WORDS =
    "Faceplate couldn't reach the PiKVM. Check that it's on and connected to your network.";
const REFUSED_WORDS = 'The PiKVM turned the request down. Press "Use" to try again.';
const UNSYNCED_WORDS =
    "The Switch didn't report the change. Check that it's connected to the PiKVM. If it switches later, this page updates.";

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

test('says each port in use once as the recorded walk plays, focus kept on the button pressed, every switch answered from the scenes loaded at the first', async ({
    page,
}) => {
    const scenes = countScenes(page);
    await recordSaid(page);
    await page.goto(`${DEMO}computers.html`);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    expect(scenes).toEqual([]);
    const said: string[] = [];
    for (const to of [3, 2, 3, 4, 2, 4, 1, 4, 3, 1]) {
        const title = TITLES[to - 1] ?? '';
        const button = listOf(page).getByRole('button', { name: `Use ${title}`, exact: true });
        const pressed = await button.elementHandle();
        await button.click();
        await expect(
            listOf(page).getByRole('button', { name: `In use ${title}`, exact: true })
        ).toHaveAttribute('aria-current', 'true');
        said.push(`${title} is in use now.`);
        await expect.poll(() => saidOf(page)).toEqual(said);
        // The same element from rest to in use, so focus never moved.
        expect(await pressed.evaluate((element) => element === document.activeElement)).toBe(true);
        // A switch the stand-in held no scene for would show the danger callout.
        await expect(alertOf(page).filter({ hasText: /\S/ })).toHaveCount(0);
        expect(scenes).toHaveLength(1);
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
    await expect(page.getByRole('heading', { name: 'Computers' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
    const reloaded = page.waitForRequest((request) =>
        new URL(request.url()).pathname.endsWith('/computers.html')
    );
    await callout.getByRole('button', { name: 'Reload the page' }).click();
    await reloaded;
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

/**
 * Waits for the scenes file the demo loaded on a press to be taken in, so a test on Playwright's
 * clock runs it on only once the scene's events are timed.
 */
const scenesTaken = async (page: Page, url: string) =>
    page.evaluate(async (address) => {
        await import(address);
        for (let hop = 0; hop < 20; hop += 1) await Promise.resolve();
    }, url);

for (const how of ['Enter', 'Space', 'pointer'] as const)
    test(`shows the port busy from a press by ${how} until the Switch reports it, then in use, said once`, async ({
        page,
    }) => {
        await recordSaid(page);
        await page.clock.install();
        await page.goto(`${DEMO}computers.html`);
        await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
        await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
        const target = buttonOf(page, 'Use', 2);
        const pressed = await target.elementHandle();
        const loaded = page.waitForResponse(SCENES);
        if (how === 'pointer') await target.click();
        else {
            await target.focus();
            await page.keyboard.press(how);
        }
        await scenesTaken(page, (await loaded).url());
        const busy = listOf(page).locator('[data-busy]');
        await expect(busy).toHaveCount(1);
        await expect(busy).toHaveAttribute('data-busy', `Switching to ${TITLES[1] ?? ''}.`);
        // kvmd reports the move 17 milliseconds in and its end at 197, as the scene recorded.
        await page.clock.runFor(17);
        await expect(busy).toHaveCount(1);
        await expect(listOf(page).locator('[aria-current]')).toHaveCount(0);
        // A press on another port while the Switch moves sends nothing. It is dispatched, so focus
        // stays where the press that started the switch left it.
        await buttonOf(page, 'Use', 3).dispatchEvent('click');
        await expect(busy).toHaveCount(1);
        await page.clock.runFor(180);
        await expect(buttonOf(page, 'In use', 2)).toHaveAttribute('aria-current', 'true');
        await expect(busy).toHaveCount(0);
        await page.clock.runFor(2000);
        await expect(buttonOf(page, 'In use', 2)).toHaveAttribute('aria-current', 'true');
        await expect.poll(() => saidOf(page)).toEqual([`${TITLES[1] ?? ''} is in use now.`]);
        expect(await pressed.evaluate((element) => element === document.activeElement)).toBe(true);
    });

test('sends nothing and says nothing for a press of the port in use', async ({ page }) => {
    const asked: string[] = [];
    await page.route(SET_ACTIVE, (route) => {
        asked.push(new URL(route.request().url()).search);
        return route.fulfill(TAKEN);
    });
    await recordSaid(page);
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    await buttonOf(page, 'In use', 1).click();
    await buttonOf(page, 'In use', 1).press('Enter');
    // The next press is sent, so a press of the port in use that had been sent would come first.
    await buttonOf(page, 'Use', 2).click();
    await expect.poll(() => asked).toEqual(['?port=1']);
    expect(await saidOf(page)).toEqual([]);
});

for (const [kind, refuse, words] of [
    ['never reaches kvmd', 'abort', UNREACHED_WORDS],
    ['is refused by kvmd', 'refuse', REFUSED_WORDS],
] as const)
    test(`shows the danger callout when a switch ${kind}, keeps the port the Switch reports, and empties it on the next press`, async ({
        page,
    }) => {
        let answer: 'abort' | 'refuse' | 'take' = refuse;
        await page.route(SET_ACTIVE, (route) =>
            answer === 'abort'
                ? route.abort()
                : route.fulfill(answer === 'refuse' ? REFUSAL : TAKEN)
        );
        await openComputers(page);
        await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
        const target = buttonOf(page, 'Use', 3);
        await target.focus();
        await page.keyboard.press('Enter');
        const failed = failedOf(page, 3);
        await expect(failed).toContainText(words);
        await expect(failed).toHaveCount(1);
        await expect(target).toBeFocused();
        await expect(target).not.toHaveAttribute('data-busy');
        await expect(target).not.toHaveAttribute('aria-disabled');
        await expect(buttonOf(page, 'In use', 1)).toHaveAttribute('aria-current', 'true');
        answer = 'take';
        await page.keyboard.press('Enter');
        await expect(failed).toHaveCount(0);
        await expect(target).toHaveAttribute('data-busy');
    });

test('ends the wait 8 seconds after the press when the Switch reports nothing, and a late report empties the callout', async ({
    page,
}) => {
    await page.route(SET_ACTIVE, (route) => route.fulfill(TAKEN));
    const sockets = await relaySocket(page);
    await recordSaid(page);
    await page.clock.install();
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    const target = buttonOf(page, 'Use', 3);
    await target.click();
    await expect(target).toHaveAttribute('data-busy');
    await page.clock.runFor(7999);
    await expect(target).toHaveAttribute('data-busy');
    await expect(failedOf(page, 3)).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(failedOf(page, 3)).toContainText(UNSYNCED_WORDS);
    await expect(target).not.toHaveAttribute('data-busy');
    await expect(buttonOf(page, 'In use', 1)).toHaveAttribute('aria-current', 'true');
    // The Switch moves after all, as the callout's words promise the page follows.
    sockets.at(-1)?.route.send(summary(3, true));
    await expect(buttonOf(page, 'In use', 3)).toHaveAttribute('aria-current', 'true');
    await expect(failedOf(page, 3)).toHaveCount(0);
    // The status line speaks on a timer of its own, which the paused clock holds.
    await page.clock.runFor(1000);
    // The wait outlasted --dk-wait, so the busy button's words were said too.
    await expect
        .poll(() => saidOf(page))
        .toEqual([`Switching to ${TITLES[2] ?? ''}.`, `${TITLES[2] ?? ''} is in use now.`]);
});

test("opens PiKVM's login when a switch finds the session ended", async ({ page }) => {
    await page.route(SET_ACTIVE, (route) => route.fulfill({ status: 401, body: '' }));
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    const login = page.waitForRequest((request) => new URL(request.url()).pathname === '/login');
    await buttonOf(page, 'Use', 2).click();
    await login;
});

test('follows a switch made elsewhere in place, says it once and moves no focus', async ({
    page,
}) => {
    const sockets = await relaySocket(page);
    await recordSaid(page);
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    const kept = buttonOf(page, 'Use', 3);
    await kept.focus();
    sockets.at(-1)?.route.send(summary(2, false));
    await expect(buttonOf(page, 'Use', 2)).toHaveAttribute('data-busy');
    await expect(listOf(page).locator('[aria-current]')).toHaveCount(0);
    sockets.at(-1)?.route.send(summary(2, true));
    await expect(buttonOf(page, 'In use', 2)).toHaveAttribute('aria-current', 'true');
    await expect(buttonOf(page, 'Use', 2)).toHaveCount(0);
    await expect.poll(() => saidOf(page)).toEqual([`${TITLES[1] ?? ''} is in use now.`]);
    await expect(kept).toBeFocused();
});

test('says nothing for a whole state of the Switch that brings the same port again', async ({
    page,
}) => {
    const sockets = await relaySocket(page);
    await recordSaid(page);
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    const whole = v4plus.events.find(({ event_type }) => event_type === 'switch');
    if (!whole) throw new Error('no switch event');
    // Port 2's video link changes, so the test sees the state come, while its port stays the same.
    const event = {
        ...(isObject(whole.event) ? whole.event : {}),
        video: { links: [true, true, false, false] },
    };
    sockets.at(-1)?.route.send(JSON.stringify({ event_type: 'switch', event }));
    await expect(listOf(page).getByRole('listitem').nth(1)).toContainText('Video connected');
    await expect(buttonOf(page, 'In use', 1)).toHaveAttribute('aria-current', 'true');
    expect(await saidOf(page)).toEqual([]);
});

test('takes the keyboard from the skip link to main, each port, the theme group and each tab', async ({
    page,
}) => {
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    // The switch's choices show a frame or two after it is attached.
    await expect(page.getByRole('radio', { name: 'System' })).toBeVisible();
    const reached: string[] = [];
    for (let at = 0; at < 9; at += 1) {
        await page.keyboard.press('Tab');
        reached.push(
            await page.evaluate(() => {
                const focused = document.activeElement;
                if (!focused) return '';
                if (focused.matches('input[type=radio]')) return 'the theme group';
                if (focused.matches('main')) return 'main';
                const named = focused.getAttribute('aria-labelledby');
                const name = named
                    ? named
                          .split(' ')
                          .map((id) => document.getElementById(id)?.textContent.trim())
                          .join(' ')
                    : focused.textContent.trim();
                return `${focused.tagName.toLowerCase()} ${name}`;
            })
        );
    }
    expect(reached).toEqual([
        'a Skip to content',
        'main',
        ...TITLES.map((title, port) => `button ${port === 0 ? 'In use' : 'Use'} ${title}`),
        'the theme group',
        'a Overview',
        'a Computers',
    ]);
});

test('shows the failed load with Try again on the Computers screen, and no copy of the ports', async ({
    page,
}) => {
    await page.goto('./');
    await page.route('**/api/info', (route) => route.abort());
    await page.goto('computers.html');
    const section = page.getByRole('region', { name: 'Computers' });
    await expect(section.getByRole('alert')).toContainText("Faceplate couldn't reach the PiKVM");
    await expect(section.getByRole('alert')).toContainText(
        'Check that the PiKVM is on and connected to your network.'
    );
    await expect(section.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(section.locator('.dk-room-copy')).toHaveCount(0);
    await expect(section.getByRole('list')).toHaveCount(0);
});

// design-kit's own wait, and a page's own `--dk-wait`, which the wait follows.
for (const [name, own, wait] of [
    ["design-kit's wait", undefined, 400],
    ["a page's own wait", '1.5s', 1500],
] as const) {
    test(`draws one button off at the press and the rest off only after ${name}`, async ({
        page,
    }) => {
        await page.route(SET_ACTIVE, (route) => route.fulfill(TAKEN));
        await page.clock.install();
        await openComputers(page);
        // Set through the CSSOM, since the page's policy refuses an inline style sheet.
        if (own !== undefined)
            await page.evaluate((value) => {
                document.documentElement.style.setProperty('--dk-wait', value);
            }, own);
        await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
        await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
        await buttonOf(page, 'Use', 2).click();
        const off = listOf(page).locator('button[aria-disabled="true"]');
        await expect(off).toHaveCount(1);
        await page.clock.runFor(wait - 1);
        await expect(off).toHaveCount(1);
        await page.clock.runFor(1);
        await expect(off).toHaveCount(4);
    });
}

test('holds a drive light on for a second after it goes out', async ({ page }) => {
    const sockets = await relaySocket(page);
    await page.clock.install();
    await openComputers(page);
    await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    const detail = listOf(page).getByRole('listitem').first().locator('.dk-row-detail');
    await expect(detail).toContainText('drive light off');
    const lights = (hdd: boolean) =>
        JSON.stringify({
            event_type: 'switch',
            event: {
                atx: {
                    busy: [false, false, false, false],
                    leds: { power: [false, false, false, false], hdd: [hdd, false, false, false] },
                },
            },
        });
    sockets.at(-1)?.route.send(lights(true));
    await expect(detail).toContainText('drive light on');
    sockets.at(-1)?.route.send(lights(false));
    await page.clock.runFor(990);
    await expect(detail).toContainText('drive light on');
    await page.clock.runFor(10);
    await expect(detail).toContainText('drive light off');
});

test('shows no Computers tab and loads no chunk on a device with no Switch', async ({ page }) => {
    const chunk = countChunk(page);
    await page.route('**/api/info', (route) =>
        route.fulfill({ contentType: 'application/json', body: infoBodyOf('v2') })
    );
    await answerSocket(page, v2.events);
    await page.goto('./');
    await expectShown(page, SHOWN.v2);
    await expectOverview(page, OVERVIEW.v2);
    await expect(page.getByRole('navigation', { name: 'Screens' })).toHaveCount(0);
    expect(chunk).toEqual([]);
});

test('shows no Computers tab on the demo’s V2, and the overview never loads the scenes', async ({
    page,
}) => {
    const chunk = countChunk(page);
    const scenes = countScenes(page);
    await page.goto(DEMO);
    await expectShown(page, SHOWN.v4plus);
    await expectOverview(page, OVERVIEW.v4plus);
    await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
    await switchReady(page);
    await page.getByRole('radio', { name: NOTICE.v2 }).check();
    await expectShown(page, SHOWN.v2);
    await expectOverview(page, OVERVIEW.v2);
    await expect(page.getByRole('navigation', { name: 'Screens' })).toHaveCount(0);
    await page.getByRole('radio', { name: NOTICE.v4plus }).check();
    await expectShown(page, SHOWN.v4plus);
    await expectOverview(page, OVERVIEW.v4plus);
    expect(chunk).toEqual([]);
    expect(scenes).toEqual([]);
});

/** Each state of the Computers screen axe reads, set up on the preview. */
const STATES: [string, (page: Page) => Promise<void>][] = [
    [
        'at rest',
        async (page) => {
            await openComputers(page);
            await expect(listOf(page).getByRole('listitem')).toHaveCount(4);
        },
    ],
    [
        'busy',
        async (page) => {
            await page.route(SET_ACTIVE, () => new Promise(() => undefined));
            await openComputers(page);
            await buttonOf(page, 'Use', 2).click();
            await expect(buttonOf(page, 'Use', 2)).toHaveAttribute('data-busy');
        },
    ],
    [
        'refused',
        async (page) => {
            await page.route(SET_ACTIVE, (route) => route.fulfill(REFUSAL));
            await openComputers(page);
            await buttonOf(page, 'Use', 2).click();
            await expect(failedOf(page, 2)).toContainText(REFUSED_WORDS);
        },
    ],
    [
        'with the chunk failed',
        async (page) => {
            await page.route('**/assets/computers-*.js', (route) => route.abort());
            await openComputers(page);
            await expect(
                page.getByRole('alert').filter({ hasText: "Faceplate couldn't open Computers" })
            ).toBeVisible();
        },
    ],
    [
        'loading',
        async (page) => {
            await page.goto('./');
            await page.routeWebSocket(/\/api\/ws(\?|$)/, () => undefined);
            await page.goto('computers.html');
            await expect(page.getByText('Loading the computers.', { exact: true })).toBeVisible();
        },
    ],
];

for (const [state, reach] of STATES)
    for (const width of [320, 1280])
        for (const look of ['light', 'dark', 'forced'] as const)
            test(`passes axe ${state}, ${look}, at ${width} pixels`, async ({ page }) => {
                // The look is set before the page draws, so no transition runs while axe reads.
                await page.setViewportSize({ width, height: 800 });
                await page.emulateMedia(
                    look === 'forced'
                        ? { forcedColors: 'active' }
                        : { colorScheme: look, forcedColors: 'none' }
                );
                await reach(page);
                expect(await axeFindings(page)).toEqual([]);
            });
