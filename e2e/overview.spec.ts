import type { Page, WebSocketRoute } from '@playwright/test';

import { CURRENT, OUT_OF_DATE } from '../src/app/live.ts';
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };
import {
    axeFindings,
    expect,
    expectShown,
    recordSaid,
    relaySocket,
    saidOf,
    sectionOf,
    SHOWN,
    SOCKET,
    test,
    textSize,
    valuesOf,
} from './support.ts';

/*
 * The states that need care, as the overview draws and says them: each badge with its words, the
 * version's badge, the alerts on the status line, and the drive light's word.
 */

/** The `info` fields the V4 Plus profile's socket sends, by name. */
const SENT = new Map(
    v4plus.events.flatMap(({ event_type, event }) =>
        event_type === 'info' ? Object.entries(event) : []
    )
);

/** A field of the socket's `info`, as JSON it can be changed in. */
const sentField = (name: string): Record<string, unknown> => {
    const value: unknown = structuredClone(SENT.get(name));
    if (typeof value !== 'object' || value === null) throw new Error(`No ${name} is sent.`);
    return Object.fromEntries(Object.entries(value));
};

/** kvmd-fan's states this file draws, each as kvmd sends `fan`, with the words its row reads. */
const FANS = {
    'failed earlier': {
        fan: {
            monitored: true,
            state: {
                fan: { ok: true, speed: 27, last_fail_ts: 120 },
                hall: { available: true, rpm: 1950 },
            },
        },
        words: 'Failed earlier, now 1,950 RPM',
    },
    failed: {
        fan: {
            monitored: true,
            state: {
                fan: { ok: false, speed: 100, last_fail_ts: 120 },
                hall: { available: true, rpm: 0 },
            },
        },
        words: 'Failed, 0 RPM',
    },
    'not read': { fan: { monitored: true, state: null }, words: 'No reading' },
} as const;

/**
 * The V4 Plus profile's `/api/info` answer with kvmd 4.99, undervoltage now, throttling earlier
 * with the past read, and the fan given, as JSON text.
 */
const careBody = (fan: unknown) => {
    const body = structuredClone(v4plus.http['/api/info'].body);
    body.result.system.kvmd.version = '4.99';
    const { throttling } = body.result.hw.health;
    throttling.ignore_past = false;
    throttling.parsed_flags.undervoltage = { now: true, past: true };
    throttling.parsed_flags.throttled = { now: false, past: true };
    return JSON.stringify({ ...body, result: { ...body.result, fan } });
};

/**
 * Answers `/api/info` with what `body` hands back at each load, and holds the socket with pongs.
 */
const answerEach = async (page: Page, body: () => string) => {
    await page.routeWebSocket(SOCKET, (socket) => {
        socket.onMessage((message) => {
            if (typeof message === 'string' && message.includes('"ping"'))
                socket.send(JSON.stringify({ event_type: 'pong', event: {} }));
        });
    });
    await page.route('**/api/info', (route) =>
        route.fulfill({ contentType: 'application/json', body: body() })
    );
};

/**
 * Every piece of every value that lies outside its room's box, and every value taller than its
 * room's copy, by its words. The room lays its children side by side and shows only the last, so a
 * value drawn as several children has pieces off to one side, which neither axe nor the tree sees.
 * The hidden comma is clipped to nothing, so it is left out.
 */
const outOfRoom = (page: Page) =>
    page.evaluate(() => {
        const found: string[] = [];
        for (const room of document.querySelectorAll('main .dk-room')) {
            const box = room.getBoundingClientRect();
            // The room's grid stretches the copy to the taller of the two, so a value taller than
            // its copy is one whose room is taller with it than with the copy alone.
            const alone = (value: Element) => {
                if (!(value instanceof HTMLElement)) return box.height;
                value.style.display = 'none';
                const height = room.getBoundingClientRect().height;
                value.style.removeProperty('display');
                return height;
            };
            for (const value of room.querySelectorAll(':scope > :not(.dk-room-copy)')) {
                const pieces = [value, ...value.querySelectorAll('*')].filter(
                    (piece) => !piece.matches('.dk-visually-hidden')
                );
                for (const piece of pieces) {
                    const at = piece.getBoundingClientRect();
                    // Half a pixel for layout's rounding, where a piece off to one side is a
                    // whole room's width away.
                    if (
                        at.left < box.left - 0.5 ||
                        at.right > box.right + 0.5 ||
                        at.top < box.top - 0.5 ||
                        at.bottom > box.bottom + 0.5
                    )
                        found.push(`outside its room: ${piece.textContent}`);
                }
                if (box.height > alone(value) + 0.5)
                    found.push(`taller than its copy: ${value.textContent}`);
            }
        }
        return found;
    });

/** Each badge that forced colors draw with no edge, by its words. */
const edgeless = (page: Page) =>
    page.evaluate(() =>
        [...document.querySelectorAll('main .dk-badge')].flatMap((badge) => {
            const style = getComputedStyle(badge);
            const edge =
                style.borderTopStyle !== 'none' &&
                Number.parseFloat(style.borderTopWidth) > 0 &&
                style.borderTopColor !== 'rgba(0, 0, 0, 0)' &&
                style.borderTopColor !== style.backgroundColor;
            return edge ? [] : [badge.textContent];
        })
    );

test.describe('the badges and their words', () => {
    for (const [width, times] of [
        [320, 1],
        [320, 2],
        [1280, 1],
    ] as const)
        for (const look of ['light', 'dark', 'forced'] as const)
            test(`${width} pixels, ${times}x text, ${look}`, async ({ page }) => {
                await page.setViewportSize({ width, height: 800 });
                await page.emulateMedia(
                    look === 'forced'
                        ? { forcedColors: 'active' }
                        : { colorScheme: look, forcedColors: 'none' }
                );
                let fan: (typeof FANS)[keyof typeof FANS] = FANS['failed earlier'];
                await answerEach(page, () => careBody(fan.fan));
                for (const [name, state] of Object.entries(FANS)) {
                    fan = state;
                    await page.goto('./');
                    await textSize(page, times);
                    await expectShown(page, {
                        ...SHOWN.v4plus,
                        kvmd: '4.99, Older than supported',
                    });
                    await expect(valuesOf(sectionOf(page, 'Health')), name).toHaveText([
                        '38 °C',
                        '20% of 1.8 GB',
                        'Now',
                        'Earlier, not now',
                        state.words,
                    ]);
                    // The version is read before its badge, with a pause between them. The comma is
                    // drawn out of flow, so the tree reads a space before it.
                    await expect(
                        sectionOf(page, 'Device').getByRole('definition').nth(3)
                    ).toMatchAriaSnapshot('- definition: /^4\\.99 ?, Older than supported$/');
                    expect(await outOfRoom(page), name).toEqual([]);
                    if (look === 'forced') expect(await edgeless(page), name).toEqual([]);
                    expect(await axeFindings(page), name).toEqual([]);
                }
            });
});

/** The socket's `health`, with undervoltage now. */
const underpowered = () => {
    const health = sentField('health');
    const throttling = structuredClone(health['throttling']);
    return {
        ...health,
        throttling: {
            ...(typeof throttling === 'object' ? throttling : {}),
            parsed_flags: {
                undervoltage: { now: true, past: true },
                throttled: { now: false, past: false },
                freq_capped: { now: false, past: false },
            },
        },
    };
};

/** The joined line for undervoltage and a failed fan. */
const POWER_AND_FAN =
    "Warning: The PiKVM is getting too little power. The PiKVM's fan has stopped working.";

test.describe('the alerts in the page', () => {
    test('says two dangers that start moments apart as one line, cause first, beside the line that the link is back, with focus where it was', async ({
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
        await expect.poll(() => saidOf(page)).toEqual([OUT_OF_DATE]);
        const theme = page.getByRole('radio', { name: 'System' });
        await theme.focus();

        down = false;
        // The pong to the ping sent as it opened, then the one sent after its whole states, at
        // which the link says it is back.
        await expect
            .poll(() => sockets[1]?.pongs ?? 0, { timeout: 10_000 })
            .toBeGreaterThanOrEqual(2);
        sockets[1]?.route.send(
            JSON.stringify({ event_type: 'info', event: { health: underpowered() } })
        );
        await page.waitForTimeout(10);
        sockets[1]?.route.send(
            JSON.stringify({ event_type: 'info', event: { fan: FANS.failed.fan } })
        );

        await expect.poll(() => saidOf(page)).toEqual([OUT_OF_DATE, CURRENT, POWER_AND_FAN]);
        await expect(valuesOf(sectionOf(page, 'Health'))).toHaveText([
            '38 °C',
            '20% of 1.8 GB',
            'Now',
            'None now',
            FANS.failed.words,
        ]);
        await expect(theme).toBeFocused();
        // Past the settle, so a second line for either would have been said by now.
        await page.waitForTimeout(700);
        expect(await saidOf(page)).toHaveLength(3);
    });
    test('says the alerts and the line that the link is back when they come in the same moment', async ({
        page,
    }) => {
        await recordSaid(page);
        const sockets: WebSocketRoute[] = [];
        let down = false;
        // Each socket answers its pings. The first sends the profile's whole states, and the one
        // that reopens sends them with undervoltage now, then a failed fan 10 milliseconds later,
        // so both alerts start as the link says it is back.
        await page.routeWebSocket(SOCKET, (socket) => {
            if (down) {
                void socket.close();
                return;
            }
            sockets.push(socket);
            socket.onMessage((message) => {
                if (typeof message === 'string' && message.includes('"ping"'))
                    socket.send(JSON.stringify({ event_type: 'pong', event: {} }));
            });
            const again = sockets.length > 1;
            for (const { event_type, event } of v4plus.events)
                socket.send(
                    JSON.stringify(
                        again && event_type === 'info' && 'health' in event
                            ? { event_type, event: { ...event, health: underpowered() } }
                            : { event_type, event }
                    )
                );
            if (again)
                setTimeout(() => {
                    socket.send(
                        JSON.stringify({ event_type: 'info', event: { fan: FANS.failed.fan } })
                    );
                }, 10);
        });
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        await expect.poll(() => sockets.length).toBe(1);
        down = true;
        await sockets[0]?.close();
        await expect.poll(() => saidOf(page), { timeout: 15_000 }).toEqual([OUT_OF_DATE]);
        down = false;
        await expect
            .poll(() => saidOf(page), { timeout: 15_000 })
            .toEqual([OUT_OF_DATE, CURRENT, POWER_AND_FAN]);
    });
});

test.describe('the drive light', () => {
    test('holds On for a second after the light goes out, so a light that flickers reads On', async ({
        page,
    }) => {
        await page.clock.install();
        const sockets = await relaySocket(page);
        await page.goto('./');
        await expectShown(page, SHOWN.v4plus);
        await expect.poll(() => sockets[0]?.pongs ?? 0).toBeGreaterThanOrEqual(1);
        const lights = valuesOf(sectionOf(page, 'Computer lights'));
        await expect(lights).toHaveText(['Off', 'Off']);
        // The power light changes with each event, so each word read is after the event drew.
        const leds = (power: boolean, hdd: boolean) =>
            sockets[0]?.route.send(
                JSON.stringify({ event_type: 'atx', event: { leds: { power, hdd } } })
            );

        // The installed clock runs with real time until it is paused, here a moment ahead, well
        // inside the socket's ping.
        await page.clock.pauseAt(Date.now() + 500);
        leds(false, true);
        await expect(lights).toHaveText(['Off', 'On']);
        leds(true, false);
        await expect(lights).toHaveText(['On', 'On']);
        await page.clock.runFor(500);
        leds(false, true);
        await expect(lights).toHaveText(['Off', 'On']);
        leds(true, false);
        await expect(lights).toHaveText(['On', 'On']);
        await page.clock.runFor(999);
        await expect(lights).toHaveText(['On', 'On']);
        await page.clock.runFor(1);
        await expect(lights).toHaveText(['On', 'Off']);
    });
});
