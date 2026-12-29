import { isIPv4, isIPv6 } from 'node:net';
import { isDeepStrictEqual } from 'node:util';

import { describe, expect, it } from 'vitest';

import v2 from '../profiles/v2.json' with { type: 'json' };
import v2Online from '../profiles/v2-online.json' with { type: 'json' };
import v4plus from '../profiles/v4plus.json' with { type: 'json' };
import v4plusOnline from '../profiles/v4plus-online.json' with { type: 'json' };
import { SETTINGS } from '../settings.ts';
import type { Profile } from '../stand-in.ts';
import { sceneKey } from '../stand-in.ts';

/*
 * What holds the recorded profiles to their placeholders: each identity field equal to the
 * placeholder written here, the same identity wherever a profile repeats it, each EDID rebuilt
 * whole, and no address a device could have had.
 */

/** An object's own field, read without a cast. */
const field = (value: unknown, ...path: (string | number)[]): unknown =>
    path.reduce<unknown>(
        (at, key) =>
            typeof at === 'object' && at !== null
                ? Object.getOwnPropertyDescriptor(at, key)?.value
                : undefined,
        value
    );

/** The one event of a type whose payload holds a field. */
const eventWith = (profile: Profile, type: string, key: string): unknown =>
    profile.events.find(
        (event) => event.event_type === type && field(event.event, key) !== undefined
    )?.event;

interface Placeholders {
    readonly profile: Profile;
    readonly host: string;
    readonly serial: string;
    readonly edidSerial: number;
    readonly monitorSerial: string;
    readonly ports: readonly string[];
}

const placeholders: readonly Placeholders[] = [
    {
        profile: v2,
        host: 'pikvm-v2',
        serial: '1000000000000002',
        edidSerial: 0x01020302,
        monitorSerial: 'SERIAL000002',
        ports: [],
    },
    {
        profile: v4plus,
        host: 'pikvm-v4plus',
        serial: '1000000000000004',
        edidSerial: 0x01020304,
        monitorSerial: 'SERIAL000004',
        ports: ['Workstation', 'Laptop', '', ''],
    },
];

/** Every EDID a Switch answer or event holds, by where it sits. */
const edidsOf = (profile: Profile): [string, unknown][] => {
    const all = (at: string, switchResult: unknown) =>
        Object.entries(field(switchResult, 'edids', 'all') ?? {}).map(
            ([id, edid]): [string, unknown] => [`${at} ${id}`, edid]
        );
    return [
        ...all('/api/switch', field(profile.http['/api/switch'], 'body', 'result')),
        ...all('the switch event', eventWith(profile, 'switch', 'edids')),
    ];
};

/** The text of an EDID's display descriptor of one tag, as kvmd parses it. */
const descriptorText = (bytes: Uint8Array, tag: number): string | undefined => {
    for (const at of [54, 72, 90, 108])
        if (bytes[at] === 0 && bytes[at + 1] === 0 && bytes[at + 3] === tag)
            return new TextDecoder()
                .decode(bytes.subarray(at + 5, at + 18))
                .split('\n')[0]
                ?.trimEnd();
    return undefined;
};

describe.each(placeholders)('the $profile.name profile', (expected) => {
    const { profile } = expected;
    const info = field(profile.http['/api/info'], 'body', 'result');
    const switchResult = field(profile.http['/api/switch'], 'body', 'result');

    it('names its placeholders in each identity field', () => {
        expect(field(info, 'meta', 'server', 'host')).toBe(expected.host);
        expect(field(info, 'hw', 'platform', 'serial')).toBe(expected.serial);
        const ports = field(switchResult, 'model', 'ports');
        expect(Array.isArray(ports) ? ports.map((port) => field(port, 'name')) : ports).toEqual(
            expected.ports
        );
        for (const [at, edid] of edidsOf(profile)) {
            expect(field(edid, 'parsed', 'serial'), at).toBe(expected.edidSerial);
            expect(field(edid, 'parsed', 'monitor_serial'), at).toBe(expected.monitorSerial);
        }
    });

    it('holds the same identity in /api/info, /api/switch and their events', () => {
        expect(
            [
                field(info, 'node', 'host'),
                field(eventWith(profile, 'info', 'meta'), 'meta', 'server', 'host'),
                field(eventWith(profile, 'info', 'node'), 'node', 'host'),
            ].filter((host) => host !== expected.host)
        ).toEqual([]);
        expect(field(eventWith(profile, 'info', 'system'), 'system', 'platform', 'serial')).toBe(
            expected.serial
        );
        const event = eventWith(profile, 'switch', 'model');
        expect(
            isDeepStrictEqual(field(event, 'model', 'ports'), field(switchResult, 'model', 'ports'))
        ).toBe(true);
        expect(isDeepStrictEqual(field(event, 'edids'), field(switchResult, 'edids'))).toBe(true);
    });

    it('holds in each EDID the serials and name it parses to, with every block summing to zero', () => {
        const edids = edidsOf(profile);
        expect(edids.length).toBeGreaterThan(0);
        for (const [at, edid] of edids) {
            const data = field(edid, 'data');
            const bytes = Uint8Array.from(
                (typeof data === 'string' ? data : '').match(/../g) ?? [],
                (pair) => parseInt(pair, 16)
            );
            expect(bytes.length % 128, at).toBe(0);
            expect(bytes.length, at).toBeGreaterThan(0);
            const view = new DataView(bytes.buffer);
            expect(view.getUint32(12, true), at).toBe(field(edid, 'parsed', 'serial'));
            expect(descriptorText(bytes, 0xff), at).toBe(field(edid, 'parsed', 'monitor_serial'));
            expect(descriptorText(bytes, 0xfc), at).toBe(field(edid, 'parsed', 'monitor_name'));
            for (let block = 0; block < bytes.length; block += 128)
                expect(
                    bytes.subarray(block, block + 128).reduce((sum, byte) => sum + byte, 0) % 256,
                    `${at} block ${block / 128}`
                ).toBe(0);
        }
    });
});

/** Whether an IPv4 address sits in a documentation range or loopback. */
const isSafeIPv4 = (address: string): boolean =>
    /^(?:192\.0\.2|198\.51\.100|203\.0\.113)\.\d+$|^127\./.test(address);

/** What looks like a network address or a MAC address in a text, by its kind. */
const addressesIn = (text: string): string[] => [
    ...[...text.matchAll(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g)]
        .map(([match]) => match)
        .filter((match) => isIPv4(match) && !isSafeIPv4(match))
        .map(() => 'an IPv4 address'),
    ...[...text.matchAll(/(?<![\w:])[\da-f]{0,4}(?::[\da-f]{0,4}){2,7}(?![\w:])/gi)]
        .map(([match]) => match)
        .filter((match) => isIPv6(match) && !/^2001:0?db8:/i.test(match))
        .map(() => 'an IPv6 address'),
    ...[
        ...text.matchAll(
            /(?<![\da-f])[\da-f]{2}([:-])[\da-f]{2}(?:\1[\da-f]{2}){4}(?![\da-f])|(?<![\da-f.])[\da-f]{4}\.[\da-f]{4}\.[\da-f]{4}(?![\da-f.])/gi
        ),
    ].map(() => 'a MAC address'),
];

/** Every key and string in a JSON value, each by its path. */
const textsOf = (value: unknown, path = '$'): [string, string][] => {
    if (typeof value === 'string') return [[path, value]];
    if (typeof value !== 'object' || value === null) return [];
    return Object.entries(value).flatMap(([key, child]): [string, string][] => [
        [`${path} key ${JSON.stringify(key)}`, key],
        ...textsOf(child, `${path}[${JSON.stringify(key)}]`),
    ]);
};

describe('the addresses in the profiles', () => {
    it.each([
        v2,
        v4plus,
        { name: 'v2-online', ...v2Online },
        { name: 'v4plus-online', ...v4plusOnline },
    ])('are none but documentation and loopback ones, in $name', (profile) => {
        expect(
            textsOf(profile).flatMap(([path, text]) =>
                addressesIn(text).map((kind) => `${kind} at ${path}`)
            )
        ).toEqual([]);
    });

    it.each([
        ['10.1.2.3', 'an IPv4 address'],
        ['172.16.4.5', 'an IPv4 address'],
        ['172.31.255.1', 'an IPv4 address'],
        ['192.168.1.20', 'an IPv4 address'],
        ['169.254.10.11', 'an IPv4 address'],
        ['fd12:3456:789a::1', 'an IPv6 address'],
        ['fe80::1ff:fe23:4567:890a', 'an IPv6 address'],
        ['3fff::1', 'an IPv6 address'],
        ['00:1a:2b:3c:4d:5e', 'a MAC address'],
        ['00-1A-2B-3C-4D-5E', 'a MAC address'],
        ['001a.2b3c.4d5e', 'a MAC address'],
    ])('find %s, as %s', (address, kind) => {
        expect(addressesIn(`listening on ${address}, port 80`)).toEqual([kind]);
    });

    it.each([
        '#1 SMP PREEMPT Thu Dec 24 06:49:16 UTC 2026',
        'host 192.0.2.10, 198.51.100.7 and 203.0.113.250',
        'loopback 127.0.0.1',
        'address 2001:db8::10',
        'version 6.12.123-1-rpi',
    ])('pass over %s', (text) => {
        expect(addressesIn(text)).toEqual([]);
    });
});

describe.each(SETTINGS)('the %s scenes', (_name, profile) => {
    it('never match one request from one state twice', () => {
        const keys = (profile.scenes ?? []).map(({ request, given }) =>
            JSON.stringify([sceneKey(request.method, request.path, request.query), given])
        );
        expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([]);
    });
});
