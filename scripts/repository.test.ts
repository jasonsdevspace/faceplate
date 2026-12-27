import { execFileSync } from 'node:child_process';

import { afterEach, describe, expect, it } from 'vitest';

import { repositoryFiles } from './repository.mjs';

const saved = { ...process.env };

afterEach(() => {
    for (const name of Object.keys(process.env)) {
        if (!(name in saved)) delete process.env[name];
    }
    Object.assign(process.env, saved);
});

describe('the repository reader', () => {
    // A git hook runs with GIT_DIR set, and a pre-push hook runs the real-values check, so the
    // reader has to find the files whatever git's own variables say.
    it('finds the files when run with git variables set, as a hook is', () => {
        process.env['GIT_DIR'] = execFileSync('git', ['rev-parse', '--git-dir'], {
            encoding: 'utf8',
        }).trim();
        process.env['GIT_INDEX_FILE'] = 'index';
        const files = repositoryFiles(import.meta.url, (path) => path === 'package.json');
        expect([...files.keys()]).toEqual(['package.json']);
    });
});
