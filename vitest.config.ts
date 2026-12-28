import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        // Two workers on a developer's machine, so a plain run leaves room for whatever else is
        // running. A `--maxWorkers` flag still wins.
        ...(process.env['CI'] ? {} : { maxWorkers: 2 }),
        // The scripts read the repository and run in Node, so their tests run there, and so do the
        // stand-in's, which the dev server runs in Node, and the API client's, which reads the
        // stand-in through each transport that stands in for a device. The real-values test reads a private list
        // and runs alone, on Node's own test runner.
        projects: [
            {
                extends: true,
                test: {
                    name: 'scripts',
                    environment: 'node',
                    include: ['scripts/*.test.ts'],
                },
            },
            {
                extends: true,
                test: {
                    name: 'stand-in',
                    environment: 'node',
                    include: ['src/stand-in/tests/*.test.ts'],
                },
            },
            {
                extends: true,
                test: {
                    name: 'app',
                    environment: 'node',
                    include: ['src/app/tests/*.test.ts'],
                },
            },
        ],
    },
});
