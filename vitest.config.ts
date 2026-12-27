import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        // Two workers on a developer's machine, so a plain run leaves room for whatever else is
        // running. A `--maxWorkers` flag still wins.
        ...(process.env['CI'] ? {} : { maxWorkers: 2 }),
        // The scripts read the repository and run in Node, so their tests run there, and so do the
        // stand-in's, which the dev server runs in Node. The real-values test reads a private list
        // and runs alone, by its own config.
        projects: [
            {
                extends: true,
                test: {
                    name: 'scripts',
                    environment: 'node',
                    include: ['scripts/*.test.ts'],
                    exclude: ['scripts/real-values.test.ts'],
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
        ],
    },
});
