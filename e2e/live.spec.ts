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
    saidOf,
    SHOWN,
    test,
    warningOf,
} from './support.ts';

test.describe('the device kept live', () => {
    test('shows an event kvmd pushes once the page has loaded', async ({ page }) => {
        const sockets = await relaySocket(page);
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        await expect.poll(() => sockets[0]?.pongs ?? 0).toBeGreaterThanOrEqual(1);
        sockets[0]?.route.send(
            JSON.stringify({ event_type: 'info', event: { node: { host: 'renamed-pikvm' } } })
        );
        await expectShown(page, { host: 'renamed-pikvm', kvmd: SHOWN.v4plus.kvmd });
    });

    test('says each line once and in order, and shows the warning while the values may be out of date', async ({
        page,
    }) => {
        let down = false;
        await recordSaid(page);
        const sockets = await relaySocket(page, () => down);
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        await expect.poll(() => sockets[0]?.pongs ?? 0).toBeGreaterThanOrEqual(1);
        down = true;
        await sockets[0]?.route.close();
        await expect(warningOf(page)).toBeVisible();
        await expect.poll(() => saidOf(page)).toEqual([OUT_OF_DATE]);
        await expectShown(page, SHOWN.v4plus);
        // The status line speaks for the warning, so it is no alert of its own.
        await expect(alertOf(page).filter({ hasText: LOST_TITLE })).toHaveCount(0);
        expect(await axeFindings(page)).toEqual([]);
        down = false;
        await expect(warningOf(page)).toBeHidden({ timeout: 10_000 });
        await expect.poll(() => saidOf(page)).toEqual([OUT_OF_DATE, CURRENT]);
        await expectShown(page, SHOWN.v4plus);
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
