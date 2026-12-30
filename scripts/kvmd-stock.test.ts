import { execFileSync } from 'node:child_process';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    symlinkSync,
    unlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_ROOT, fetchStock, readPin, stockWeb } from './kvmd-stock.mjs';

/*
 * The script against a kvmd of the test's own: a bare repository in a temporary folder, reached by
 * a file:// URL, with an earlier commit, a pinned commit with a tag of its own, a later commit that
 * changes a page, a version tag moved to the later one and a file outside web/. Every test that
 * fetches passes a cache root of its own, so none writes the real cache.
 */

const made: string[] = [];

afterEach(() => {
    vi.unstubAllEnvs();
    for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A new empty folder, removed after the test. */
const temporary = () => {
    const folder = mkdtempSync(join(tmpdir(), 'kvmd-stock-'));
    made.push(folder);
    return folder;
};

/**
 * git's environment with every GIT_ variable and the machine's config left out, so a run from a
 * hook never points the fixture's git at Faceplate's own repository.
 */
const plainEnv = () => ({
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
});

/** Runs git in a folder, with an identity and no signing for its commits. */
const gitIn = (folder: string, ...args: string[]) =>
    execFileSync(
        'git',
        [
            '-c',
            'user.name=Fixture',
            '-c',
            'user.email=fixture@example.com',
            '-c',
            'commit.gpgsign=false',
            '-C',
            folder,
            ...args,
        ],
        { encoding: 'utf8', env: plainEnv() }
    ).trim();

/** Runs git on a fetched folder's own data, never fetching an object it lacks. */
const gitOn = (folder: string, ...args: string[]) =>
    execFileSync('git', ['--no-lazy-fetch', `--git-dir=${join(folder, '.git')}`, ...args], {
        encoding: 'utf8',
        env: plainEnv(),
    }).trim();

/** Writes a file, with the folders above it. */
const write = (folder: string, path: string, text: string) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
};

/** Every file under a folder, by its path from there, with git's own data left out. */
const filesIn = (folder: string) =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory())
        .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
        .filter((path) => !path.startsWith('.git'))
        .sort();

const VERSION = '4.248';

/**
 * A kvmd of the test's own, with a link or a submodule under web/, or nothing there, at the pinned
 * commit when asked.
 */
const makeFixture = (odd?: 'symlink' | 'submodule' | 'empty') => {
    const folder = temporary();
    const work = join(folder, 'work');
    write(work, 'web/login/index.html', '<form>earlier</form>\n');
    write(work, 'PKGBUILD', `pkgname=kvmd\npkgver=${VERSION}\npkgrel=1\n`);
    gitIn(folder, 'init', '--quiet', '--template=', work);
    gitIn(work, 'add', '--all');
    gitIn(work, 'commit', '--quiet', '--message', 'Earlier');
    write(work, 'web/login/index.html', '<form>pinned</form>\n');
    write(work, 'web/kvm/index.html', '<main>console</main>\n');
    // kvmd's own ignore rules, which hide a file from git status unless it is asked for them.
    write(work, 'web/.gitignore', '*.local\n');
    write(work, 'kvmd/outside.py', 'print("outside")\n');
    if (odd === 'symlink') symlinkSync('../kvmd/outside.py', join(work, 'web/outside.py'));
    if (odd === 'empty') rmSync(join(work, 'web'), { recursive: true });
    gitIn(work, 'add', '--all');
    if (odd === 'submodule')
        gitIn(work, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},web/vendor`);
    gitIn(work, 'commit', '--quiet', '--message', 'Pinned');
    const pinned = gitIn(work, 'rev-parse', 'HEAD');
    const outside = gitIn(work, 'rev-parse', 'HEAD:kvmd/outside.py');
    gitIn(work, 'tag', `v${VERSION}`);
    gitIn(work, 'tag', 'v4.247');
    write(work, 'web/login/index.html', '<form>later</form>\n');
    gitIn(work, 'add', '--all');
    gitIn(work, 'commit', '--quiet', '--message', 'Later');
    const later = gitIn(work, 'rev-parse', 'HEAD');
    gitIn(work, 'tag', '--force', `v${VERSION}`);
    const bare = join(folder, 'kvmd.git');
    gitIn(folder, 'clone', '--quiet', '--bare', work, bare);
    // The blobless fetch is the one tested, so the fixture serves it as GitHub does.
    gitIn(bare, 'config', 'uploadpack.allowFilter', 'true');
    return { folder, repository: pathToFileURL(bare).href, pinned, later, outside };
};

describe("fetching kvmd's stock pages", () => {
    it('fetches the pinned commit, not the branch tip or the moved tag, with only web/ and PKGBUILD', async () => {
        const fixture = makeFixture();
        const root = temporary();
        const { folder, fetched } = await fetchStock({
            root,
            repository: fixture.repository,
            version: VERSION,
            commit: fixture.pinned,
        });
        expect(fetched).toBe(true);
        expect(folder).toBe(join(root, fixture.pinned));
        expect(readdirSync(root)).toEqual([fixture.pinned]);
        expect(filesIn(folder)).toEqual([
            'PKGBUILD',
            'web/.gitignore',
            'web/kvm/index.html',
            'web/login/index.html',
        ]);
        expect(readFileSync(join(folder, 'web/login/index.html'), 'utf8')).toBe(
            '<form>pinned</form>\n'
        );
        expect(gitOn(folder, 'rev-parse', 'HEAD')).toBe(fixture.pinned);
        expect(() => gitOn(folder, 'cat-file', '-e', fixture.later)).toThrow();
        expect(
            gitOn(folder, 'rev-list', '--objects', '--missing=print', fixture.pinned).split('\n')
        ).toContain(`?${fixture.outside}`);
    });

    it('fetches the pinned commit with none of its history', async () => {
        const fixture = makeFixture();
        const { folder } = await fetchStock({
            root: temporary(),
            repository: fixture.repository,
            version: VERSION,
            commit: fixture.pinned,
        });
        expect(gitOn(folder, 'rev-parse', '--is-shallow-repository')).toBe('true');
        expect(() => gitOn(folder, 'cat-file', '-e', `${fixture.pinned}^`)).toThrow();
    });

    it('fetches no tag, not even one on the pinned commit', async () => {
        const fixture = makeFixture();
        const { folder } = await fetchStock({
            root: temporary(),
            repository: fixture.repository,
            version: VERSION,
            commit: fixture.pinned,
        });
        expect(gitIn(join(fixture.folder, 'kvmd.git'), 'tag', '--points-at', fixture.pinned)).toBe(
            'v4.247'
        );
        expect(gitOn(folder, 'tag', '--list')).toBe('');
    });

    it('leaves the repository a hook names untouched when GIT_DIR, GIT_WORK_TREE and GIT_INDEX_FILE are set', async () => {
        const fixture = makeFixture();
        const decoy = temporary();
        gitIn(decoy, 'init', '--quiet', '--template=');
        write(decoy, 'staged.txt', 'staged\n');
        gitIn(decoy, 'add', 'staged.txt');
        const index = readFileSync(join(decoy, '.git/index'));
        vi.stubEnv('GIT_DIR', join(decoy, '.git'));
        vi.stubEnv('GIT_WORK_TREE', decoy);
        vi.stubEnv('GIT_INDEX_FILE', join(decoy, '.git/index'));
        const { folder } = await fetchStock({
            root: temporary(),
            repository: fixture.repository,
            version: VERSION,
            commit: fixture.pinned,
        });
        expect(readFileSync(join(decoy, '.git/index')).equals(index)).toBe(true);
        expect(existsSync(join(folder, '.git/index'))).toBe(true);
    });

    it('reuses a whole folder at the commit with no network', async () => {
        const fixture = makeFixture();
        const root = temporary();
        const pin = {
            root,
            repository: fixture.repository,
            version: VERSION,
            commit: fixture.pinned,
        };
        await fetchStock(pin);
        rmSync(fixture.folder, { recursive: true });
        expect(await fetchStock(pin)).toEqual({
            folder: join(root, fixture.pinned),
            fetched: false,
        });
        expect(readFileSync(join(root, fixture.pinned, 'web/login/index.html'), 'utf8')).toBe(
            '<form>pinned</form>\n'
        );
    });

    it.each([
        [
            'a page changed',
            (folder: string) => {
                writeFileSync(join(folder, 'web/login/index.html'), '<form>changed</form>\n');
            },
        ],
        [
            'a page added',
            (folder: string) => {
                writeFileSync(join(folder, 'web/added.html'), '<p>added</p>\n');
            },
        ],
        [
            'a page removed',
            (folder: string) => {
                unlinkSync(join(folder, 'web/kvm/index.html'));
            },
        ],
        [
            "a file kvmd's ignore rules hide",
            (folder: string) => {
                writeFileSync(join(folder, 'web/added.local'), 'hidden\n');
            },
        ],
    ])('refuses a folder at the commit with %s, naming the folder', async (_, change) => {
        const fixture = makeFixture();
        const root = temporary();
        const pin = {
            root,
            repository: fixture.repository,
            version: VERSION,
            commit: fixture.pinned,
        };
        const { folder } = await fetchStock(pin);
        change(folder);
        await expect(fetchStock(pin)).rejects.toThrow(`${folder} holds changes`);
    });

    it('refuses a folder with no HEAD, naming the folder', async () => {
        const fixture = makeFixture();
        const root = temporary();
        const folder = join(root, fixture.pinned);
        write(folder, 'web/login/index.html', '<form>pinned</form>\n');
        await expect(
            fetchStock({
                root,
                repository: fixture.repository,
                version: VERSION,
                commit: fixture.pinned,
            })
        ).rejects.toThrow(`${folder} has no HEAD`);
    });

    it("refuses a folder at the pinned commit's path whose HEAD is another commit", async () => {
        const fixture = makeFixture();
        const root = temporary();
        const { folder: later } = await fetchStock({
            root,
            repository: fixture.repository,
            version: VERSION,
            commit: fixture.later,
        });
        const folder = join(root, fixture.pinned);
        renameSync(later, folder);
        await expect(
            fetchStock({
                root,
                repository: fixture.repository,
                version: VERSION,
                commit: fixture.pinned,
            })
        ).rejects.toThrow(`${folder} is at ${fixture.later}, not ${fixture.pinned}`);
    });

    it('fails naming the repository and kvmd-stock.json when the remote has no such commit, and leaves no folder', async () => {
        const fixture = makeFixture();
        const root = temporary();
        const fetching = fetchStock({
            root,
            repository: fixture.repository,
            version: VERSION,
            commit: 'f'.repeat(40),
        });
        await expect(fetching).rejects.toThrow(
            `${fixture.repository} has no commit ${'f'.repeat(40)}, which kvmd-stock.json names`
        );
        expect(readdirSync(root)).toEqual([]);
    });

    it('fails naming the repository when the remote cannot be reached, and leaves no folder', async () => {
        const fixture = makeFixture();
        const root = temporary();
        const repository = pathToFileURL(join(fixture.folder, 'missing.git')).href;
        await expect(
            fetchStock({ root, repository, version: VERSION, commit: fixture.pinned })
        ).rejects.toThrow(`Could not reach ${repository}`);
        expect(readdirSync(root)).toEqual([]);
    });

    // A pin that moves its version and keeps its old commit.
    it('refuses a commit whose PKGBUILD names another version, naming both, and leaves no folder', async () => {
        const fixture = makeFixture();
        const root = temporary();
        await expect(
            fetchStock({
                root,
                repository: fixture.repository,
                version: '4.249',
                commit: fixture.pinned,
            })
        ).rejects.toThrow(
            `PKGBUILD at ${fixture.pinned} names kvmd 4.248, and kvmd-stock.json names 4.249`
        );
        expect(readdirSync(root)).toEqual([]);
    });

    it.each([
        ['symlink', 'web/outside.py'],
        ['submodule', 'web/vendor'],
    ] as const)(
        'refuses a %s under web/, naming its path, and leaves no folder',
        async (odd, path) => {
            const fixture = makeFixture(odd);
            const root = temporary();
            await expect(
                fetchStock({
                    root,
                    repository: fixture.repository,
                    version: VERSION,
                    commit: fixture.pinned,
                })
            ).rejects.toThrow(`has a ${odd}, ${path}`);
            expect(readdirSync(root)).toEqual([]);
        }
    );

    it('refuses a commit with nothing under web/, naming the commit, and leaves no folder', async () => {
        const fixture = makeFixture('empty');
        const root = temporary();
        await expect(
            fetchStock({
                root,
                repository: fixture.repository,
                version: VERSION,
                commit: fixture.pinned,
            })
        ).rejects.toThrow(`${fixture.repository} at ${fixture.pinned} has nothing under web/`);
        expect(readdirSync(root)).toEqual([]);
    });

    it.each(['core.hooksPath', 'init.templateDir'])(
        "runs no hook that the machine's own config names by %s",
        async (setting) => {
            const fixture = makeFixture();
            const home = temporary();
            const marker = join(home, 'ran');
            // The same hooks in a folder of their own and in a template's hooks folder.
            for (const hooks of [join(home, 'hooks'), join(home, 'template/hooks')])
                for (const hook of [
                    'post-checkout',
                    'reference-transaction',
                    'post-index-change',
                ]) {
                    write(hooks, hook, `#!/bin/sh\necho ${hook} >> '${marker}'\n`);
                    chmodSync(join(hooks, hook), 0o755);
                }
            const value =
                setting === 'core.hooksPath' ? join(home, 'hooks') : join(home, 'template');
            const [section, key] = setting.split('.');
            write(home, '.gitconfig', `[${section ?? ''}]\n\t${key ?? ''} = ${value}\n`);
            vi.stubEnv('HOME', home);
            vi.stubEnv('XDG_CONFIG_HOME', join(home, '.config'));

            // The hooks run for a plain git under that home, so the test can tell when they would.
            const plain = Object.fromEntries(
                Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
            );
            const control = join(home, 'control');
            execFileSync('git', ['init', '--quiet', control], { env: plain });
            execFileSync(
                'git',
                [
                    '-C',
                    control,
                    '-c',
                    'user.name=Fixture',
                    '-c',
                    'user.email=fixture@example.com',
                    '-c',
                    'commit.gpgsign=false',
                    'commit',
                    '--quiet',
                    '--allow-empty',
                    '--message',
                    'Control',
                ],
                { env: plain }
            );
            expect(readFileSync(marker, 'utf8')).toContain('reference-transaction');
            rmSync(marker);

            const root = temporary();
            await fetchStock({
                root,
                repository: fixture.repository,
                version: VERSION,
                commit: fixture.pinned,
            });
            expect(existsSync(join(root, fixture.pinned, 'web/login/index.html'))).toBe(true);
            expect(existsSync(marker)).toBe(false);
        }
    );
});

describe("the stock pages' folder", () => {
    const COMMIT = 'a'.repeat(40);

    it("is the pinned commit's web/ when it is there", () => {
        const root = temporary();
        mkdirSync(join(root, COMMIT, 'web'), { recursive: true });
        expect(stockWeb(root, COMMIT)).toBe(join(root, COMMIT, 'web'));
    });

    it.each([
        ['missing', () => undefined],
        [
            "another commit's alone",
            (root: string) => {
                mkdirSync(join(root, 'b'.repeat(40), 'web'), { recursive: true });
            },
        ],
    ])('fails naming npm run kvmd-stock when the folder is %s', (_, setUp) => {
        const root = temporary();
        setUp(root);
        expect(() => stockWeb(root, COMMIT)).toThrow(
            `Run npm run kvmd-stock, which needs the network once after each install.`
        );
    });

    it('is fetched at the pin into the real cache, with the login and console pages', () => {
        const { commit } = readPin();
        const web = stockWeb();
        expect(web).toBe(join(DEFAULT_ROOT, commit, 'web'));
        expect(gitOn(dirname(web), 'rev-parse', 'HEAD')).toBe(commit);
        for (const page of ['login/index.html', 'kvm/index.html'])
            expect(existsSync(join(web, page)), page).toBe(true);
    });

    it('sits where git ignores everything under it', () => {
        const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
            cwd: import.meta.dirname,
            encoding: 'utf8',
            env: plainEnv(),
        }).trim();
        const under = relative(top, join(DEFAULT_ROOT, readPin().commit, 'web/login/index.html'));
        expect(under.startsWith('node_modules/')).toBe(true);
        expect(() =>
            execFileSync('git', ['check-ignore', '--quiet', under], { cwd: top, env: plainEnv() })
        ).not.toThrow();
    });
});
