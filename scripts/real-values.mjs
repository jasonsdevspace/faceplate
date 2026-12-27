/**
 * The matcher behind the real-values test, which fails when a recorded answer holds one of the
 * test devices' real names, serials or addresses.
 *
 * The list of real values is kept outside the repository, so the matcher never repeats a value: a
 * finding names the file, where in it the value sits and the value's entry number in the list.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

const LIST = 'STAND_IN_REAL_VALUES';
const LIST_FILE = 'STAND_IN_REAL_VALUES_FILE';
const WHERE = `Set ${LIST} to the list, one value a line, or ${LIST_FILE} to a file outside the repository that holds it.`;

/**
 * The real path of a file, or an error that says where to set the list.
 *
 * @param {string} path
 */
const realPathOf = (path) => {
    try {
        return realpathSync(path);
    } catch {
        throw new Error(`${LIST_FILE} names a file that cannot be read. ${WHERE}`);
    }
};

/**
 * The list's text, from `STAND_IN_REAL_VALUES` or the file `STAND_IN_REAL_VALUES_FILE` names,
 * which has to sit outside the repository so it cannot be committed.
 *
 * @param {Readonly<Record<string, string | undefined>>} env
 * @param {string} repository the repository's top folder
 */
const listText = (env, repository) => {
    const inline = env[LIST];
    if (inline !== undefined && inline !== '') return inline;
    const file = env[LIST_FILE];
    if (file === undefined || file === '')
        throw new Error(`No list of real values is set. ${WHERE}`);
    const path = realPathOf(resolve(file));
    const fromTop = relative(realPathOf(repository), path);
    if (fromTop === '' || (!fromTop.startsWith('..') && !isAbsolute(fromTop)))
        throw new Error(`${LIST_FILE} names a file inside the repository. ${WHERE}`);
    return readFileSync(path, 'utf8');
};

/**
 * The real values, one a line, each trimmed. A blank entry is refused, since it would match
 * everything, and so is an empty or missing list.
 *
 * @param {Readonly<Record<string, string | undefined>>} env
 * @param {string} repository the repository's top folder
 * @returns {string[]}
 */
export const readRealValues = (env, repository) => {
    const entries = listText(env, repository)
        .replace(/\s+$/, '')
        .split(/\r?\n/)
        .map((entry) => entry.trim());
    if (entries.length === 1 && entries[0] === '')
        throw new Error(`The list of real values is empty. ${WHERE}`);
    const blank = entries.indexOf('');
    if (blank !== -1) throw new Error(`Entry ${blank + 1} of the list of real values is blank.`);
    return entries;
};

/** @param {string} value */
const asciiHexOf = (value) =>
    [...new TextEncoder().encode(value)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * A hex serial's bytes in little-endian order, as an EDID stores its serial, or null when the
 * value is not hex.
 *
 * @param {string} value
 */
const littleEndianOf = (value) => {
    const digits = /^(?:0x)?([0-9a-f]+)$/i.exec(value)?.[1];
    if (digits === undefined) return null;
    const even = digits.length % 2 === 0 ? digits : `0${digits}`;
    return (even.match(/../g) ?? []).reverse().join('').toLowerCase();
};

/**
 * The forms a value can take in a profile, in lower case. A plain or URL-encoded form counts only
 * where no letter or digit borders it, so a short value is not found inside a longer word. A hex
 * form counts anywhere, since it can sit inside a longer hex string such as an EDID.
 *
 * @param {string} value
 */
export const formsOf = (value) => {
    const encoded = encodeURIComponent(value);
    return {
        bounded: [
            ...new Set(
                [value, encoded, encoded.replace(/%20/g, '+')].map((form) => form.toLowerCase())
            ),
        ],
        anywhere: [asciiHexOf(value), littleEndianOf(value)].filter((form) => form !== null),
    };
};

/** @param {string | undefined} character */
const isLetterOrDigit = (character) => character !== undefined && /[\p{L}\p{N}]/u.test(character);

/**
 * Whether a text holds a value in any of its forms, without regard to case.
 *
 * @param {string} text
 * @param {string} value
 */
export const holds = (text, value) => {
    const haystack = text.toLowerCase();
    const { bounded, anywhere } = formsOf(value);
    if (anywhere.some((form) => haystack.includes(form))) return true;
    return bounded.some((form) => {
        for (let at = haystack.indexOf(form); at !== -1; at = haystack.indexOf(form, at + 1))
            if (!isLetterOrDigit(haystack[at - 1]) && !isLetterOrDigit(haystack[at + form.length]))
                return true;
        return false;
    });
};

/**
 * @typedef {object} Finding
 * @property {string} file
 * @property {string} path where in the file the value sits
 * @property {number} entry the value's line in the list, counted from 1
 */

/**
 * The findings in one text.
 *
 * @param {string} text
 * @param {readonly string[]} values
 * @param {string} file
 * @param {string} path
 * @returns {Finding[]}
 */
const findingsIn = (text, values, file, path) =>
    values.flatMap((value, at) => (holds(text, value) ? [{ file, path, entry: at + 1 }] : []));

/**
 * The findings in every key and string of a JSON value, each by its path. A key that holds a value
 * is named in a path by its place among its object's keys, since its name would repeat the value.
 *
 * @param {unknown} json
 * @param {readonly string[]} values
 * @param {string} file
 * @param {string} [path]
 * @returns {Finding[]}
 */
export const findingsInJson = (json, values, file, path = '$') => {
    if (typeof json === 'string') return findingsIn(json, values, file, path);
    if (typeof json !== 'object' || json === null) return [];
    return Object.entries(json).flatMap(([key, child], at) => {
        const keyFindings = findingsIn(key, values, file, `${path} key ${at + 1}`);
        const name = keyFindings.length > 0 ? `key ${at + 1}` : JSON.stringify(key);
        return [...keyFindings, ...findingsInJson(child, values, file, `${path}[${name}]`)];
    });
};

/**
 * The findings in a file's whole text, which holds its numbers and comments as well as its strings.
 *
 * @param {string} text
 * @param {readonly string[]} values
 * @param {string} file
 * @returns {Finding[]}
 */
export const findingsInFile = (text, values, file) =>
    findingsIn(text, values, file, 'its raw bytes');

/**
 * A finding as a line of a test's failure, which names the entry and never the value.
 *
 * @param {Finding} finding
 */
export const describeFinding = ({ file, path, entry }) =>
    `${file} ${path}: entry ${entry} of the list`;
