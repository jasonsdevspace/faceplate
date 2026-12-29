import { readFileSync } from 'node:fs';

import type { Page } from '@playwright/test';

import { OUT_OF_DATE } from '../src/app/live.ts';
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import {
    axeFindings,
    expect,
    expectShown,
    infoWithVersion,
    recordSaid,
    recordWrites,
    relaySocket,
    saidOf,
    SHOWN,
    SOCKET,
    test,
    warningOf,
    writesOf,
} from './support.ts';

/** The floor, read from its file as the build reads it. */
const FLOOR = readFileSync(new URL('../kvmd-floor.txt', import.meta.url), 'utf8').trim();

/** The `system` field the V4 Plus profile's socket sends. */
const SOCKET_SYSTEM = (() => {
    for (const { event_type, event } of v4plus.events)
        if (event_type === 'info' && 'system' in event) return event.system;
    throw new Error('The V4 Plus profile sends no system.');
})();

/** Below the floor part by part, though above it compared as text or as a decimal. */
const OLD = '4.99';

/** The notice's words, word for word. */
const TITLE = "This PiKVM's kvmd is older than Faceplate supports";
const textFor = (version: string) =>
    `This PiKVM runs kvmd ${version}, and Faceplate supports kvmd ${FLOOR} or newer. What this page shows might be missing or wrong. Update PiKVM OS to get a newer kvmd.`;
const LOADED_OLD = `Device loaded. Warning: ${TITLE}.`;

/** The version row's words, with the badge after the version for the one below the floor. */
const kvmdShown = (version: string) =>
    version === OLD ? `${version}, Older than supported` : version;

/**
 * Answers `/api/info` with the version given once released, and holds the socket with a pong for
 * each ping, handing back how to release the answer and the sockets the page has opened.
 */
const answerLater = async (page: Page, version: string) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    const sockets: { send: (text: string) => void }[] = [];
    await page.routeWebSocket(SOCKET, (socket) => {
        sockets.push(socket);
        socket.onMessage((message) => {
            if (typeof message === 'string' && message.includes('"ping"'))
                socket.send(JSON.stringify({ event_type: 'pong', event: {} }));
        });
    });
    await page.route('**/api/info', async (route) => {
        await held;
        await route.fulfill({ contentType: 'application/json', body: infoWithVersion(version) });
    });
    return { release: () => release(), sockets };
};

/** Loads the page on a device whose kvmd is `version`, and waits for its values. */
const loadAt = async (page: Page, version: string) => {
    const answer = await answerLater(page, version);
    await page.goto('./');
    answer.release();
    await expectShown(page, { ...SHOWN.v4plus, kvmd: kvmdShown(version) });
    return answer;
};

const noticeOf = (page: Page) => page.locator('.dk-callout', { hasText: TITLE });

const textSize = (page: Page, times: number) =>
    page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size * 100}%`;
    }, times);

test.describe('the notice for a kvmd below the floor', () => {
    for (const [version, shows] of [
        [OLD, true],
        [FLOOR, false],
        [`${FLOOR}.1`, false],
        [`${Number(FLOOR.split('.')[0]) + 1}.0`, false],
        // Below the floor if it were read as numbers, so only its letters keep it from showing.
        [`${OLD}-dev`, false],
    ] as const)
        test(`for kvmd ${version}: ${shows ? 'shown' : 'none'}`, async ({ page }) => {
            await loadAt(page, version);
            if (shows)
                await expect(noticeOf(page)).toHaveText(`Warning: ${TITLE}${textFor(version)}`);
            else await expect(noticeOf(page)).toHaveCount(0);
        });

    for (const width of [320, 1280])
        for (const times of [1, 2])
            test(`moves nothing as it draws, at ${width} pixels and ${times}x text`, async ({
                page,
            }) => {
                await page.setViewportSize({ width, height: 800 });
                const { release } = await answerLater(page, OLD);
                await page.goto('./');
                await textSize(page, times);
                const theme = page.getByRole('radio', { name: 'System' });
                const heading = page.getByRole('heading', { name: 'Device' });
                await expect(theme).toBeVisible();
                await expect(page.getByText('Loading Faceplate.', { exact: true })).toBeVisible();
                const before = {
                    theme: await theme.boundingBox(),
                    heading: await heading.boundingBox(),
                };
                release();
                await expect(noticeOf(page)).toBeVisible();
                expect(await theme.boundingBox()).toEqual(before.theme);
                expect(await heading.boundingBox()).toEqual(before.heading);
                const notice = await noticeOf(page).boundingBox();
                expect(notice?.y).toBeGreaterThan(
                    (before.theme?.y ?? 0) + (before.theme?.height ?? 0)
                );
                expect(
                    await page.evaluate(
                        () =>
                            document.documentElement.scrollWidth >
                            document.documentElement.clientWidth
                    )
                ).toBe(false);
            });

    test('follows a version the socket brings, and moves nothing as it goes', async ({ page }) => {
        const { sockets } = await loadAt(page, OLD);
        await expect(noticeOf(page)).toBeVisible();
        const theme = page.getByRole('radio', { name: 'System' });
        const before = await theme.boundingBox();
        // The socket sends `system` with its platform, as the legacy `/api/info` answer does not.
        const system = structuredClone(SOCKET_SYSTEM);
        system.kvmd.version = FLOOR;
        for (const socket of sockets)
            socket.send(JSON.stringify({ event_type: 'info', event: { system } }));
        await expect(noticeOf(page)).toHaveCount(0);
        await expectShown(page, { ...SHOWN.v4plus, kvmd: FLOOR });
        expect(await theme.boundingBox()).toEqual(before);
    });

    test('is a heading of its own after the theme switch, and says nothing on arrival', async ({
        page,
    }) => {
        await recordWrites(page);
        await loadAt(page, OLD);
        await expect(noticeOf(page)).toBeVisible();
        await expect(page.getByRole('heading')).toHaveText([
            'Faceplate',
            'Device',
            'Health',
            'Services',
            'Computer lights',
            `Warning: ${TITLE}`,
        ]);
        await expect(page.getByRole('heading', { level: 2, name: TITLE })).toBeVisible();
        // Long enough after the notice for a line about it to have been written.
        await page.waitForTimeout(500);
        expect(await writesOf(page)).toEqual([]);
        await expect(noticeOf(page).locator('[role]')).toHaveCount(0);
        expect(await noticeOf(page).getAttribute('role')).toBeNull();
    });

    for (const look of ['light', 'dark', 'forced'] as const)
        test(`has no axe findings, ${look}`, async ({ page }) => {
            await page.emulateMedia(
                look === 'forced'
                    ? { forcedColors: 'active' }
                    : { colorScheme: look, forcedColors: 'none' }
            );
            await loadAt(page, OLD);
            await expect(noticeOf(page)).toBeVisible();
            expect(await axeFindings(page)).toEqual([]);
        });

    test('says so after Try again, once, with focus kept on the Device heading', async ({
        page,
    }) => {
        await recordSaid(page);
        let fail = true;
        await page.routeWebSocket(SOCKET, (socket) => {
            socket.onMessage((message) => {
                if (typeof message === 'string' && message.includes('"ping"'))
                    socket.send(JSON.stringify({ event_type: 'pong', event: {} }));
            });
        });
        await page.route('**/api/info', (route) =>
            fail
                ? route.abort()
                : route.fulfill({ contentType: 'application/json', body: infoWithVersion(OLD) })
        );
        await page.goto('./');
        await expect(page.getByRole('alert')).toContainText('The PiKVM could not be reached');
        fail = false;
        await page.getByRole('button', { name: 'Try again' }).click();
        await expectShown(page, { ...SHOWN.v4plus, kvmd: kvmdShown(OLD) });
        await expect(noticeOf(page)).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Device' })).toBeFocused();
        await expect.poll(() => saidOf(page)).toEqual([LOADED_OLD]);
        // Past the wait, so a second line would have been said by now.
        await page.waitForTimeout(500);
        expect(await saidOf(page)).toEqual([LOADED_OLD]);
    });

    test('keeps its place and words beside the lost-connection warning, and the status line says only that', async ({
        page,
    }) => {
        let down = false;
        await recordSaid(page);
        const sockets = await relaySocket(page, () => down, OLD);
        await page.route('**/api/info', (route) =>
            route.fulfill({ contentType: 'application/json', body: infoWithVersion(OLD) })
        );
        await page.goto('./');
        await expectShown(page, { ...SHOWN.v4plus, kvmd: kvmdShown(OLD) });
        await expect.poll(() => sockets[0]?.pongs ?? 0).toBeGreaterThanOrEqual(1);
        await expect(noticeOf(page)).toHaveText(`Warning: ${TITLE}${textFor(OLD)}`);
        down = true;
        await sockets[0]?.route.close();
        await expect(warningOf(page)).toBeVisible();
        await expect.poll(() => saidOf(page)).toEqual([OUT_OF_DATE]);
        await expect(page.getByRole('heading')).toHaveText([
            'Faceplate',
            'Device',
            'Health',
            'Services',
            'Computer lights',
            `Warning: ${TITLE}`,
        ]);
        await expect(noticeOf(page)).toHaveText(`Warning: ${TITLE}${textFor(OLD)}`);
        await page.waitForTimeout(500);
        expect(await saidOf(page)).toEqual([OUT_OF_DATE]);
    });
});
