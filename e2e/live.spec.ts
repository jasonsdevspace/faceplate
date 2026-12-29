import type { WebSocketRoute } from '@playwright/test';

import {
    CURRENT,
    FIRST_WAIT,
    LOST_TITLE,
    OUT_OF_DATE,
    PING_EVERY,
    PONG_DEADLINE,
    QUIET,
} from '../src/app/live.ts';
import {
    alertOf,
    answerInfo,
    axeFindings,
    expect,
    expectShown,
    infoBodyOf,
    recordSaid,
    relaySocket,
    roomsOf,
    saidOf,
    sectionOf,
    SHOWN,
    SOCKET,
    test,
    valuesOf,
    warningOf,
} from './support.ts';

/** The first value of a part that never came while the link is lost. */
const RECONNECTING = 'Faceplate is reconnecting';

test.describe('the device kept live', () => {
    test('shows an event kvmd pushes once the page has loaded', async ({ page }) => {
        const sockets = await relaySocket(page);
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        await expect.poll(() => sockets[0]?.pongs ?? 0).toBeGreaterThanOrEqual(1);
        sockets[0]?.route.send(
            JSON.stringify({ event_type: 'info', event: { node: { host: 'renamed-pikvm' } } })
        );
        await expectShown(page, { ...SHOWN.v4plus, host: 'renamed-pikvm' });
    });

    for (const [screen, address] of [
        ['the overview', './'],
        ['the Computers screen', 'computers.html'],
    ] as const)
        test(`says each line once and in order on ${screen}, and shows the warning while the values may be out of date`, async ({
            page,
        }) => {
            // What the screen shows once the device has answered, and shows still while the warning is up.
            const shown = () =>
                address === './'
                    ? expectShown(page, SHOWN.v4plus)
                    : expect(
                          page.getByRole('list', { name: 'Computers' }).getByRole('listitem')
                      ).toHaveCount(4);
            let down = false;
            await recordSaid(page);
            const sockets = await relaySocket(page, () => down);
            // The login returns only to the overview, so the Computers screen is opened after it,
            // and its socket is the last one opened.
            await page.goto('./');
            if (address !== './') await page.goto(address);
            await shown();
            await expect.poll(() => sockets.at(-1)?.pongs ?? 0).toBeGreaterThanOrEqual(1);
            down = true;
            await sockets.at(-1)?.route.close();
            await expect(warningOf(page)).toBeVisible();
            await expect.poll(() => saidOf(page)).toEqual([OUT_OF_DATE]);
            await shown();
            // The status line speaks for the warning, so it is no alert of its own.
            await expect(alertOf(page).filter({ hasText: LOST_TITLE })).toHaveCount(0);
            expect(await axeFindings(page)).toEqual([]);
            down = false;
            await expect(warningOf(page)).toBeHidden({ timeout: 10_000 });
            await expect.poll(() => saidOf(page)).toEqual([OUT_OF_DATE, CURRENT]);
            await shown();
        });

    test('says nothing and shows no warning when the socket holds again at its first try', async ({
        page,
    }) => {
        await page.clock.install();
        await recordSaid(page);
        const sockets = await relaySocket(page);
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        await expect.poll(() => sockets[0]?.pongs ?? 0).toBeGreaterThanOrEqual(1);
        await sockets[0]?.route.close();
        await page.clock.runFor(FIRST_WAIT);
        // The pong to the ping sent as it opened, then the one sent after its fields.
        await expect.poll(() => sockets[1]?.pongs ?? 0).toBeGreaterThanOrEqual(2);
        await page.clock.runFor(QUIET + 1000);
        expect(await saidOf(page)).toEqual([]);
        await expect(warningOf(page)).toBeHidden();
    });

    test('stays live past the pong deadline through the stand-in', async ({ page }) => {
        await page.clock.install();
        await recordSaid(page);
        const sockets = await relaySocket(page);
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        // The first socket has no fields to wait for, so the pong to its opening ping holds it.
        await expect.poll(() => sockets[0]?.pongs ?? 0).toBe(1);
        // Rounds until the clock is past PONG_DEADLINE + QUIET, so a deadline an earlier ping left
        // behind would have ended the socket and said so.
        for (let round = 1; (round - 1) * PING_EVERY <= PONG_DEADLINE + QUIET; round++) {
            await page.clock.runFor(PING_EVERY);
            await expect.poll(() => sockets[0]?.pongs ?? 0).toBe(1 + round);
        }
        expect(sockets).toHaveLength(1);
        expect(await saidOf(page)).toEqual([]);
        await expect(warningOf(page)).toBeHidden();
    });

    test('stays live past the pong deadline on a socket answerInfo holds', async ({ page }) => {
        await page.clock.install();
        await recordSaid(page);
        const answered = await answerInfo(page, infoBodyOf('v2'));
        await page.goto('./');
        await expectShown(page, SHOWN.v2);
        await expect.poll(() => answered.pongs).toBe(1);
        // Rounds until the clock is past PONG_DEADLINE + QUIET, so a deadline an earlier ping left
        // behind would have ended the socket and said so.
        for (let round = 1; (round - 1) * PING_EVERY <= PONG_DEADLINE + QUIET; round++) {
            await page.clock.runFor(PING_EVERY);
            await expect.poll(() => answered.pongs).toBe(1 + round);
        }
        expect(await saidOf(page)).toEqual([]);
        await expect(warningOf(page)).toBeHidden();
    });

    test('says each part is loading while its whole state is on its way, and why it is not known once the link is lost', async ({
        page,
    }) => {
        const sockets: WebSocketRoute[] = [];
        // The first socket answers only its pings, so the page holds it with no whole state, and
        // every later one is refused.
        await page.routeWebSocket(SOCKET, (socket) => {
            sockets.push(socket);
            if (sockets.length > 1) {
                void socket.close();
                return;
            }
            socket.onMessage((message) => {
                if (typeof message === 'string' && message.includes('"ping"'))
                    socket.send(JSON.stringify({ event_type: 'pong', event: {} }));
            });
        });
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        const theme = page.getByRole('radio', { name: 'System' });
        await expect(theme).toBeVisible();
        for (const name of ['Services', 'Computer lights'] as const) {
            await expect(valuesOf(sectionOf(page, name)), name).toHaveText(['Loading.']);
            for (const room of await roomsOf(sectionOf(page, name)).all())
                await expect(room, name).toHaveAttribute('aria-busy', 'true');
        }
        // The warning that comes with the lost link moves what is below it, as record 10 says, so
        // what holds still is the distance from the first term, Model, to the theme switch.
        const model = page.getByRole('term').first();
        const span = async () =>
            ((await theme.boundingBox())?.y ?? 0) - ((await model.boundingBox())?.y ?? 0);
        const before = await span();
        expect(before).toBeGreaterThan(0);

        await sockets[0]?.close();
        await expect(warningOf(page)).toBeVisible();
        await expect(valuesOf(sectionOf(page, 'Services'))).toHaveText([
            RECONNECTING,
            'Not known',
            'Not known',
            'Not known',
        ]);
        await expect(valuesOf(sectionOf(page, 'Computer lights'))).toHaveText([
            RECONNECTING,
            'Not known',
        ]);
        await expect(page.locator('main [aria-busy]')).toHaveCount(0);
        // The Health section came with `/api/info`, so it keeps its values.
        await expect(valuesOf(sectionOf(page, 'Health'))).toHaveText([
            '38 °C',
            '20% of 1.8 GB',
            'None now',
            'None now',
            'Working at 1,950 RPM',
        ]);
        expect(sockets.length).toBeGreaterThan(1);
        expect(await span()).toBe(before);
    });

    for (const status of [401, 403]) {
        test(`opens PiKVM's login once, after a kvmd restart has ended the session, on a ${status}`, async ({
            page,
        }) => {
            const sockets = await relaySocket(page);
            await page.goto('./');
            await expectShown(page, SHOWN.v4plus);
            let checks = 0;
            await page.route('**/api/auth/check', (route) => {
                checks += 1;
                return route.fulfill({
                    status,
                    contentType: 'application/json',
                    body: '{"ok":false}',
                });
            });
            // The stand-in's login would log in again and come back, so it is answered here.
            await page.route('**/login', (route) =>
                route.fulfill({ contentType: 'text/html', body: '<title>PiKVM login</title>' })
            );
            await sockets[0]?.route.close();
            await expect(page).toHaveURL('http://localhost:4173/login');
            expect(checks).toBe(1);
        });
    }
});
