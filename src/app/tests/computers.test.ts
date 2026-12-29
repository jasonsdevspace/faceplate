import { describe, expect, it } from 'vitest';

import v2 from '../../stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../../stand-in/profiles/v4plus.json' with { type: 'json' };
import { field } from '../kvmd.ts';
import { isFields } from '../live.ts';
import { portCount } from '../port-count.ts';
import { titleOf, wordsOf } from '../ports.ts';
import { screenAt } from '../screens.ts';

/*
 * What the Computers screen says of each port, from the Switch's state, and how many ports it
 * shows, in Node.
 */

const switchOf = (profile: { readonly http: Record<string, { readonly body: unknown }> }) => {
    const whole = field(profile.http['/api/switch']?.body, 'result');
    return isFields(whole) ? whole : {};
};

/** A Switch of four ports with the names, links and lights given, and anything else left out. */
const sw = (fields: Record<string, unknown>) => ({
    model: { ports: [{ name: 'Desk' }, { name: '' }, { name: '   ' }, {}] },
    ...fields,
});

describe('a port’s words', () => {
    it.each([
        [
            'a named port with both links and the power light on',
            sw({
                video: { links: [true] },
                usb: { links: [true] },
                atx: { leds: { power: [true], hdd: [false] } },
            }),
            0,
            false,
            'Port 1. Video connected, USB connected. Power light on, drive light off.',
        ],
        [
            'an unnamed port with neither link',
            sw({
                video: { links: [true, false] },
                usb: { links: [true, false] },
                atx: { leds: { power: [true, false], hdd: [false, false] } },
            }),
            1,
            false,
            'No video connection, no USB connection. Power light off, drive light off.',
        ],
        [
            'a port whose fields kvmd left out',
            sw({}),
            2,
            undefined,
            'Video connection not known, USB connection not known. Power light not known, drive light not known.',
        ],
        [
            'a drive light the screen holds on',
            sw({ atx: { leds: { power: [], hdd: [] } } }),
            3,
            true,
            'Video connection not known, USB connection not known. Power light not known, drive light on.',
        ],
    ])('%s', (_name, state, port, drive, words) => {
        expect(wordsOf(state, port, drive)).toBe(words);
    });

    it.each([
        [0, 'Desk', true],
        [1, 'Port 2', false],
        [2, 'Port 3', false],
        [3, 'Port 4', false],
    ])('port %i is titled %j', (port, text, own) => {
        expect(titleOf(sw({}), port)).toEqual({ text, own });
    });
});

describe('the ports the screen shows', () => {
    it.each([
        ['the V4 Plus', switchOf(v4plus), 4],
        ['the V2', switchOf(v2), 0],
    ])('are every port %s reports', (_name, whole, count) => {
        expect(portCount({ switch: whole })).toBe(count);
    });

    it.each([
        ['before the Switch’s whole state', {}],
        ['from a change alone', { switch: { summary: { active_port: 1 } } }],
    ])('are not known %s', (_name, state) => {
        expect(portCount(state)).toBeUndefined();
    });
});

describe('the screen an address opens', () => {
    it.each([
        ['/extras/faceplate/computers.html', 'computers'],
        // GitHub Pages and Vite's dev server serve the file without its extension too.
        ['/faceplate/computers', 'computers'],
        ['/faceplate/computers.html', 'computers'],
        ['/extras/faceplate/', 'overview'],
        ['/faceplate/index.html', 'overview'],
        ['/faceplate/computers/', 'overview'],
        ['/faceplate/my-computers', 'overview'],
    ])('%s opens the %s', (pathname, screen) => {
        expect(screenAt(pathname)).toBe(screen);
    });
});
