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
            '.github/workflows/deploy.yml',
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
    const deploy = workflows.get('.github/workflows/deploy.yml') ?? '';
    const deployJobs = Object.fromEntries(jobsIn(deploy));

    /** A workflow's triggers, by name, with its comments left out. */
    const triggersOf = (text: string) =>
        (/^on:\n((?: {4}.*\n|[ \t]*\n)*)/m.exec(uncommented(text))?.[1] ?? '')
            .match(/^ {4}[a-z_]+(?=:)/gm)
            ?.map((name) => name.trim());

    it('runs on every pull request and when the deploy calls it, so main is checked after each merge', () => {
        expect(triggersOf(ci)).toEqual(['pull_request', 'workflow_call']);
        // Main's checks now run inside the deploy, so the deploy runs on every push to main and
        // calls CI there before anything after it starts.
        expect(triggersOf(deploy)).toEqual(['push', 'workflow_dispatch']);
        expect(uncommented(deploy)).toMatch(/^ {4}push:\n {8}branches: \[main\]\n/m);
        const checks = uncommented(deployJobs['checks'] ?? '');
        expect(checks).toMatch(/^ {8}uses: \.\/\.github\/workflows\/ci\.yml$/m);
        expect(checks.match(/^ {8}if: .*$/gm)).toEqual([
            "        if: github.ref == 'refs/heads/main'",
        ]);
        expect(deployJobs['site']).toMatch(/^ {8}needs: checks$/m);
        expect(deployJobs['head']).toMatch(/^ {8}needs: site$/m);
        expect(deployJobs['deploy']).toMatch(/^ {8}needs: \[site, head\]$/m);
    });

    it('cancels a superseded run on a pull request alone, and gives every other run a group by its commit', () => {
        expect(ci).toMatch(
            /^concurrency:\n {4}group: ci-\$\{\{ github\.event_name == 'pull_request' && github\.ref \|\| github\.sha \}\}\n {4}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}\n/m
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

    /** CI's triggers, word for word, with the one secret its call requires. */
    const TRIGGERS = `on:
    # Every pull request, not only those into main, so a pull request stacked on another's branch is
    # checked before it is merged down.
    pull_request:
    # The deploy workflow's call, which hands over the one secret the real-values job reads.
    workflow_call:
        secrets:
            STAND_IN_REAL_VALUES:
                required: true
`;

    /** The deploy's call of CI, word for word, which passes that secret by name and no other. */
    const CALL = `        name: CI checks
        if: github.ref == 'refs/heads/main'
        uses: ./.github/workflows/ci.yml
        permissions:
            contents: read
        secrets:
            STAND_IN_REAL_VALUES: \${{ secrets.STAND_IN_REAL_VALUES }}
`;

    it("requires the secret of CI's call, and the deploy passes it alone", () => {
        expect(/^on:\n(?: {4}.*\n|[ \t]*\n)*/m.exec(ci)?.[0].trimEnd()).toBe(TRIGGERS.trimEnd());
        const deploy = workflows.get('.github/workflows/deploy.yml') ?? '';
        expect(Object.fromEntries(jobsIn(deploy))['checks']?.trimEnd()).toBe(CALL.trimEnd());
    });

    it('holds the only mentions of a secret in any workflow', () => {
        const mentions = [...workflows].flatMap(([path, text]) =>
            jobsIn(uncommented(text)).flatMap(([id, body]) =>
                (body.match(/\bsecrets\b/g) ?? []).map(() => `${path} ${id}`)
            )
        );
        expect(mentions.sort()).toEqual([
            '.github/workflows/ci.yml real-values',
            '.github/workflows/deploy.yml checks',
            '.github/workflows/deploy.yml checks',
        ]);
        const total = [...workflows].reduce(
            (count, [, text]) => count + (uncommented(text).match(/\bsecrets\b/g)?.length ?? 0),
            0
        );
        // CI's declaration, the real-values job's, and the deploy's two in its call.
        expect(total).toBe(4);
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

    /** The commands `npm run verify` runs, in order. */
    const verifySteps = (): string[] => {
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
        return typeof verify === 'string' ? verify.split(' && ') : [];
    };

    it('runs the build in verify, after the unit tests', () => {
        expect(verifySteps().slice(-2)).toEqual(['npm run test:run', 'npm run build']);
    });

    // The unit tests read kvmd's stock pages and fail without them, so the fetch comes first.
    it("fetches kvmd's stock pages before the unit tests, after the install in CI's Lint, test and build job, and in verify", () => {
        const order = ['npm ci --ignore-scripts', 'npm run kvmd-stock', 'npm run test:run'];
        expect(runsIn(jobs['verify'] ?? '').filter((run) => order.includes(run))).toEqual(order);
        expect(verifySteps().filter((step) => order.includes(step))).toEqual(order.slice(1));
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

/** A head check's script, its lines trimmed, so the check job's and the deploy job's compare. */
const headBlockOf = (step: string): string => {
    const at = step.indexOf('run: |');
    if (at < 0) throw new Error(`a head check with no run block: ${step.split('\n')[0] ?? ''}`);
    return step
        .slice(at + 'run: |'.length)
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .join('\n');
};

describe('the deploy workflow', () => {
    const deploy = workflows.get('.github/workflows/deploy.yml') ?? '';
    const job = (id: string) => Object.fromEntries(jobsIn(deploy))[id] ?? '';

    /** The jobs of a workflow that are granted what a deploy needs, or the workflow itself. */
    const holdingIn = (text: string) => {
        const plain = text.replace(/^[ \t]*#.*\n/gm, '').replace(/[ \t]+#[ \t].*$/gm, '');
        const grants = (part: string) => /(?:id-token|pages):\s*['"]?write\b|write-all/.test(part);
        const start = plain.search(/^jobs:/m);
        return [
            ...(grants(start < 0 ? plain : plain.slice(0, start)) ? ['the workflow'] : []),
            ...jobsIn(plain)
                .filter(([, lines]) => grants(lines))
                .map(([id]) => id),
        ];
    };

    it('gives what a deploy needs to the deploy job alone, and to no job in CI', () => {
        expect(holdingIn(workflows.get('.github/workflows/ci.yml') ?? '')).toEqual([]);
        expect(holdingIn(deploy)).toEqual(['deploy']);
        expect(job('deploy')).toMatch(
            /^ {8}permissions:\n {12}contents: read\n {12}pages: write\n {12}id-token: write\n(?! {12})/m
        );
        expect(job('deploy')).toMatch(/^ {8}environment:\n {12}name: github-pages\n/m);
    });

    it('builds the demo with read access alone, and uploads that build', () => {
        expect(job('site')).not.toMatch(/^ {8}permissions:/m);
        expect(runsIn(job('site'))).toContain('npm run build:demo');
        expect(job('site')).toMatch(/uses: actions\/upload-pages-artifact@[0-9a-f]{40}\b/);
        expect(job('site')).toMatch(/^ {18}path: dist\/demo$/m);
    });

    it('deploys only the commit at the head of main, checked before the deploy job and again in it', () => {
        const gate = job('head');
        const deployJob = job('deploy');
        /** A job's steps, each from its dash to the next, without comments. */
        const stepsIn = (body: string) =>
            `${body}\n`
                .replace(/^[ \t]*#.*\n/gm, '')
                .split(/\n(?= {12}- )/)
                .slice(1)
                .map((step) => step.trim());
        expect(/^ {8}name: (.+)$/m.exec(gate)?.[1]).toBe('Check the commit is the head of main');
        expect(gate).not.toMatch(/^ {8}environment:/m);
        expect(gate).toMatch(/^ {8}permissions:\n {12}contents: read\n(?! {12})/m);
        expect(gate).toMatch(/^ {12}head: \$\{\{ steps\.head\.outputs\.head \}\}\s*$/m);
        expect(deployJob).toMatch(/^ {8}if: needs\.head\.outputs\.head == 'true'\s*$/m);
        const check = stepsIn(gate).find((step) => /^ *id: head$/m.test(step)) ?? '';
        expect(headBlockOf(check)).toMatch(
            /gh api "repos\/\$GITHUB_REPOSITORY\/commits\/main" -q \.sha/
        );
        const steps = stepsIn(deployJob);
        expect(steps[0]).toMatch(/^ *id: head$/m);
        expect(headBlockOf(steps[0] ?? '')).toBe(headBlockOf(check));
        for (const step of [check, steps[0] ?? '']) expect(step).not.toMatch(/\bexit 1\b/);
        expect(steps.map((step) => /uses: (actions\/[\w-]+)@/.exec(step)?.[1])).toEqual([
            undefined,
            'actions/configure-pages',
            'actions/deploy-pages',
            undefined,
        ]);
        for (const step of steps.slice(1))
            expect(step).toContain("if: steps.head.outputs.head == 'true'\n");
        expect(deployJob).not.toMatch(/uses: actions\/checkout@/);
        expect(() => headBlockOf('- name: No script\n  uses: actions/checkout@v7')).toThrow();
    });

    it("gives each commit's run a group of its own, and runs one deploy at a time, never canceling one under way", () => {
        expect(deploy).toMatch(
            /^concurrency:\n {4}group: deploy-\$\{\{ github\.sha \}\}\n {4}cancel-in-progress: false\n/m
        );
        expect(job('deploy')).toMatch(
            /^ {8}concurrency:\n {12}group: pages\n {12}cancel-in-progress: false\n/m
        );
    });
});
