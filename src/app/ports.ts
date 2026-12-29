/**
 * What the Computers screen shows of each port on the Switch, read from the store in words. The
 * Switch reports each port's links and lights as arrays of one value a port, and a value kvmd left
 * out reads as not known. Only the Computers chunk reads it, so none of it is in the entry.
 */
import { field } from './kvmd.ts';

const flag = (value: unknown): boolean | undefined =>
    typeof value === 'boolean' ? value : undefined;

/** One port's entry in one of the Switch's arrays of a value a port. */
export const portFlag = (state: unknown, port: number, ...path: string[]): boolean | undefined => {
    const list = field(state, ...path);
    return Array.isArray(list) ? flag(list[port]) : undefined;
};

/** The port's name as its owner set it, or "Port" and its number on the Switch. */
export const titleOf = (state: unknown, port: number): { text: string; own: boolean } => {
    const ports = field(state, 'model', 'ports');
    const name = Array.isArray(ports) ? field(ports[port], 'name') : undefined;
    return typeof name === 'string' && name.trim() !== ''
        ? { text: name, own: true }
        : { text: `Port ${port + 1}`, own: false };
};

const connection = (what: string, on: boolean | undefined) =>
    on === undefined
        ? `${what} connection not known`
        : on
          ? `${what} connected`
          : `no ${what} connection`;

const light = (what: string, on: boolean | undefined) =>
    on === undefined ? `${what} light not known` : `${what} light ${on ? 'on' : 'off'}`;

const sentence = (words: string) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;

/**
 * A port's state in words: its number for a named port, its video and USB connections, and its
 * power and drive lights. `drive` is the drive light as the screen holds it.
 */
export const wordsOf = (state: unknown, port: number, drive: boolean | undefined): string =>
    [
        ...(titleOf(state, port).own ? [`Port ${port + 1}.`] : []),
        sentence(
            `${connection('video', portFlag(state, port, 'video', 'links'))}, ${connection('USB', portFlag(state, port, 'usb', 'links'))}`
        ),
        sentence(
            `${light('power', portFlag(state, port, 'atx', 'leds', 'power'))}, ${light('drive', drive)}`
        ),
    ].join(' ');
