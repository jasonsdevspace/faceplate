/**
 * What the overview shows of the device, read from the store in words, and the changes the status
 * line says.
 *
 * Each section's terms are written once, with the reader of each value and the longest words the
 * value can take, which its room's copy holds, so the rows and their copies never drift apart. A
 * field kvmd left out reads as Not known, never as a state it did not send.
 */
import { isBelow } from './floor.ts';
import { field, hostOf, versionOf } from './kvmd.ts';
import { type DeviceState, hasWhole } from './live.ts';

/** One value: its words, with a badge for a state that needs care or is a danger. */
export interface Value {
    readonly badge?: string | undefined;
    readonly tone?: 'warning' | 'danger' | undefined;
    readonly text?: string | undefined;
    /** Words an owner or kvmd wrote, which a translator leaves alone. */
    readonly own?: boolean | undefined;
    /** Whether the badge follows the words, as the version's does, so speech reads it first. */
    readonly badgeAfter?: boolean | undefined;
}

export interface Term {
    readonly term: string;
    /** The value, or undefined while the part it comes from has not come. */
    readonly read: (state: DeviceState) => Value | undefined;
    /**
     * The longest words the value can take, which the room's copy holds, as a value where they
     * carry a badge, so the copy is drawn in the badge's own markup and is as tall as the value
     * under every font.
     */
    readonly longest: string | Value;
}

export interface Section {
    readonly title: string;
    readonly terms: readonly [Term, ...Term[]];
}

const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value !== '' ? value : undefined;
const number = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const flag = (value: unknown): boolean | undefined =>
    typeof value === 'boolean' ? value : undefined;

export const UNKNOWN: Value = { text: 'Not known' };

/**
 * The failure callout's title, which the first value of each section below the Device section also
 * reads after a failed load, so a reader who moves straight there hears what happened.
 */
export const UNREACHED = "Faceplate couldn't reach the PiKVM";

/** The first value of a part that never came while the link is stale. */
export const RECONNECTING = 'Faceplate is reconnecting';

/**
 * The first HTML's reload line, which stands in the Model room until the device answers, so the
 * room's copy holds it.
 */
export const STALLED = 'Slow to load. Reload the page.';

/** kvmd's platform models, from the configs it ships for each. */
const MODELS: Readonly<Record<string, string>> = {
    v0: 'PiKVM V0',
    v1: 'PiKVM V1',
    v2: 'PiKVM V2',
    v3: 'PiKVM V3',
    v4mini: 'PiKVM V4 Mini',
    v4plus: 'PiKVM V4 Plus',
};

/**
 * kvmd's boards, from the configs it ships for each. The board is read rather than `base`, the
 * device tree's own name, whose length differs by device.
 */
const BOARDS: Readonly<Record<string, string>> = {
    rpi2: 'Raspberry Pi 2',
    rpi3: 'Raspberry Pi 3',
    rpi4: 'Raspberry Pi 4',
    rpi5: 'Raspberry Pi 5',
    zero2w: 'Raspberry Pi Zero 2 W',
};

/** A name from the table, or kvmd's own word for one the table does not list. */
const named = (names: Readonly<Record<string, string>>, value: unknown): Value => {
    const raw = text(value);
    if (raw === undefined) return UNKNOWN;
    return { text: Object.hasOwn(names, raw) ? names[raw] : raw, own: true };
};

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** The time since the device started, to the minute, in its two largest parts. */
export const uptimeWords = (total: number): string => {
    const minutes = Math.floor(total / 60);
    if (minutes < 1) return 'Less than a minute';
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const rest = minutes % 60;
    const [big, small] =
        days > 0
            ? [plural(days, 'day'), hours > 0 ? plural(hours, 'hour') : '']
            : hours > 0
              ? [plural(hours, 'hour'), rest > 0 ? plural(rest, 'minute') : '']
              : [plural(rest, 'minute'), ''];
    return small === '' ? big : `${big}, ${small}`;
};

/**
 * kvmd's parsed flags now and since the device started, any of `names` counting, or undefined for
 * a flag kvmd left out. Where kvmd sends `ignore_past` true, as it does on the CM4-based V4 boards
 * whose past flags it treats as false readings, the past is neither needed nor read.
 */
const flags = (info: unknown, ...names: string[]) => {
    const parsed = (name: string, when: string) =>
        flag(field(info, 'health', 'throttling', 'parsed_flags', name, when));
    const now = names.map((name) => parsed(name, 'now'));
    const ignorePast = flag(field(info, 'health', 'throttling', 'ignore_past')) === true;
    const past = ignorePast ? [] : names.map((name) => parsed(name, 'past'));
    if (now.includes(undefined) || past.includes(undefined)) return undefined;
    return { now: now.some(Boolean), past: past.some(Boolean), ignorePast };
};

const flagged = (read: ReturnType<typeof flags>): Value => {
    if (read === undefined) return UNKNOWN;
    if (read.now) return { badge: 'Now', tone: 'danger' };
    if (read.ignorePast) return { text: 'None now' };
    return read.past
        ? { badge: 'Earlier', tone: 'warning', text: 'not now' }
        : { text: 'None since the device started' };
};

/** The fan's state from kvmd-fan's answer, or undefined for a field kvmd left out. */
const fanOf = (info: unknown) => {
    const monitored = flag(field(info, 'fan', 'monitored'));
    if (monitored === undefined) return undefined;
    if (!monitored) return { kind: 'unmonitored' } as const;
    const state = field(info, 'fan', 'state');
    // kvmd sends no state for a monitored fan once it cannot read kvmd-fan.
    if (state === null) return { kind: 'unread' } as const;
    const ok = flag(field(state, 'fan', 'ok'));
    if (ok === undefined) return undefined;
    const sensed = flag(field(state, 'hall', 'available')) === true;
    const rpm = sensed ? number(field(state, 'hall', 'rpm')) : undefined;
    const speed = number(field(state, 'fan', 'speed'));
    const pace =
        rpm !== undefined
            ? `${rpm.toLocaleString('en-US')} RPM`
            : speed !== undefined
              ? `${Math.round(speed)}% speed`
              : undefined;
    // kvmd-fan sends -1 for a fan that has never failed.
    const failedBefore = (number(field(state, 'fan', 'last_fail_ts')) ?? -1) >= 0;
    return { kind: ok ? 'working' : 'failed', pace, failedBefore } as const;
};

const fanValue = (info: unknown): Value => {
    const fan = fanOf(info);
    if (fan === undefined) return UNKNOWN;
    switch (fan.kind) {
        case 'unmonitored':
            return { text: 'Not monitored on this PiKVM' };
        case 'unread':
            return { badge: 'No reading', tone: 'warning' };
        case 'failed':
            return { badge: 'Failed', tone: 'danger', text: fan.pace };
        case 'working':
            if (fan.failedBefore)
                return {
                    badge: 'Failed earlier',
                    tone: 'warning',
                    text: fan.pace === undefined ? 'working now' : `now ${fan.pace}`,
                };
            return { text: fan.pace === undefined ? 'Working' : `Working at ${fan.pace}` };
    }
};

const GB = 1e9;

const memoryValue = (info: unknown): Value => {
    const percent = number(field(info, 'health', 'mem', 'percent'));
    const total = number(field(info, 'health', 'mem', 'total'));
    if (percent === undefined) return UNKNOWN;
    const used = `${Math.round(percent)}%`;
    return { text: total === undefined ? used : `${used} of ${(total / GB).toFixed(1)} GB` };
};

/** The streamer's state, or undefined until its whole state has come. */
const videoValue = (state: DeviceState): Value | undefined => {
    if (!hasWhole(state, 'streamer')) return undefined;
    const now = field(state.streamer, 'streamer');
    // kvmd sends no streamer while it is stopped, as it is until someone opens the screen.
    if (now === null) return { text: 'Stopped, no one is watching' };
    const online = flag(field(now, 'source', 'online'));
    if (online === undefined) return UNKNOWN;
    if (!online) return { text: 'No signal' };
    const width = number(field(now, 'source', 'resolution', 'width'));
    const height = number(field(now, 'source', 'resolution', 'height'));
    return {
        text:
            width !== undefined && height !== undefined
                ? `Online at ${width} × ${height}`
                : 'Online',
    };
};

const inputValue = (state: DeviceState, part: 'keyboard' | 'mouse'): Value | undefined => {
    if (!hasWhole(state, 'hid')) return undefined;
    const whole = flag(field(state.hid, 'online'));
    const own = flag(field(state.hid, part, 'online'));
    if (whole === undefined || own === undefined) return UNKNOWN;
    return { text: whole && own ? 'Online' : 'Offline' };
};

/**
 * kvmd reports a part with no hardware and one its owner turned off the same way, `enabled:
 * false`, as its V0 and V1 configs ship the drive's type disabled, so the page says what kvmd says.
 */
const OFF: Value = { text: "Off in kvmd's settings" };

const driveValue = (state: DeviceState): Value | undefined => {
    if (!hasWhole(state, 'msd')) return undefined;
    const { msd } = state;
    if (flag(field(msd, 'enabled')) === false) return OFF;
    const online = flag(field(msd, 'online'));
    if (online === undefined) return UNKNOWN;
    if (!online) return { text: 'Offline' };
    if (flag(field(msd, 'busy')) === true) return { text: 'Busy' };
    const connected = flag(field(msd, 'drive', 'connected'));
    if (connected === undefined) return UNKNOWN;
    if (!connected) return { text: 'Not connected' };
    const image = text(field(msd, 'drive', 'image', 'name'));
    return image === undefined ? { text: 'Connected' } : { text: `Connected: ${image}`, own: true };
};

const lightValue = (state: DeviceState, name: 'power' | 'hdd'): Value | undefined => {
    if (!hasWhole(state, 'atx')) return undefined;
    if (flag(field(state.atx, 'enabled')) === false) return OFF;
    const on = flag(field(state.atx, 'leds', name));
    return on === undefined ? UNKNOWN : { text: on ? 'On' : 'Off' };
};

/**
 * The version, with a badge after it below the floor, read as "4.99, Older than supported". It
 * reads `isBelow`, as the notice for an old kvmd does, so the two never disagree.
 */
const versionValue = (info: unknown): Value => {
    const version = versionOf(info);
    if (version === undefined) return UNKNOWN;
    return isBelow(version)
        ? {
              text: version,
              own: true,
              badge: 'Older than supported',
              tone: 'warning',
              badgeAfter: true,
          }
        : { text: version, own: true };
};

/** The term whose value holds the drive light, whose On the page holds for a moment. */
export const DRIVE_LIGHT = 'Drive light';

/** The four sections, in their order, each term written once. */
export const SECTIONS: readonly [Section, Section, Section, Section] = [
    {
        title: 'Device',
        terms: [
            {
                term: 'Model',
                read: ({ info }) => named(MODELS, field(info, 'system', 'platform', 'model')),
                longest: STALLED,
            },
            {
                term: 'Board',
                read: ({ info }) => named(BOARDS, field(info, 'system', 'platform', 'board')),
                longest: 'Raspberry Pi Zero 2 W',
            },
            {
                term: 'Host name',
                read: ({ info }) => {
                    const host = hostOf(info);
                    return host === undefined ? UNKNOWN : { text: host, own: true };
                },
                // An owner sets the name, so it has no longest, and the copy holds one line.
                longest: '\u00a0',
            },
            {
                term: 'kvmd version',
                read: ({ info }) => versionValue(info),
                longest: {
                    text: '4.248',
                    badge: 'Older than supported',
                    tone: 'warning',
                    badgeAfter: true,
                },
            },
            {
                term: 'Uptime',
                // kvmd polls the uptime every 5 seconds and sends each reading as an `info` event,
                // which replaces the store's, so the row counts on with the device and keeps no
                // clock of its own.
                read: ({ info }) => {
                    const total = number(field(info, 'uptime', 'total'));
                    return total === undefined ? UNKNOWN : { text: uptimeWords(total) };
                },
                longest: '23 hours, 59 minutes',
            },
        ],
    },
    {
        title: 'Health',
        terms: [
            {
                term: 'CPU temperature',
                read: ({ info }) => {
                    const temp = number(field(info, 'health', 'temp', 'cpu'));
                    return temp === undefined ? UNKNOWN : { text: `${Math.round(temp)} °C` };
                },
                longest: UNREACHED,
            },
            {
                term: 'Memory in use',
                read: ({ info }) => memoryValue(info),
                longest: '100% of 16.0 GB',
            },
            {
                term: 'Undervoltage',
                read: ({ info }) => flagged(flags(info, 'undervoltage')),
                longest: 'None since the device started',
            },
            {
                term: 'Throttling',
                read: ({ info }) => flagged(flags(info, 'throttled', 'freq_capped')),
                longest: 'None since the device started',
            },
            {
                term: 'Fan',
                read: ({ info }) => fanValue(info),
                longest: { badge: 'Failed earlier', tone: 'warning', text: 'now 10,000 RPM' },
            },
        ],
    },
    {
        title: 'Services',
        terms: [
            { term: 'Video stream', read: videoValue, longest: UNREACHED },
            {
                term: 'Keyboard',
                read: (state) => inputValue(state, 'keyboard'),
                longest: 'Not known',
            },
            { term: 'Mouse', read: (state) => inputValue(state, 'mouse'), longest: 'Not known' },
            { term: 'Virtual drive', read: driveValue, longest: OFF.text ?? '' },
        ],
    },
    {
        title: 'Computer lights',
        terms: [
            {
                term: 'Power light',
                read: (state) => lightValue(state, 'power'),
                longest: UNREACHED,
            },
            {
                term: DRIVE_LIGHT,
                read: (state) => lightValue(state, 'hdd'),
                longest: OFF.text ?? '',
            },
        ],
    },
];

/** The words of each alert. */
export const ALERTS = {
    undervoltage: 'The PiKVM is getting too little power.',
    throttling: 'The PiKVM is slowing down to protect itself.',
    fanFailed: "The PiKVM's fan has stopped working.",
    fanUnread: "Faceplate can't read the PiKVM's fan.",
} as const;

type Alert = keyof typeof ALERTS;

/** The order of alerts said together, cause first, since too little power can cause throttling. */
const ALERT_ORDER: readonly Alert[] = ['undervoltage', 'throttling', 'fanFailed', 'fanUnread'];

/** How long an alert stays off before its next start is said again, in milliseconds. */
export const REARM = 5 * 60 * 1000;

/** How long the alerts wait for more starts before they are said, in milliseconds. */
export const SETTLE = 500;

/** Which alerts hold in the state, or undefined for one kvmd has not sent. */
const alertsIn = (state: DeviceState): Readonly<Record<Alert, boolean | undefined>> => {
    const fan = fanOf(state.info);
    return {
        undervoltage: flags(state.info, 'undervoltage')?.now,
        throttling: flags(state.info, 'throttled', 'freq_capped')?.now,
        fanFailed: fan === undefined ? undefined : fan.kind === 'failed',
        fanUnread: fan === undefined ? undefined : fan.kind === 'unread',
    };
};

/**
 * Says the alerts that start close together as one line, cause first, so none replaces another on
 * the status line. kvmd polls the health and the fan apart, so two starts can come in two changes
 * a few milliseconds apart: each start joins the pending set, and the line is built from it once
 * the words have settled, leaving out any that has ended meanwhile. A value's first arrival says
 * nothing, nor does a whole state that brings the same value again, nor an end. An alert counts as
 * said only once a line holds it, and a start after that is said only once the alert has stayed off
 * for `REARM`, so a supply that flickers is said once, while one that started and ended before its
 * line was said is said at its next start. It hands back the function that stops watching.
 */
export const sayAlerts = (
    store: {
        readonly get: () => DeviceState;
        readonly subscribe: (listener: () => void) => () => void;
    },
    say: (words: () => string | null, options: { readonly settle: number }) => void,
    now: () => number = Date.now
) => {
    let before = alertsIn(store.get());
    const offSince = new Map<Alert, number>();
    // The alerts a line has held, each until it has stayed off for `REARM`.
    const said = new Set<Alert>();
    const pending = new Set<Alert>();
    const line = () => {
        const holding = alertsIn(store.get());
        const words = ALERT_ORDER.filter((alert) => pending.has(alert) && holding[alert] === true);
        pending.clear();
        for (const alert of words) {
            said.add(alert);
            // Its clock starts at its next end, so an end from before it was said never counts.
            offSince.delete(alert);
        }
        return words.length === 0
            ? null
            : `Warning: ${words.map((alert) => ALERTS[alert]).join(' ')}`;
    };
    return store.subscribe(() => {
        const after = alertsIn(store.get());
        const starting = ALERT_ORDER.filter((alert) => {
            if (before[alert] === true && after[alert] === false) offSince.set(alert, now());
            if (before[alert] !== false || after[alert] !== true) return false;
            const off = offSince.get(alert);
            if (said.has(alert) && (off === undefined || now() - off < REARM)) return false;
            said.delete(alert);
            return true;
        });
        before = after;
        if (starting.length === 0) return;
        for (const alert of starting) pending.add(alert);
        say(line, { settle: SETTLE });
    });
};
