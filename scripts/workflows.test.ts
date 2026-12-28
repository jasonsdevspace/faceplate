// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { repositoryFiles } from './repository.mjs';

/*
 * What the workflows promise that only reading them can hold: every action pinned to the commit
 * it was reviewed at, no checkout that leaves the token in the repository, read access to the
 * repository by default, and the pull request's title and body checked by the shared workflow,
 * called pinned to a commit and handed no secret.
 */

/** Every workflow file git holds or would add, by its path. */
const workflows = repositoryFiles(import.meta.url, (path) =>
    /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)
);

/** The steps of a workflow, each as its text from its dash to the next step or job. */
const stepsOf = (text: string): string[] =>
    text
        .split(/\n(?= *- (?:name|uses|run):)/)
        .filter((step) => /^ *- (?:name|uses|run):/.test(step));

describe('the workflows', () => {
    it('are found', () => {
        expect([...workflows.keys()].sort()).toEqual([
            '.github/workflows/ci.yml',
            '.github/workflows/message.yml',
        ]);
    });

    it('grant only read access to the repository by default, in every workflow', () => {
        expect(
            [...workflows]
                .filter(
                    ([, text]) => !/^permissions:\n {4}contents: read\n(?! {4}[\w-]+:)/m.test(text)
                )
                .map(([path]) => path)
        ).toEqual([]);
    });

    it('pin every action to a full commit, in every workflow', () => {
        const unpinned = [...workflows].flatMap(([path, text]) =>
            [...text.matchAll(/^\s+(?:- )?uses: (\S+)/gm)]
                .map((match) => match[1] ?? '')
                .filter((use) => !use.startsWith('./') && !/@[0-9a-f]{40}$/.test(use))
                .map((use) => `${path} ${use}`)
        );
        expect(unpinned).toEqual([]);
        for (const [path, text] of workflows) expect(text, path).toMatch(/uses: \S+@[0-9a-f]{40}/);
    });

    it('check out without keeping the token in the repository, in every workflow', () => {
        const keeping = [...workflows].flatMap(([path, text]) =>
            stepsOf(text)
                .filter((step) => /uses: actions\/checkout@/.test(step))
                .filter((step) => !/^\s+persist-credentials: false$/m.test(step))
                .map(() => path)
        );
        expect(keeping).toEqual([]);
        // A workflow whose jobs only call another workflow runs no steps of its own.
        for (const [path, text] of workflows)
            if (/^ {8}steps:/m.test(text)) expect(text, path).toMatch(/uses: actions\/checkout@/);
    });
});

/** How far a line is indented. */
const indentOf = (line: string): number => line.length - line.trimStart().length;

/** Where a step key sits: its indent, and two more past a dash that opens the step. */
const keyIndentOf = (line: string): number => indentOf(line) + (/^\s*- /.test(line) ? 2 : 0);

/** The lines after `start` that sit deeper than `base`, blank lines among them. */
const linesUnder = (lines: readonly string[], start: number, base: number): string[] => {
    const body: string[] = [];
    for (const line of lines.slice(start + 1)) {
        if (line.trim() !== '' && indentOf(line) <= base) break;
        body.push(line);
    }
    return body;
};

/**
 * Every `run:` value in a workflow, and every `script:` input, which an `actions/github-script`
 * step runs, so a test can read what reaches a shell or a script and nothing else. A block's lines,
 * and a plain or quoted value's continuation lines, sit deeper than its key, and the key of a
 * `- run:` step sits two places past the dash.
 */
const runsIn = (text: string): string[] => {
    const lines = text.split('\n');
    return lines.flatMap((line, at) => {
        const value = /^\s*(?:- )?(?:run|script):\s*(.*)$/.exec(line)?.[1];
        if (value === undefined) return [];
        const first = /^[|>][-+0-9]*\s*$/.test(value) ? '' : value;
        return [[first, ...linesUnder(lines, at, keyIndentOf(line))].join('\n').trim()];
    });
};

/** A workflow's text without its comment lines, so a word in a comment is not taken for a key. */
const uncommented = (text: string): string => text.replace(/^\s*#.*$/gm, '');

describe('the message workflow', () => {
    const message = workflows.get('.github/workflows/message.yml') ?? '';

    it('calls the shared check pinned to a commit, with the version it was tagged beside it', () => {
        expect(message).toMatch(
            /^ {8}uses: jasonsdevspace\/tooling\/\.github\/workflows\/pr-message\.yml@[0-9a-f]{40} # pr-message\/v\d+\.\d+\.\d+\s*$/m
        );
        expect(message).not.toMatch(/^ {8}steps:/m);
    });

    it('hands the shared check no secret', () => {
        expect(uncommented(message)).not.toMatch(/\bsecrets\b/);
    });

    it('grants the shared check read access to the repository alone', () => {
        expect(message).toMatch(/^permissions:\n {4}contents: read\n(?! {4}[\w-]+:)/m);
        expect(message).not.toMatch(/^ {8}permissions:/m);
    });

    it('runs on pull requests alone, and again on an edit to the title or body', () => {
        expect(uncommented(message)).toMatch(
            /^on:\n {4}pull_request:\n {8}types: \[opened, edited, reopened, synchronize\]\n(?! {4}\w)/m
        );
    });
});

describe('what reaches a script', () => {
    /** ci.yml's text. */
    const ci = () => workflows.get('.github/workflows/ci.yml') ?? '';

    it('passes no pull request or event text into a script, only through env', () => {
        const pasted = [...workflows].flatMap(([path, text]) =>
            runsIn(uncommented(text))
                .filter((run) =>
                    /\$\{\{(?:(?!\}\})[\s\S])*?\bgithub\.(?:event\b|head_ref)/.test(run)
                )
                .map(() => path)
        );
        expect(pasted).toEqual([]);
        expect(runsIn(ci()).length).toBeGreaterThan(0);
    });

    it('runs on no trigger that hands a pull request a privileged token', () => {
        expect(
            [...workflows]
                .filter(([, text]) =>
                    /^on:.*\b(?:pull_request_target|workflow_run)\b|^\s+(?:- *)?(?:pull_request_target|workflow_run)\s*(?::|$)/m.test(
                        uncommented(text)
                    )
                )
                .map(([path]) => path)
        ).toEqual([]);
    });

    it('finds event text in a script however it is written, and a privileged trigger however it is named', () => {
        const pasted = (yaml: string) =>
            runsIn(yaml).some((run) =>
                /\$\{\{(?:(?!\}\})[\s\S])*?\bgithub\.(?:event\b|head_ref)/.test(run)
            );
        expect(pasted('      - run: echo "${{ github.event.pull_request.title }}"\n')).toBe(true);
        expect(pasted('      - run: |\n          printf %s "${{ toJSON(github.event) }}"\n')).toBe(
            true
        );
        expect(
            pasted('      - run: echo start &&\n          echo "${{ github.head_ref }}"\n')
        ).toBe(true);
        expect(
            pasted(
                "      - uses: actions/github-script@v8\n        with:\n          script: |\n            core.info('${{ format('{0}', github.event.issue.title) }}')\n"
            )
        ).toBe(true);
        expect(
            pasted(
                '      - run: echo "$TITLE"\n        env:\n          TITLE: ${{ github.event.pull_request.title }}\n'
            )
        ).toBe(false);
        for (const on of [
            'on: pull_request_target\n',
            'on: [push, workflow_run]\n',
            'on:\n    - pull_request_target\n',
            'on:\n    workflow_run:\n        workflows: [CI]\n',
        ])
            expect(
                /^on:.*\b(?:pull_request_target|workflow_run)\b|^\s+(?:- *)?(?:pull_request_target|workflow_run)\s*(?::|$)/m.test(
                    on
                ),
                on
            ).toBe(true);
    });
});

/** A workflow's jobs, by id, each with its lines. */
const jobsIn = (text: string): [string, string][] => {
    const start = /^jobs:\n/m.exec(text);
    if (!start) return [];
    return [
        ...text
            .slice(start.index + start[0].length)
            .matchAll(/^ {4}([\w-]+):\n((?: {8}.*\n|[ \t]*\n)*)/gm),
    ].map((match) => [match[1] ?? '', match[2] ?? '']);
};

describe('the jobs and what they run', () => {
    it('give every job a name of its own, a named image and a time limit', () => {
        for (const [path, text] of workflows) expect(jobsIn(text).length, path).toBeGreaterThan(0);
        const jobs = [...workflows].flatMap(([path, text]) =>
            jobsIn(text).map(([id, body]) => ({ path, id, body }))
        );
        const problems = jobs.flatMap(({ path, id, body }) => {
            const name = /^ {8}name: *(.+?) *$/m.exec(body)?.[1] ?? '';
            const image = /^ {8}runs-on: *(\S+)/m.exec(body)?.[1] ?? '';
            const calls = /^ {8}uses:/m.test(body);
            return [
                ...(name === '' || name === id || !/\s/.test(name)
                    ? [`${path} ${id}: no name of its own`]
                    : []),
                // A job that calls another workflow takes the image and the time limits of the
                // jobs in it.
                ...(calls || /^ubuntu-\d+\.\d+$/.test(image)
                    ? []
                    : [`${path} ${id}: image ${image}`]),
                ...(calls || /^ {8}timeout-minutes: *\d+/m.test(body)
                    ? []
                    : [`${path} ${id}: no time limit`]),
            ];
        });
        expect(problems).toEqual([]);
    });
});

describe('the CI workflow', () => {
    const ci = workflows.get('.github/workflows/ci.yml') ?? '';

    /** A workflow's triggers, by name, with its comments left out. */
    const triggersOf = (text: string) =>
        (/^on:\n((?: {4}.*\n|[ \t]*\n)*)/m.exec(uncommented(text))?.[1] ?? '')
            .match(/^ {4}[a-z_]+(?=:)/gm)
            ?.map((name) => name.trim());

    it('runs on every pull request and on a push to main, so main is checked after each merge', () => {
        expect(triggersOf(ci)).toEqual(['pull_request', 'push']);
        expect(uncommented(ci)).toMatch(/^ {4}push:\n {8}branches: \[main\]\n/m);
    });

    it('cancels a superseded run on a pull request alone, and gives each push to main a run of its own', () => {
        expect(ci).toMatch(
            /^concurrency:\n {4}group: ci-\$\{\{ github\.event_name == 'push' && github\.sha \|\| github\.ref \}\}\n {4}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}\n/m
        );
    });
});

describe('the real-values job', () => {
    const ci = workflows.get('.github/workflows/ci.yml') ?? '';

    /**
     * The job, word for word. It installs nothing, so no package's code runs beside the secret, and
     * anything added to it, such as a condition, a shell, a cache or a second variable, fails here.
     */
    const JOB = `        name: Real values
        runs-on: ubuntu-26.04
        timeout-minutes: 5
        steps:
            - name: Checkout
              uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
              with:
                  persist-credentials: false

            - name: Set up Node
              uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
              with:
                  node-version-file: .nvmrc
                  package-manager-cache: false

            - name: Real values check
              run: node --test scripts/real-values.test.mjs
              env:
                  STAND_IN_REAL_VALUES: \${{ secrets.STAND_IN_REAL_VALUES }}
`;

    it('is the exact job that runs the check and nothing else', () => {
        expect(Object.fromEntries(jobsIn(ci))['real-values']?.trimEnd()).toBe(JOB.trimEnd());
    });

    it('holds the only mention of a secret in any workflow', () => {
        const mentions = [...workflows].flatMap(([path, text]) =>
            jobsIn(uncommented(text)).flatMap(([id, body]) =>
                (body.match(/\bsecrets\b/g) ?? []).map(() => `${path} ${id}`)
            )
        );
        expect(mentions).toEqual(['.github/workflows/ci.yml real-values']);
        const total = [...workflows].reduce(
            (count, [, text]) => count + (uncommented(text).match(/\bsecrets\b/g)?.length ?? 0),
            0
        );
        expect(total).toBe(1);
    });
});

describe('the build and the browser jobs', () => {
    const ci = workflows.get('.github/workflows/ci.yml') ?? '';
    const jobs = Object.fromEntries(jobsIn(ci));

    /** The names of a job's steps, in order. */
    const stepNames = (body: string) =>
        stepsOf(body).map((step) => /- name: (.+)/.exec(step)?.[1]?.trim() ?? '');

    it('names the checks job for the build it now runs, after the unit tests', () => {
        expect(jobs['verify']).toMatch(/^ {8}name: Lint, test and build$/m);
        const steps = stepNames(jobs['verify'] ?? '');
        expect(steps.slice(-2)).toEqual(['Unit tests', 'Build']);
        expect(runsIn(jobs['verify'] ?? '').at(-1)).toBe('npm run build');
    });

    it('runs the build in verify, after the unit tests', () => {
        const [packageJson] = repositoryFiles(
            import.meta.url,
            (path) => path === 'package.json'
        ).values();
        const parsed: unknown = JSON.parse(packageJson ?? '{}');
        const scripts =
            typeof parsed === 'object' && parsed !== null && 'scripts' in parsed
                ? parsed.scripts
                : undefined;
        const verify =
            typeof scripts === 'object' && scripts !== null && 'verify' in scripts
                ? scripts.verify
                : undefined;
        expect(typeof verify === 'string' ? verify.split(' && ').slice(-2) : []).toEqual([
            'npm run test:run',
            'npm run build',
        ]);
    });

    it.each([
        ['browser', 'Browser tests', 'npm run e2e'],
        ['lighthouse', 'Lighthouse audits', 'npm run lighthouse'],
    ])('has the %s job, which fetches Chromium alone within a time limit', (id, name, run) => {
        const body = jobs[id] ?? '';
        expect(body).toMatch(new RegExp(`^ {8}name: ${name}$`, 'm'));
        const install = stepsOf(body).find((step) => /- name: Install Chromium/.test(step)) ?? '';
        expect(install).toMatch(/^ +timeout-minutes: \d+$/m);
        expect(install).toMatch(/npx --no-install playwright install chromium\n/);
        expect(runsIn(body)).toContain(run);
        expect(uncommented(body)).not.toMatch(/\bsecrets\b/);
    });
});

describe('Dependabot', () => {
    const [dependabot] = repositoryFiles(
        import.meta.url,
        (path) => path === '.github/dependabot.yml'
    ).values();

    it("holds design-kit's version back, so it moves by hand", () => {
        const npm = /- package-ecosystem: npm\n([\s\S]*?)(?=\n {4}- package-ecosystem:|$)/.exec(
            dependabot ?? ''
        )?.[1];
        const ignore = /^ {6}ignore:\n((?: {10}.*\n|\s*\n)*)/m.exec(npm ?? '')?.[1] ?? '';
        expect(uncommented(ignore)).toMatch(
            /^ {10}- dependency-name: '@jasonsdevspace\/design-kit'\n(?! {12}update-types)/m
        );
    });
});
