import type { Page } from '@playwright/test';

import {
    alertOf,
    answerInfo,
    axeFindings,
    DEMO,
    expect,
    expectOverview,
    expectShown,
    infoBodyOf,
    infoWithHost,
    NOTICE,
    OVERVIEW,
    recordSaid,
    roomsOf,
    saidOf,
    sectionOf,
    SHOWN,
    statusLineOf,
    switchReady,
    test,
    textSize,
    valuesOf,
} from './support.ts';

/** The failure callout's title, which each section's first value below it reads after a failure. */
const UNREACHED = "Faceplate couldn't reach the PiKVM";

test.describe('the extra, served with the stand-in', () => {
    test('shows the overview from /api/info and the socket, and passes axe in both themes', async ({
        page,
    }) => {
        for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme });
            await page.goto('./');
            await expectShown(page, SHOWN.v4plus);
            await expectOverview(page, OVERVIEW.v4plus);
            expect(await axeFindings(page)).toEqual([]);
        }
    });

    test('shows the V2 profile as it answers', async ({ page }) => {
        await answerInfo(page, infoBodyOf('v2'));
        await page.goto('./');
        await expectShown(page, SHOWN.v2);
    });

    test('shows the host name as text however it is written', async ({ page }) => {
        const host = '<img src=x onerror=alert(1)>';
        await answerInfo(page, infoWithHost(host));
        await page.goto('./');
        await expectShown(page, { ...SHOWN.v4plus, host });
        await expect(page.locator('main img')).toHaveCount(0);
    });

    test('carries the policy as the first element of its head, with the theme script by its hash', async ({
        page,
    }) => {
        await page.goto('./');
        const first = page.locator('head > :first-child');
        await expect(first).toHaveAttribute('http-equiv', 'Content-Security-Policy');
        await expect(first).toHaveAttribute('content', /script-src 'self' 'sha256-[^']+'/);
        await expect(page.locator('head meta[name="referrer"]')).toHaveAttribute(
            'content',
            'no-referrer'
        );
    });
});

test.describe('when the API cannot be reached', () => {
    test('shows the failure, keeps it through a second failure, and recovers on Try again', async ({
        page,
    }) => {
        let aborted = 0;
        let held = false;
        let release = () => {};
        await page.route('**/api/info', async (route) => {
            // The first load fails at once, and the second waits until the test lets it fail.
            if (aborted > 0)
                await new Promise<void>((resolve) => {
                    release = resolve;
                    held = true;
                });
            aborted += 1;
            await route.abort();
        });
        await page.goto('./');
        const alert = alertOf(page);
        await expect(alert).toContainText("Faceplate couldn't reach the PiKVM");
        await expect(alert).toContainText(
            'Check that the PiKVM is on and connected to your network.'
        );
        const tryAgain = page.getByRole('button', { name: 'Try again' });
        // A first-load failure moves no focus, so it rests where a page's load leaves it.
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
        const heading = page.getByRole('heading', { name: 'Device' });

        await tryAgain.click();
        await expect(heading).toBeFocused();
        // The callout empties while the load runs, so the failure that comes back is a change.
        await expect(alert).toHaveText('');
        await expect.poll(() => held).toBe(true);
        expect(aborted).toBe(1);
        release();
        await expect(alert).toContainText("Faceplate couldn't reach the PiKVM");
        expect(aborted).toBe(2);
        // The failure that came back moved no focus, so the next Tab reaches Try again.
        await expect(heading).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(tryAgain).toBeFocused();

        await page.unroute('**/api/info');
        await page.keyboard.press('Enter');
        await expect(heading).toBeFocused();
        await expectShown(page, SHOWN.v4plus);
        await expect(alert).toHaveText('');
        await expect(statusLineOf(page)).toContainText('Device loaded.');
    });

    for (const [width, times] of [
        [320, 1],
        [320, 2],
        [1280, 1],
    ] as const)
        test(`says what happened in the first value of each section below the Device section, and moves nothing, at ${width} pixels and ${times}x text`, async ({
            page,
        }) => {
            await page.setViewportSize({ width, height: 800 });
            let fail = () => {};
            const failed = new Promise<void>((resolve) => {
                fail = resolve;
            });
            await page.route('**/api/info', async (route) => {
                await failed;
                await route.abort();
            });
            await page.goto('./');
            await textSize(page, times);
            const theme = page.getByRole('radio', { name: 'System' });
            await expect(theme).toBeVisible();
            await expect(page.getByText('Loading Faceplate.', { exact: true })).toBeVisible();
            // The failure callout moves what is below it, as it did before these sections, so what
            // holds still is the distance from the first term, Model, to the theme switch.
            const model = page.getByRole('term').first();
            const span = async () =>
                ((await theme.boundingBox())?.y ?? 0) - ((await model.boundingBox())?.y ?? 0);
            const before = await span();
            expect(before).toBeGreaterThan(0);
            fail();
            await expect(alertOf(page)).toContainText("Faceplate couldn't reach the PiKVM");
            const unreached = {
                Health: [UNREACHED, 'Not known', 'Not known', 'Not known', 'Not known'],
                Services: [UNREACHED, 'Not known', 'Not known', 'Not known'],
                'Computer lights': [UNREACHED, 'Not known'],
            };
            await expectOverview(page, unreached);
            // The Device section's callout says why, so its own values stay empty.
            await expect(valuesOf(sectionOf(page, 'Device'))).toHaveCount(0);
            await expect(page.locator('main [aria-busy]')).toHaveCount(0);
            expect(await span()).toBe(before);
        });

    test('shows the failure and Try again once an answer that never comes passes its deadline, before the reload line', async ({
        page,
    }) => {
        // kvmd takes the connection and never answers.
        await page.route('**/api/info', () => new Promise<void>(() => {}));
        const started = Date.now();
        await page.goto('./');
        const alert = alertOf(page);
        await expect(alert).toContainText("Faceplate couldn't reach the PiKVM", { timeout: 9500 });
        await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
        expect(Date.now() - started).toBeLessThan(10_000);
        // The Model room's copy holds the reload line's words too, hidden, so the line is found by
        // its role.
        await expect(
            page
                .getByRole('status', { includeHidden: true })
                .getByText('Slow to load.', { exact: false })
        ).toHaveCount(0);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
    });

    test('passes axe in the failure, in both themes', async ({ page }) => {
        await page.route('**/api/info', (route) => route.abort());
        for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme });
            await page.goto('./');
            await expect(alertOf(page)).toContainText("Faceplate couldn't reach the PiKVM");
            expect(await axeFindings(page)).toEqual([]);
        }
    });

    test('says it is loading on the status line once a load after Try again outlasts the wait', async ({
        page,
    }) => {
        let fail = true;
        await page.route('**/api/info', async (route) => {
            if (fail) return route.abort();
            // A load slower than design-kit's wait, so its words are said first.
            await new Promise((resolve) => setTimeout(resolve, 1500));
            return route.fallback();
        });
        await page.goto('./');
        await expect(alertOf(page)).toContainText("Faceplate couldn't reach the PiKVM");
        fail = false;
        await page.getByRole('button', { name: 'Try again' }).click();
        await expect(statusLineOf(page)).toContainText('Loading the device.');
        await expect(page.getByText('Loading the device.', { exact: true }).first()).toBeVisible();
        await expectShown(page, SHOWN.v4plus);
        await expect(statusLineOf(page)).toContainText('Device loaded.');
    });
});

test.describe('when the session has ended', () => {
    for (const status of [401, 403]) {
        test(`opens PiKVM's login at the root on a ${status}`, async ({ page }) => {
            await page.route('**/api/info', (route) =>
                route.fulfill({ status, contentType: 'application/json', body: '{"ok":false}' })
            );
            // The stand-in's login would log in again and come back, so it is answered here.
            await page.route('**/login', (route) =>
                route.fulfill({ contentType: 'text/html', body: '<title>PiKVM login</title>' })
            );
            const asked = page.waitForRequest('**/api/info');
            await page.goto('./');
            await asked;
            await expect(page).toHaveURL('http://localhost:4173/login');
        });

        test(`leaves no entry for Back that only redirects, on a ${status}`, async ({ page }) => {
            let answer = () => {};
            const answered = new Promise<void>((resolve) => {
                answer = resolve;
            });
            await page.route('**/api/info', async (route) => {
                await answered;
                await route.fulfill({
                    status,
                    contentType: 'application/json',
                    body: '{"ok":false}',
                });
            });
            await page.route('**/login', (route) =>
                route.fulfill({ contentType: 'text/html', body: '<title>PiKVM login</title>' })
            );
            await page.goto('./');
            const entries = await page.evaluate(() => history.length);
            answer();
            await expect(page).toHaveURL('http://localhost:4173/login');
            expect(await page.evaluate(() => history.length)).toBe(entries);
        });
    }
});

test.describe('the session cookie', () => {
    test('is set by a visit with no session, held from page script, and carries the API and its socket', async ({
        page,
        context,
    }) => {
        const response = await page.goto('./');
        // The visit went to the login and back to the page.
        const chain: string[] = [];
        for (let at = response?.request() ?? null; at; at = at.redirectedFrom())
            chain.unshift(new URL(at.url()).pathname);
        expect(chain).toEqual(['/extras/faceplate/', '/login', '/extras/faceplate/']);
        const [cookie] = await context.cookies();
        expect(cookie).toMatchObject({ name: 'auth_token', httpOnly: true, sameSite: 'Strict' });
        expect(await page.evaluate(() => document.cookie)).not.toContain('auth_token');
        await expectShown(page, SHOWN.v4plus);
        const frame = await page.evaluate(
            () =>
                new Promise<string>((resolve, reject) => {
                    const socket = new WebSocket(new URL('../../api/ws', document.baseURI));
                    socket.addEventListener('message', (message) => {
                        if (typeof message.data === 'string' && message.data.includes('"info"')) {
                            socket.close();
                            resolve(message.data);
                        }
                    });
                    socket.addEventListener('error', () => reject(new Error('socket refused')));
                })
        );
        expect(JSON.parse(frame)).toMatchObject({ event_type: 'info' });
    });
});

test.describe('the demo, at the path it deploys to', () => {
    test('says it shows recorded data, and shows the V4 Plus with nothing reaching the network, passing axe', async ({
        page,
    }) => {
        const sent: string[] = [];
        await page.route('**/api/**', (route) => {
            sent.push(route.request().url());
            return route.abort();
        });
        for (const colorScheme of ['light', 'dark'] as const) {
            await page.emulateMedia({ colorScheme });
            await page.goto(DEMO);
            await expectShown(page, SHOWN.v4plus);
            await expectOverview(page, OVERVIEW.v4plus);
            await expect(
                page.getByRole('heading', { level: 2, name: NOTICE.heading })
            ).toBeVisible();
            await expect(page.getByText(NOTICE.text, { exact: true })).toBeVisible();
            const choices = page.getByRole('radiogroup', { name: NOTICE.label });
            await expect(choices.getByRole('radio', { name: NOTICE.v4plus })).toBeChecked();
            await expect(choices.getByRole('radio', { name: NOTICE.v2 })).not.toBeChecked();
            expect(await axeFindings(page)).toEqual([]);
        }
        expect(sent).toEqual([]);
    });

    test('switches between the two recorded devices by keyboard, keeping focus on the choice', async ({
        page,
    }) => {
        const sent: string[] = [];
        await page.route('**/api/**', (route) => {
            sent.push(route.request().url());
            return route.abort();
        });
        await page.goto(DEMO);
        await expectShown(page, SHOWN.v4plus);
        await switchReady(page);
        const v4plus = page.getByRole('radio', { name: NOTICE.v4plus });
        const v2 = page.getByRole('radio', { name: NOTICE.v2 });
        await v4plus.focus();
        await page.keyboard.press('ArrowRight');
        await expect(v2).toBeChecked();
        await expectShown(page, SHOWN.v2);
        await expectOverview(page, OVERVIEW.v2);
        await expect(v2).toBeFocused();
        expect(await axeFindings(page)).toEqual([]);
        await page.keyboard.press('ArrowLeft');
        await expect(v4plus).toBeChecked();
        await expectShown(page, SHOWN.v4plus);
        await expect(v4plus).toBeFocused();
        expect(sent).toEqual([]);
    });
});

test.describe('the demo, once its script takes over', () => {
    test('asks for the device once, and never restarts its first load', async ({ page }) => {
        // Each request the page's client builds for /api/info, counted as the page builds it, since
        // the demo's answers come from inside the page and no route sees them.
        await page.addInitScript(() => {
            const seen = { info: 0 };
            Object.assign(window, { seen });
            const Built = window.Request;
            window.Request = class extends Built {
                constructor(input: RequestInfo | URL, init?: RequestInit) {
                    super(input, init);
                    if (!(input instanceof Built) && new URL(this.url).pathname === '/api/info')
                        seen.info += 1;
                }
            };
        });
        await page.goto(DEMO);
        await expectShown(page, SHOWN.v4plus);
        // A restart begins before the list draws, so by the time the list shows it has asked again.
        expect(await page.evaluate((): unknown => Reflect.get(window, 'seen'))).toEqual({
            info: 1,
        });
    });
});

test.describe('the demo, switching devices', () => {
    /**
     * Holds the demo's answers from when the test sends `hold-answers`, or from the start where
     * it says so, until it sends `release-answers`. The demo answers from inside the page, so the answer is held where the
     * page reads it, at its body.
     */
    const holdable = (page: Page, { fromStart = false } = {}) =>
        page.addInitScript((start) => {
            let held: Promise<void> | null = null;
            let release = () => {};
            const hold = () => {
                held = new Promise<void>((resolve) => {
                    release = resolve;
                });
            };
            if (start) hold();
            document.addEventListener('hold-answers', hold);
            document.addEventListener('release-answers', () => release());
            const read: unknown = Object.getOwnPropertyDescriptor(
                Response.prototype,
                'json'
            )?.value;
            if (typeof read !== 'function') throw new Error('A response has no json method.');
            Object.defineProperty(Response.prototype, 'json', {
                value: async function (this: Response) {
                    if (held) await held;
                    const body: unknown = await Reflect.apply(read, this, []);
                    return body;
                },
            });
        }, fromStart);
    const send = (page: Page, name: 'hold-answers' | 'release-answers') =>
        page.evaluate((event) => document.dispatchEvent(new Event(event)), name);

    test('loads the other device as Try again does, in the kept room, saying it is loading and then that it loaded', async ({
        page,
    }) => {
        await holdable(page);
        await recordSaid(page);
        await page.goto(DEMO);
        await expectShown(page, SHOWN.v4plus);
        await switchReady(page);
        await send(page, 'hold-answers');
        await page.getByRole('radio', { name: NOTICE.v2 }).check();
        const room = roomsOf(sectionOf(page, 'Device')).first();
        // The loading line shows once the wait outlasts `--dk-wait`.
        await expect(room.getByText('Loading the device.', { exact: true })).toBeVisible();
        await expect(room).toHaveAttribute('aria-busy', 'true');
        await expect(page.locator('.dk-waiting[role="status"]')).toHaveCount(0);
        await expect(page.getByText('Loading Faceplate.')).toHaveCount(0);
        // The first load said nothing, so the switch's words are the only ones.
        await expect.poll(() => saidOf(page)).toEqual(['Loading the device.']);
        await send(page, 'release-answers');
        await expectShown(page, SHOWN.v2);
        expect(await room.getAttribute('aria-busy')).toBeNull();
        await expect.poll(() => saidOf(page)).toEqual(['Loading the device.', 'Device loaded.']);
    });

    test('says only that the device loaded, once, where the load ends before the wait', async ({
        page,
    }) => {
        await recordSaid(page);
        await page.goto(DEMO);
        await expectShown(page, SHOWN.v4plus);
        await switchReady(page);
        await page.getByRole('radio', { name: NOTICE.v2 }).check();
        await expectShown(page, SHOWN.v2);
        await expect.poll(() => saidOf(page)).toEqual(['Device loaded.']);
        // Past the wait, so loading words left settling would have been said by now.
        await page.waitForTimeout(500);
        expect(await saidOf(page)).toEqual(['Device loaded.']);
    });

    test('says only the result of the last switch, once, where a switch comes while a load is under way', async ({
        page,
    }) => {
        await holdable(page);
        await recordSaid(page);
        await page.goto(DEMO);
        await expectShown(page, SHOWN.v4plus);
        await switchReady(page);
        await send(page, 'hold-answers');
        await page.getByRole('radio', { name: NOTICE.v2 }).check();
        await expect.poll(() => saidOf(page)).toEqual(['Loading the device.']);
        // The switch back aborts the load for the V2, whose answer is held with the new one's.
        await page.getByRole('radio', { name: NOTICE.v4plus }).check();
        await expect
            .poll(() => saidOf(page))
            .toEqual(['Loading the device.', 'Loading the device.']);
        await send(page, 'release-answers');
        await expectShown(page, SHOWN.v4plus);
        await expect
            .poll(() => saidOf(page))
            .toEqual(['Loading the device.', 'Loading the device.', 'Device loaded.']);
        // Past the wait, so a result the aborted load gave would have been said by now.
        await page.waitForTimeout(500);
        expect(await saidOf(page)).toEqual([
            'Loading the device.',
            'Loading the device.',
            'Device loaded.',
        ]);
    });

    test('says only the lines of the last switch, where two switches come inside the wait', async ({
        page,
    }) => {
        await holdable(page);
        await recordSaid(page);
        await page.goto(DEMO);
        await expectShown(page, SHOWN.v4plus);
        await switchReady(page);
        await send(page, 'hold-answers');
        // Both switches come well inside `--dk-wait`, so the first one's loading words are still
        // settling when the second aborts its load.
        await page.evaluate(async () => {
            const choice = (value: string) =>
                document.querySelector<HTMLInputElement>(`input[name="profile"][value="${value}"]`);
            choice('v2')?.click();
            await new Promise((resolve) => setTimeout(resolve, 100));
            choice('v4plus')?.click();
        });
        await expect.poll(() => saidOf(page)).toEqual(['Loading the device.']);
        // Past a second wait, so the first switch's words would have been said by now as well.
        await page.waitForTimeout(500);
        expect(await saidOf(page)).toEqual(['Loading the device.']);
        await send(page, 'release-answers');
        await expectShown(page, SHOWN.v4plus);
        await expect.poll(() => saidOf(page)).toEqual(['Loading the device.', 'Device loaded.']);
        await page.waitForTimeout(500);
        expect(await saidOf(page)).toEqual(['Loading the device.', 'Device loaded.']);
    });

    test('says only that the device loaded, where a switch comes before the first load ends', async ({
        page,
    }) => {
        await holdable(page, { fromStart: true });
        await recordSaid(page);
        await page.goto(DEMO);
        await switchReady(page);
        await page.getByRole('radio', { name: NOTICE.v2 }).check();
        // The first HTML's waiting line is still the one in the room, and it says the load is on
        // its way, so the status line says nothing of it.
        const waiting = page.getByRole('status').filter({ hasText: 'Loading Faceplate.' });
        await expect(waiting).toBeVisible();
        await page.waitForTimeout(600);
        await expect(waiting).toBeVisible();
        await expect(page.getByText('Loading the device.')).toHaveCount(0);
        expect(await saidOf(page)).toEqual([]);
        await send(page, 'release-answers');
        await expectShown(page, SHOWN.v2);
        await expect.poll(() => saidOf(page)).toEqual(['Device loaded.']);
        await page.waitForTimeout(500);
        expect(await saidOf(page)).toEqual(['Device loaded.']);
    });
});
