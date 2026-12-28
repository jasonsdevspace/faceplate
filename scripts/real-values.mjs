/**
 * The matcher behind the real-values test, which fails when a recorded answer holds one of the
 * test devices' real names, serials or addresses.
 *
 * It is a script of its own because no standard tool does this job. A secret scanner looks for
 * the shapes of keys and tokens, not for a private list, and a search such as grep finds a value
 * only as it is written, not URL-encoded, as ASCII hex or as an EDID's little-endian serial, and it
 * prints each line it finds. The list of real values is kept outside the repository, so the matcher
 * never repeats a value: a finding names the file, where in it the value sits and the value's
 * entry number in the list, and a key or a file whose name holds a value is named by its place.
 *
 * It uses only Node's own modules, so CI runs it with nothing installed. Run as a command with
 * commits, it checks every file under `src/stand-in/` each commit changes, as that commit holds it,
 * which the push hook does before a push.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** @param {string} hex */
const reversedBytes = (hex) =>
    ((hex.length % 2 === 0 ? hex : `0${hex}`).match(/../g) ?? []).reverse().join('').toLowerCase();

/**
 * A serial's bytes in little-endian order, as an EDID stores its serial: the value read as hex,
 * and an all-digit value read as the decimal number kvmd writes an EDID serial as.
 *
 * @param {string} value
 * @returns {string[]}
 */
const littleEndianOf = (value) => {
    const digits = /^(?:0x)?([0-9a-f]+)$/i.exec(value)?.[1];
    if (digits === undefined) return [];
    const asHex = reversedBytes(digits);
    return /^\d+$/.test(value) ? [asHex, reversedBytes(BigInt(value).toString(16))] : [asHex];
};

/** The shortest value given hex forms, so a short value cannot match a hex string by chance. */
const HEX_FROM = 8;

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
        anywhere:
            value.length < HEX_FROM
                ? []
                : [...new Set([asciiHexOf(value), ...littleEndianOf(value)])],
    };
};

/**
 * Whether a text holds any form of a value anywhere, bordered or not, which is the test for
 * whether a name may be printed.
 *
 * @param {string} text
 * @param {string} value
 */
export const mentions = (text, value) => {
    const haystack = text.toLowerCase();
    const { bounded, anywhere } = formsOf(value);
    return [...bounded, ...anywhere].some((form) => haystack.includes(form));
};

/**
 * A name as a failure may print it, or its place when it mentions any value.
 *
 * @param {string} name
 * @param {readonly string[]} values
 * @param {string} place
 */
const printable = (name, values, place) =>
    values.some((value) => mentions(name, value)) ? place : name;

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
 * The findings in every key and string of a JSON value, each by its path. A key or a file whose
 * name mentions a value is named by its place, since its name would repeat the value.
 *
 * @param {unknown} json
 * @param {readonly string[]} values
 * @param {string} file
 * @param {string} [path]
 * @returns {Finding[]}
 */
export const findingsInJson = (json, values, file, path = '$') => {
    const shown = printable(file, values, 'the file');
    if (typeof json === 'string') return findingsIn(json, values, shown, path);
    if (typeof json !== 'object' || json === null) return [];
    return Object.entries(json).flatMap(([key, child], at) => {
        const name = printable(JSON.stringify(key), values, `key ${at + 1}`);
        return [
            ...findingsIn(key, values, shown, `${path} key ${at + 1}`),
            ...findingsInJson(child, values, shown, `${path}[${name}]`),
        ];
    });
};

/**
 * The findings in files' whole texts, which hold their numbers and comments as well as their
 * strings. A file whose path mentions a value is named by its place among them.
 *
 * @param {Iterable<[string, string]>} files each file's path and text
 * @param {readonly string[]} values
 * @returns {Finding[]}
 */
export const findingsInFiles = (files, values) =>
    [...files].flatMap(([path, text], at) =>
        findingsIn(text, values, printable(path, values, `file ${at + 1}`), 'its raw bytes')
    );

/**
 * A finding as a line of a test's failure, which names the entry and never the value.
 *
 * @param {Finding} finding
 */
export const describeFinding = ({ file, path, entry }) =>
    `${file} ${path}: entry ${entry} of the list`;

/** The folder whose files the commit check reads. */
const STAND_IN = 'src/stand-in/';

/**
 * Runs git in a repository. A git hook sets variables such as GIT_DIR that point git at a
 * repository by themselves, so they are left out and git finds the repository from the folder.
 *
 * @param {string} repository
 * @param {string[]} args
 */
const git = (repository, args) =>
    execFileSync('git', args, {
        cwd: repository,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        env: Object.fromEntries(
            Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
        ),
    });

/**
 * The findings in every file under `src/stand-in/` that each commit adds or changes, as that commit
 * holds it, so a value added in one commit and taken out in the next is still found.
 *
 * @param {readonly string[]} commits
 * @param {readonly string[]} values
 * @param {string} repository the repository's top folder
 * @returns {Finding[]}
 */
export const findingsInCommits = (commits, values, repository) =>
    commits.flatMap((commit, at) =>
        findingsInFiles(
            git(repository, [
                'diff-tree',
                '--no-commit-id',
                '--name-only',
                '-r',
                '-z',
                '--root',
                '--diff-filter=d',
                commit,
                '--',
                STAND_IN,
            ])
                .split('\0')
                .filter((path) => path !== '')
                .map((path) => [
                    `${commit}:${path}`,
                    git(repository, ['show', `${commit}:${path}`]),
                ]),
            values
        ).map((finding) => ({
            ...finding,
            file: finding.file.startsWith(`${commit}:`)
                ? finding.file
                : `commit ${at + 1}, ${finding.file}`,
        }))
    );

if (import.meta.main) {
    const repository = git(dirname(fileURLToPath(import.meta.url)), [
        'rev-parse',
        '--show-toplevel',
    ]).trim();
    try {
        const failures = findingsInCommits(
            process.argv.slice(2),
            readRealValues(process.env, repository),
            repository
        ).map(describeFinding);
        for (const failure of failures) console.error(failure);
        if (failures.length > 0) process.exit(1);
        console.log('No real value is in the commits.');
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    }
}
