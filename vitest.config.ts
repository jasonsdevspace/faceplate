import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        // The scripts read the repository and run in Node. Each project takes every test file in its
        // folders, wherever it sits, so none is linted and never run.
        projects: [
            {
                extends: true,
                test: {
                    name: 'scripts',
                    environment: 'node',
                    include: ['scripts/*.test.ts'],
                },
            },
        ],
    },
});
