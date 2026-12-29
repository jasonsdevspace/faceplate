/**
 * The lowest kvmd Faceplate supports, and how a device's version is held to it.
 *
 * The floor is written once, in `kvmd-floor.txt` at the repository's root, as record 5 sets out, so
 * the page and the test that holds the README and the security policy to it read the same value.
 * Vite puts the file's text in the script at build time.
 */
import written from '../../kvmd-floor.txt?raw';

/** The lowest supported kvmd, as the file names it. */
export const FLOOR = written.trim();

/** A version that reads as numbers: digits, with a dot between each part. */
const NUMBERS = /^\d+(?:\.\d+)*$/;

/**
 * The parts of a version, each as its digits without leading zeros, or undefined for a version that
 * does not read as numbers.
 */
const partsOf = (version: string | undefined): string[] | undefined =>
    version !== undefined && NUMBERS.test(version)
        ? version.split('.').map((part) => part.replace(/^0+(?=.)/, ''))
        : undefined;

/**
 * Orders two parts by length and then digit by digit, so a part of any length compares as the
 * number it is.
 */
const compareParts = (a: string, b: string) =>
    a.length === b.length ? (a < b ? -1 : a > b ? 1 : 0) : a.length - b.length;

/**
 * Whether `version` is below `floor`, part by part as numbers, with a missing part read as zero, so
 * 4.99 is below 4.248 and 4.248.1 is not. A version that does not read as numbers, or none, is
 * never below, so the page shows no notice for it.
 */
export const isBelow = (version: string | undefined, floor: string = FLOOR): boolean => {
    const have = partsOf(version);
    const need = partsOf(floor);
    if (!have || !need) return false;
    for (let at = 0; at < Math.max(have.length, need.length); at += 1) {
        const order = compareParts(have[at] ?? '0', need[at] ?? '0');
        if (order !== 0) return order < 0;
    }
    return false;
};

/** The notice's title, for a device below the floor. */
export const OLD_TITLE = "This PiKVM's kvmd is older than Faceplate supports";

/** The notice's text, naming the device's version and the floor. */
export const oldText = (version: string, floor: string = FLOOR) =>
    `This PiKVM runs kvmd ${version}, and Faceplate supports kvmd ${floor} or newer. What this page shows might be missing or wrong. Update PiKVM OS to get a newer kvmd.`;

/**
 * What the status line says once a load the visitor asked for ends on a device below the floor,
 * in place of "Device loaded.", so a visitor whose focus is on the Device heading hears that
 * something below it needs care.
 */
export const LOADED_OLD = `Device loaded. Warning: ${OLD_TITLE}.`;
