import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inPageTransport } from '../../demo/in-page.ts';
import v2 from '../../stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../../stand-in/profiles/v4plus.json' with { type: 'json' };
import type { Profile } from '../../stand-in/stand-in.ts';
import { createKvmdClient } from '../kvmd.ts';
import {
    createDeviceStore,
    type DeviceState,
    isFields,
    type PartName,
    PARTS,
    storeFrom,
} from '../live.ts';
import { ALERTS, REARM, sayAlerts, SECTIONS, SETTLE, type Term, uptimeWords } from '../overview.ts';

const isPart = (name: string): name is PartName => PARTS.some((part) => part === name);

/** The store as a profile fills it: `/api/info`, then the socket's opening events. */
const loaded = async (profile: Profile, events = true) => {
    const store = storeFrom(await createKvmdClient(inPageTransport(profile)).info());
    if (events)
        for (const { event_type, event } of profile.events)
            if (isPart(event_type) && isFields(event)) store.apply(event_type, event);
    return store;
};

/**
 * A term's value as words, its badge in brackets with its tone, in the order they are read, or
 * `waiting` for a part that has not come.
 */
const wordsOf = (term: Term, state: DeviceState) => {
    const value = term.read(state);
    if (value === undefined) return 'waiting';
    const badge = value.badge === undefined ? undefined : `[${value.tone}: ${value.badge}]`;
    const parts = value.badgeAfter ? [value.text, badge] : [badge, value.text];
    return parts.filter((part) => part !== undefined).join(' ');
};

/** Each section's terms and values as words. */
const words = (state: DeviceState) =>
    Object.fromEntries(
        SECTIONS.map(({ title, terms }) => [
            title,
            terms.map((term) => `${term.term}: ${wordsOf(term, state)}`),
        ])
    );

describe('the overview, from each profile', () => {
    it('the V4 Plus', async () => {
        expect(words((await loaded(v4plus)).get())).toEqual({
            Device: [
                'Model: PiKVM V4 Plus',
                'Board: Raspberry Pi 4',
                'Host name: pikvm-v4plus',
                'kvmd version: 4.248',
                'Uptime: 49 minutes',
            ],
            Health: [
                'CPU temperature: 38 °C',
                'Memory in use: 20% of 1.8 GB',
                'Undervoltage: None now',
                'Throttling: None now',
                'Fan: Working at 1,950 RPM',
            ],
            Services: [
                'Video stream: No signal',
                'Keyboard: Online',
                'Mouse: Online',
                "Virtual drive: Off in kvmd's settings",
            ],
            'Computer lights': ['Power light: Off', 'Drive light: Off'],
        });
    });

    it('the V2', async () => {
        expect(words((await loaded(v2)).get())).toEqual({
            Device: [
                'Model: PiKVM V2',
                'Board: Raspberry Pi 4',
                'Host name: pikvm-v2',
                'kvmd version: 4.248',
                'Uptime: 50 minutes',
            ],
            Health: [
                'CPU temperature: 36 °C',
                'Memory in use: 22% of 1.9 GB',
                'Undervoltage: None since the device started',
                'Throttling: None since the device started',
                'Fan: Not monitored on this PiKVM',
            ],
            Services: [
                'Video stream: Stopped, no one is watching',
                'Keyboard: Online',
                'Mouse: Online',
                'Virtual drive: Offline',
            ],
            'Computer lights': ['Power light: Off', 'Drive light: Off'],
        });
    });

    it('reads the Device and Health sections from /api/info alone, and waits on the rest', async () => {
        expect(words((await loaded(v4plus, false)).get())).toEqual({
            Device: [
                'Model: PiKVM V4 Plus',
                'Board: Raspberry Pi 4',
                'Host name: pikvm-v4plus',
                'kvmd version: 4.248',
                'Uptime: 49 minutes',
            ],
            Health: [
                'CPU temperature: 38 °C',
                'Memory in use: 20% of 1.8 GB',
                'Undervoltage: None now',
                'Throttling: None now',
                'Fan: Working at 1,950 RPM',
            ],
            Services: [
                'Video stream: waiting',
                'Keyboard: waiting',
                'Mouse: waiting',
                'Virtual drive: waiting',
            ],
            'Computer lights': ['Power light: waiting', 'Drive light: waiting'],
        });
    });

    it('waits on a part whose change came before its whole state', () => {
        const store = createDeviceStore();
        store.apply('hid', { busy: false });
        store.apply('atx', { busy: false });
        store.apply('msd', { busy: false });
        store.apply('streamer', { streamer: null });
        expect(words(store.get())['Services']).toEqual([
            'Video stream: waiting',
            'Keyboard: waiting',
            'Mouse: waiting',
            'Virtual drive: waiting',
        ]);
        expect(words(store.get())['Computer lights']).toEqual([
            'Power light: waiting',
            'Drive light: waiting',
        ]);
    });
});

/** Each term by its words. */
const TERMS = new Map(SECTIONS.flatMap(({ terms }) => terms).map((term) => [term.term, term]));
const termOf = (name: string) => {
    const term = TERMS.get(name);
    if (!term) throw new Error(`No term is named ${name}.`);
    return term;
};

/** kvmd's parsed throttling flags, each `[now, past]`, with `ignore_past` as given. */
const throttling = (
    flags: Readonly<Record<string, readonly [boolean | undefined, boolean | undefined]>>,
    ignorePast: boolean
) => ({
    info: {
        health: {
            throttling: {
                ignore_past: ignorePast,
                parsed_flags: Object.fromEntries(
                    Object.entries(flags).map(([name, [now, past]]) => [name, { now, past }])
                ),
            },
        },
    },
});

const NONE = [false, false] as const;
const EARLIER = [false, true] as const;
const NOW = [true, true] as const;

/** kvmd-fan's state for a monitored fan. */
const fan = (fields: { ok?: boolean; speed?: number; last?: number; rpm?: number | null }) => ({
    info: {
        fan: {
            monitored: true,
            state: {
                fan: {
                    ...(fields.ok === undefined ? {} : { ok: fields.ok }),
                    ...(fields.speed === undefined ? {} : { speed: fields.speed }),
                    last_fail_ts: fields.last ?? -1,
                },
                hall:
                    fields.rpm === undefined
                        ? { available: false, rpm: 0 }
                        : fields.rpm === null
                          ? { available: false, rpm: 1950 }
                          : { available: true, rpm: fields.rpm },
            },
        },
    },
});

const WHOLE_HID = { enabled: true, busy: false };
const WHOLE_MSD = { enabled: true, busy: false };
const WHOLE_ATX = { enabled: true, busy: false };
const WHOLE_STREAMER = { features: {} };

/** Every branch of each term's reader, a field kvmd left out included, by term. */
const BRANCHES: Readonly<Record<string, readonly (readonly [string, DeviceState, string])[]>> = {
    Model: [
        ['the V4 Plus', { info: { system: { platform: { model: 'v4plus' } } } }, 'PiKVM V4 Plus'],
        ['the V4 Mini', { info: { system: { platform: { model: 'v4mini' } } } }, 'PiKVM V4 Mini'],
        ['the V3', { info: { system: { platform: { model: 'v3' } } } }, 'PiKVM V3'],
        ['the V2', { info: { system: { platform: { model: 'v2' } } } }, 'PiKVM V2'],
        ['the V1', { info: { system: { platform: { model: 'v1' } } } }, 'PiKVM V1'],
        ['the V0', { info: { system: { platform: { model: 'v0' } } } }, 'PiKVM V0'],
        ['a model not listed', { info: { system: { platform: { model: 'v9' } } } }, 'v9'],
        ['a model kvmd left out', { info: { system: { platform: {} } } }, 'Not known'],
    ],
    Board: [
        ['a Pi 5', { info: { system: { platform: { board: 'rpi5' } } } }, 'Raspberry Pi 5'],
        ['a Pi 4', { info: { system: { platform: { board: 'rpi4' } } } }, 'Raspberry Pi 4'],
        ['a Pi 3', { info: { system: { platform: { board: 'rpi3' } } } }, 'Raspberry Pi 3'],
        ['a Pi 2', { info: { system: { platform: { board: 'rpi2' } } } }, 'Raspberry Pi 2'],
        [
            'a Zero 2 W',
            { info: { system: { platform: { board: 'zero2w' } } } },
            'Raspberry Pi Zero 2 W',
        ],
        ['a board not listed', { info: { system: { platform: { board: 'pc' } } } }, 'pc'],
        ['a board kvmd left out', { info: {} }, 'Not known'],
    ],
    'Host name': [
        ['a name', { info: { node: { host: 'pikvm' } } }, 'pikvm'],
        ['a name kvmd left out', { info: { node: {} } }, 'Not known'],
    ],
    'kvmd version': [
        ['the floor', { info: { system: { kvmd: { version: '4.248' } } } }, '4.248'],
        [
            'a version below the floor',
            { info: { system: { kvmd: { version: '4.99' } } } },
            '4.99 [warning: Older than supported]',
        ],
        ['a version kvmd left out', { info: { system: {} } }, 'Not known'],
    ],
    Uptime: [
        ['a time', { info: { uptime: { total: 3660 } } }, '1 hour, 1 minute'],
        ['a time kvmd left out', { info: { uptime: {} } }, 'Not known'],
    ],
    'CPU temperature': [
        ['a temperature', { info: { health: { temp: { cpu: 38.459 } } } }, '38 °C'],
        ['a temperature kvmd left out', { info: { health: { temp: {} } } }, 'Not known'],
    ],
    'Memory in use': [
        [
            'a share and a total',
            { info: { health: { mem: { percent: 20.3, total: 1_836_384_256 } } } },
            '20% of 1.8 GB',
        ],
        ['a share with no total', { info: { health: { mem: { percent: 20.3 } } } }, '20%'],
        ['a share kvmd left out', { info: { health: { mem: { total: 1e9 } } } }, 'Not known'],
    ],
    Undervoltage: [
        ['none', throttling({ undervoltage: NONE }, false), 'None since the device started'],
        ['earlier', throttling({ undervoltage: EARLIER }, false), '[warning: Earlier] not now'],
        ['now', throttling({ undervoltage: NOW }, false), '[danger: Now]'],
        ['none, ignoring the past', throttling({ undervoltage: NONE }, true), 'None now'],
        ['earlier, ignoring the past', throttling({ undervoltage: EARLIER }, true), 'None now'],
        ['now, ignoring the past', throttling({ undervoltage: NOW }, true), '[danger: Now]'],
        [
            'a past kvmd left out, ignoring the past',
            throttling({ undervoltage: [false, undefined] }, true),
            'None now',
        ],
        [
            'a past kvmd left out',
            throttling({ undervoltage: [false, undefined] }, false),
            'Not known',
        ],
        [
            'a now kvmd left out',
            throttling({ undervoltage: [undefined, false] }, true),
            'Not known',
        ],
    ],
    Throttling: [
        [
            'none',
            throttling({ throttled: NONE, freq_capped: NONE }, false),
            'None since the device started',
        ],
        [
            'throttled earlier',
            throttling({ throttled: EARLIER, freq_capped: NONE }, false),
            '[warning: Earlier] not now',
        ],
        [
            'capped earlier',
            throttling({ throttled: NONE, freq_capped: EARLIER }, false),
            '[warning: Earlier] not now',
        ],
        [
            'throttled now',
            throttling({ throttled: NOW, freq_capped: NONE }, false),
            '[danger: Now]',
        ],
        ['capped now', throttling({ throttled: NONE, freq_capped: NOW }, false), '[danger: Now]'],
        [
            'earlier, ignoring the past',
            throttling({ throttled: EARLIER, freq_capped: EARLIER }, true),
            'None now',
        ],
        [
            'now, ignoring the past',
            throttling({ throttled: NONE, freq_capped: NOW }, true),
            '[danger: Now]',
        ],
        ['a flag kvmd left out', throttling({ throttled: NONE }, false), 'Not known'],
    ],
    Fan: [
        [
            'not monitored',
            { info: { fan: { monitored: false, state: null } } },
            'Not monitored on this PiKVM',
        ],
        ['not read', { info: { fan: { monitored: true, state: null } } }, '[warning: No reading]'],
        ['working with a sensor', fan({ ok: true, speed: 27, rpm: 1950 }), 'Working at 1,950 RPM'],
        ['working fast', fan({ ok: true, speed: 100, rpm: 10_000 }), 'Working at 10,000 RPM'],
        ['working with no sensor', fan({ ok: true, speed: 27 }), 'Working at 27% speed'],
        [
            'working with a sensor not available',
            fan({ ok: true, speed: 27, rpm: null }),
            'Working at 27% speed',
        ],
        ['working with neither', fan({ ok: true }), 'Working'],
        [
            'failed earlier with a sensor',
            fan({ ok: true, speed: 27, rpm: 1950, last: 120 }),
            '[warning: Failed earlier] now 1,950 RPM',
        ],
        [
            'failed earlier with neither',
            fan({ ok: true, last: 0 }),
            '[warning: Failed earlier] working now',
        ],
        [
            'failed with a sensor',
            fan({ ok: false, speed: 27, rpm: 1950 }),
            '[danger: Failed] 1,950 RPM',
        ],
        ['failed with neither', fan({ ok: false }), '[danger: Failed]'],
        ['a state kvmd left out', fan({ speed: 27 }), 'Not known'],
        ['a fan kvmd left out', { info: {} }, 'Not known'],
    ],
    'Video stream': [
        ['before its whole state', { streamer: { streamer: null } }, 'waiting'],
        [
            'stopped',
            { streamer: { ...WHOLE_STREAMER, streamer: null } },
            'Stopped, no one is watching',
        ],
        [
            'no signal',
            { streamer: { ...WHOLE_STREAMER, streamer: { source: { online: false } } } },
            'No signal',
        ],
        [
            'online with a resolution',
            {
                streamer: {
                    ...WHOLE_STREAMER,
                    streamer: {
                        source: { online: true, resolution: { width: 1920, height: 1080 } },
                    },
                },
            },
            'Online at 1920 × 1080',
        ],
        [
            'online with no resolution',
            { streamer: { ...WHOLE_STREAMER, streamer: { source: { online: true } } } },
            'Online',
        ],
        [
            'a signal kvmd left out',
            { streamer: { ...WHOLE_STREAMER, streamer: { source: {} } } },
            'Not known',
        ],
    ],
    Keyboard: [
        ['before its whole state', { hid: { busy: false } }, 'waiting'],
        ['online', { hid: { ...WHOLE_HID, online: true, keyboard: { online: true } } }, 'Online'],
        [
            'offline itself',
            { hid: { ...WHOLE_HID, online: true, keyboard: { online: false } } },
            'Offline',
        ],
        [
            'offline with the whole HID',
            { hid: { ...WHOLE_HID, online: false, keyboard: { online: true } } },
            'Offline',
        ],
        ['a state kvmd left out', { hid: { ...WHOLE_HID, online: true } }, 'Not known'],
    ],
    Mouse: [
        ['before its whole state', { hid: { busy: false } }, 'waiting'],
        ['online', { hid: { ...WHOLE_HID, online: true, mouse: { online: true } } }, 'Online'],
        [
            'offline itself',
            { hid: { ...WHOLE_HID, online: true, mouse: { online: false } } },
            'Offline',
        ],
        [
            'offline with the whole HID',
            { hid: { ...WHOLE_HID, online: false, mouse: { online: true } } },
            'Offline',
        ],
        ['a state kvmd left out', { hid: { ...WHOLE_HID, mouse: { online: true } } }, 'Not known'],
    ],
    'Virtual drive': [
        ['before its whole state', { msd: { busy: false } }, 'waiting'],
        ['off', { msd: { ...WHOLE_MSD, enabled: false } }, "Off in kvmd's settings"],
        ['offline', { msd: { ...WHOLE_MSD, online: false } }, 'Offline'],
        ['busy', { msd: { ...WHOLE_MSD, online: true, busy: true } }, 'Busy'],
        [
            'not connected',
            { msd: { ...WHOLE_MSD, online: true, drive: { connected: false } } },
            'Not connected',
        ],
        [
            'connected with an image',
            {
                msd: {
                    ...WHOLE_MSD,
                    online: true,
                    drive: { connected: true, image: { name: 'rescue.iso' } },
                },
            },
            'Connected: rescue.iso',
        ],
        [
            'connected with no image',
            { msd: { ...WHOLE_MSD, online: true, drive: { connected: true, image: null } } },
            'Connected',
        ],
        ['a state kvmd left out', { msd: { ...WHOLE_MSD } }, 'Not known'],
        [
            'a drive kvmd left out',
            { msd: { ...WHOLE_MSD, online: true, drive: null } },
            'Not known',
        ],
    ],
    'Power light': [
        ['before its whole state', { atx: { busy: false } }, 'waiting'],
        [
            'off in its settings',
            { atx: { ...WHOLE_ATX, enabled: false } },
            "Off in kvmd's settings",
        ],
        ['on', { atx: { ...WHOLE_ATX, leds: { power: true, hdd: false } } }, 'On'],
        ['off', { atx: { ...WHOLE_ATX, leds: { power: false, hdd: true } } }, 'Off'],
        ['a light kvmd left out', { atx: { ...WHOLE_ATX, leds: {} } }, 'Not known'],
    ],
    'Drive light': [
        ['before its whole state', { atx: { busy: false } }, 'waiting'],
        [
            'off in its settings',
            { atx: { ...WHOLE_ATX, enabled: false } },
            "Off in kvmd's settings",
        ],
        ['on', { atx: { ...WHOLE_ATX, leds: { power: false, hdd: true } } }, 'On'],
        ['off', { atx: { ...WHOLE_ATX, leds: { power: true, hdd: false } } }, 'Off'],
        ['a light kvmd left out', { atx: { ...WHOLE_ATX, leds: {} } }, 'Not known'],
    ],
};

describe("each state's words", () => {
    it('covers every term', () => {
        expect(Object.keys(BRANCHES)).toEqual([...TERMS.keys()]);
    });

    for (const [name, branches] of Object.entries(BRANCHES))
        it.each(branches)(`${name}, %s`, (_branch, state, expected) => {
            expect(wordsOf(termOf(name), state)).toBe(expected);
        });
});

describe('the uptime', () => {
    it.each([
        [0, 'Less than a minute'],
        [59, 'Less than a minute'],
        [60, '1 minute'],
        [2941, '49 minutes'],
        [3600, '1 hour'],
        [3660, '1 hour, 1 minute'],
        [3900, '1 hour, 5 minutes'],
        [86_400, '1 day'],
        [90_000, '1 day, 1 hour'],
        [273_600, '3 days, 4 hours'],
    ])('%i seconds reads %s', (total, expected) => {
        expect(uptimeWords(total)).toBe(expected);
    });

    it('reads each uptime kvmd sends after the first', () => {
        const uptime = SECTIONS[0].terms.find(({ term }) => term === 'Uptime');
        const store = createDeviceStore();
        store.apply('info', { uptime: { total: 60 } });
        store.apply('info', { uptime: { total: 3600 } });
        expect(uptime?.read(store.get())).toEqual({ text: '1 hour' });
    });
});

/**
 * A status line as design-kit's says one part's words: settling words wait, later words of the part
 * replace any not yet said, and words given as a function are read as they go on the line.
 */
const statusLine = () => {
    const heard: string[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const say = (
        words: string | (() => string | null),
        options?: { readonly settle?: number | undefined }
    ) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            const line = typeof words === 'function' ? words() : words;
            if (line !== null) heard.push(line);
        }, options?.settle ?? 0);
    };
    return { heard, say };
};

describe('the alerts', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });
    const health = (undervoltage: boolean, throttled = false) => ({
        health: {
            throttling: {
                parsed_flags: {
                    undervoltage: { now: undervoltage, past: undervoltage },
                    throttled: { now: throttled, past: throttled },
                    freq_capped: { now: false, past: false },
                },
                ignore_past: false,
            },
        },
    });
    const fanState = (ok: boolean | null) => ({
        fan: { monitored: true, state: ok === null ? null : { fan: { ok } } },
    });
    const watch = () => {
        const store = createDeviceStore();
        store.apply('info', { ...health(false), ...fanState(true) });
        const { heard, say } = statusLine();
        sayAlerts(store, say, () => Date.now());
        const after = (ms: number) => vi.advanceTimersByTime(ms);
        return { store, heard, after };
    };

    /** A watch over a store that holds `first` before the watch starts, if anything. */
    const watchFrom = (first?: ReturnType<typeof health>) => {
        const store = createDeviceStore();
        if (first !== undefined) store.apply('info', first);
        const { heard, say } = statusLine();
        sayAlerts(store, say);
        return { store, heard };
    };

    it('says nothing for a first value', () => {
        const { store, heard } = watchFrom();
        store.apply('info', health(true));
        vi.advanceTimersByTime(SETTLE);
        expect(heard).toEqual([]);
    });

    it('says nothing for a whole state that brings the same value again', () => {
        const { store, heard } = watchFrom(health(true));
        store.apply('info', health(true));
        vi.advanceTimersByTime(SETTLE);
        expect(heard).toEqual([]);
    });

    it('says nothing for an end', () => {
        const { store, heard } = watchFrom(health(true));
        store.apply('info', health(false));
        vi.advanceTimersByTime(SETTLE);
        expect(heard).toEqual([]);
    });

    it('says nothing for a danger already on when the watch starts', () => {
        const store = createDeviceStore();
        store.apply('info', { ...health(true), ...fanState(false) });
        const { heard, say } = statusLine();
        sayAlerts(store, say);
        store.apply('info', health(true));
        vi.advanceTimersByTime(SETTLE);
        expect(heard).toEqual([]);
    });

    it('says alerts that start in one change as one line, cause first', () => {
        const { store, heard, after } = watch();
        store.apply('info', health(true, true));
        after(SETTLE);
        expect(heard).toEqual([`Warning: ${ALERTS.undervoltage} ${ALERTS.throttling}`]);
    });

    it('says alerts that start in two changes moments apart as one line, cause first', () => {
        const { store, heard, after } = watch();
        store.apply('info', fanState(false));
        after(10);
        store.apply('info', health(true));
        after(SETTLE);
        expect(heard).toEqual([`Warning: ${ALERTS.undervoltage} ${ALERTS.fanFailed}`]);
    });

    it('leaves out a start that ended before the line was said', () => {
        const { store, heard, after } = watch();
        store.apply('info', health(true));
        after(10);
        store.apply('info', health(false));
        after(SETTLE);
        expect(heard).toEqual([]);
    });

    it('says a start again only after the alert has stayed off for REARM', () => {
        const { store, heard, after } = watch();
        store.apply('info', health(true));
        after(10_000);
        store.apply('info', health(false));
        after(10_000);
        store.apply('info', health(true));
        after(10_000);
        store.apply('info', health(false));
        after(REARM);
        store.apply('info', health(true));
        after(SETTLE);
        expect(heard).toEqual([
            `Warning: ${ALERTS.undervoltage}`,
            `Warning: ${ALERTS.undervoltage}`,
        ]);
    });

    it('counts the time off from the end, however long ago the alert was said', () => {
        const { store, heard, after } = watch();
        store.apply('info', health(true));
        after(10 * 60 * 1000);
        store.apply('info', health(false));
        after(1000);
        store.apply('info', health(true));
        after(SETTLE);
        expect(heard).toEqual([`Warning: ${ALERTS.undervoltage}`]);
    });

    it('says a start whose line it left out, at its next start', () => {
        const { store, heard, after } = watch();
        store.apply('info', health(true));
        after(10);
        store.apply('info', health(false));
        after(SETTLE + 10_000);
        store.apply('info', health(true));
        after(SETTLE);
        expect(heard).toEqual([`Warning: ${ALERTS.undervoltage}`]);
    });

    it('says a fan that cannot be read in words of its own', () => {
        const { store, heard, after } = watch();
        store.apply('info', fanState(null));
        after(SETTLE);
        expect(heard).toEqual([`Warning: ${ALERTS.fanUnread}`]);
    });

    it('stops watching once its watch is handed back', () => {
        const store = createDeviceStore();
        store.apply('info', health(false));
        const { heard, say } = statusLine();
        const stop = sayAlerts(store, say);
        stop();
        store.apply('info', health(true));
        vi.advanceTimersByTime(SETTLE);
        expect(heard).toEqual([]);
    });
});
