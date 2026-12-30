/**
 * kvmd's own web folder at the commit `kvmd-stock.json` pins, for the tests that read kvmd's pages.
 *
 * Nothing from kvmd is committed, since its web folder is GPL-3.0, so it is fetched into a cache
 * under the ignored `node_modules`. Only `web/` and `PKGBUILD` are checked out, from that one
 * commit, and the folder is moved into place only once it is whole and checked, so a folder at the
 * commit's path is always the pinned one. A version's tag can be moved upstream, so the commit is
 * what is fetched and checked, never the tag.
 *
 * Run as `npm run kvmd-stock`. `fetchStock` takes the cache root and the pin, and only that run
 * passes the real ones, so no test writes the real cache.
 */
import { execFile } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The file that pins kvmd's repository, version and commit, by its path from the top. */
export const PIN_FILE = 'kvmd-stock.json';

/** Where the fetched folders sit, one for each commit, under the repository's `node_modules`. */
export const DEFAULT_ROOT = fileURLToPath(
    new URL('../node_modules/.cache/kvmd-stock', import.meta.url)
);

/** The command that fetches the folder, which every refusal names. */
const COMMAND = 'npm run kvmd-stock';

/**
 * The pin in `kvmd-stock.json`.
 *
 * @returns {{ repository: string, version: string, commit: string }}
 */
export const readPin = () => {
    /** @type {unknown} */
    const parsed = JSON.parse(readFileSync(new URL(`../${PIN_FILE}`, import.meta.url), 'utf8'));
    if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'repository' in parsed &&
        typeof parsed.repository === 'string' &&
        'version' in parsed &&
        typeof parsed.version === 'string' &&
        'commit' in parsed &&
        typeof parsed.commit === 'string'
    )
        return { repository: parsed.repository, version: parsed.version, commit: parsed.commit };
    throw new Error(`${PIN_FILE} does not name a repository, a version and a commit`);
};

/**
 * Settings given to every git call, which win over any config file. No hook or file system
 * monitor runs, a remote is reached only over https or a local path, and every object fetched is
 * checked.
 */
const SETTINGS = [
    'core.hooksPath=/dev/null',
    'core.fsmonitor=false',
    'protocol.allow=never',
    'protocol.https.allow=always',
    'protocol.file.allow=always',
    'transfer.fsckObjects=true',
];

/**
 * The environment git runs in. A git hook sets variables such as GIT_DIR that point git at a
 * repository by themselves, so every GIT_ variable is left out, and git stops looking for a
 * repository at the cache root, so a run from a hook never reaches Faceplate's own. The machine's
 * own config is read neither from the home folder nor from the system, so none of its hooks or
 * helpers run, and a remote that asks for a password fails at once rather than waiting.
 *
 * @param {string} root
 */
const envFor = (root) => ({
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
    GIT_CEILING_DIRECTORIES: root,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
});

/**
 * Runs git on one folder of the cache and gives what it prints. The folder's git data and work
 * tree are named on every call, so git never finds a repository by searching up from it.
 *
 * @param {string} root the cache root
 * @param {string} folder the folder git works in
 * @param {readonly string[]} args
 */
const git = async (root, folder, args) => {
    const { stdout } = await run(
        'git',
        [
            ...SETTINGS.flatMap((setting) => ['-c', setting]),
            `--git-dir=${join(folder, '.git')}`,
            `--work-tree=${folder}`,
            ...args,
        ],
        { cwd: folder, env: envFor(root), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
    );
    return stdout;
};

/**
 * What git wrote to its error stream, for a message.
 *
 * @param {unknown} error
 */
const stderrOf = (error) =>
    typeof error === 'object' &&
    error !== null &&
    'stderr' in error &&
    typeof error.stderr === 'string'
        ? error.stderr.trim()
        : String(error);

/**
 * The error for a folder at the commit's path that is not the whole pinned folder. It names the
 * folder to delete, since the script never writes over a folder it did not just check.
 *
 * @param {string} folder
 * @param {string} reason
 */
const refusal = (folder, reason) =>
    new Error(`${folder} ${reason}. Delete that folder and run ${COMMAND} again.`);

/**
 * The commit a folder's HEAD names, or nothing when it has none.
 *
 * @param {string} root
 * @param {string} folder
 */
const headOf = (root, folder) =>
    git(root, folder, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']).then(
        (head) => head.trim(),
        () => undefined
    );

/**
 * Reuses a folder already at the commit's path, with no network, when its HEAD is the commit and
 * nothing in it has changed, and refuses it otherwise.
 *
 * @param {string} root
 * @param {string} folder
 * @param {string} commit
 */
const reuse = async (root, folder, commit) => {
    const head = await headOf(root, folder);
    if (head === undefined) throw refusal(folder, 'has no HEAD');
    if (head !== commit) throw refusal(folder, `is at ${head}, not ${commit}`);
    // A file kvmd's own ignore rules hide is still a change to the folder the tests read.
    const changed = await git(root, folder, ['status', '--porcelain', '--ignored']);
    if (changed !== '') throw refusal(folder, `holds changes:\n${changed.trimEnd()}\n`);
};

/**
 * Fetches the commit alone into an empty folder, shallow and with no file's contents until the
 * checkout asks for them, and checks out `web/` and `PKGBUILD`.
 *
 * @param {string} root
 * @param {string} folder
 * @param {{ repository: string, version: string, commit: string }} pin
 */
const fetchInto = async (root, folder, { repository, version, commit }) => {
    await git(root, folder, ['init', '--quiet', '--template=']);
    await git(root, folder, ['remote', 'add', 'origin', repository]);
    try {
        await git(root, folder, [
            'fetch',
            '--quiet',
            '--depth=1',
            '--filter=blob:none',
            '--no-tags',
            'origin',
            commit,
        ]);
    } catch (error) {
        // What git prints for a missing commit differs from one server to the next, so the remote
        // is asked for its refs to tell a missing commit from a remote that cannot be reached.
        const reached = await git(root, folder, ['ls-remote', 'origin', 'HEAD']).then(
            () => true,
            () => false
        );
        throw new Error(
            reached
                ? `${repository} has no commit ${commit}, which ${PIN_FILE} names. Check the pin.\n${stderrOf(error)}`
                : `Could not reach ${repository}. ${COMMAND} needs the network once after each install.\n${stderrOf(error)}`,
            { cause: error }
        );
    }

    // Read from the commit's own tree before anything is checked out, so a link under web/ never
    // lands on disk and the tests never read through one out of the folder.
    const entries = (
        await git(root, folder, ['ls-tree', '-r', '-z', '--full-tree', commit, '--', 'web/'])
    )
        .split('\0')
        .filter((entry) => entry !== '');
    if (entries.length === 0) throw new Error(`${repository} at ${commit} has nothing under web/`);
    for (const entry of entries) {
        const [mode = '', path = ''] = entry.split(/ \S+ \S+\t/);
        if (mode === '120000') throw new Error(`${repository} at ${commit} has a symlink, ${path}`);
        if (mode === '160000')
            throw new Error(`${repository} at ${commit} has a submodule, ${path}`);
    }

    await git(root, folder, ['sparse-checkout', 'set', '--no-cone', '/web/', '/PKGBUILD']);
    await git(root, folder, ['checkout', '--quiet', '--detach', commit]);

    const head = await headOf(root, folder);
    if (head !== commit) throw new Error(`${repository} gave ${head ?? 'no commit'} for ${commit}`);

    // Read from the commit, not the disk, so a PKGBUILD that is a link is read as its own text.
    const pkgbuild = await git(root, folder, ['cat-file', 'blob', `${commit}:PKGBUILD`]);
    const named = /^pkgver=["']?([^"'\s]+)["']?\s*$/m.exec(pkgbuild)?.[1];
    if (named !== version)
        throw new Error(
            `PKGBUILD at ${commit} names kvmd ${named ?? 'no version'}, and ${PIN_FILE} names ${version}`
        );
};

/**
 * The pinned folder at `ROOT/COMMIT/`, fetched when it is not there and reused when it is whole.
 * A fetch lands in a folder of its own beside it, moved into place only once every check passes,
 * and removed when one fails.
 *
 * @param {{ root: string, repository: string, version: string, commit: string }} pin
 * @returns {Promise<{ folder: string, fetched: boolean }>}
 */
export const fetchStock = async ({ root, repository, version, commit }) => {
    // The commit becomes a folder's name and an argument to git, so it is held to a full one first.
    if (!/^[0-9a-f]{40}$/.test(commit))
        throw new Error(`${PIN_FILE} names ${commit}, which is not a full commit`);
    const folder = join(root, commit);
    const there = await lstat(folder).then(
        () => true,
        /** @param {unknown} error */
        (error) => {
            if (
                typeof error === 'object' &&
                error !== null &&
                'code' in error &&
                error.code === 'ENOENT'
            )
                return false;
            throw error;
        }
    );
    if (there) {
        await reuse(root, folder, commit);
        return { folder, fetched: false };
    }
    await mkdir(root, { recursive: true });
    const partial = await mkdtemp(join(root, `${commit}.partial-`));
    try {
        await fetchInto(root, partial, { repository, version, commit });
        await rename(partial, folder);
    } catch (error) {
        await rm(partial, { recursive: true, force: true });
        throw error;
    }
    return { folder, fetched: true };
};

/**
 * The pinned folder's `web/`, for a test to read, or an error naming the command that fetches it.
 *
 * @param {string} [root] the cache root
 * @param {string} [commit] the pinned commit
 */
export const stockWeb = (root = DEFAULT_ROOT, commit = readPin().commit) => {
    const web = join(root, commit, 'web');
    if (statSync(web, { throwIfNoEntry: false })?.isDirectory() !== true)
        throw new Error(
            `kvmd's stock web folder is not at ${web}. Run ${COMMAND}, which needs the network once after each install.`
        );
    return web;
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const pin = readPin();
        const { folder, fetched } = await fetchStock({ root: DEFAULT_ROOT, ...pin });
        console.log(`${fetched ? 'Fetched' : 'Reused'} kvmd ${pin.version} at ${folder}`);
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    }
}
