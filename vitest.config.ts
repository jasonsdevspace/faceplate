import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        // The scripts read the repository and run in Node, so their tests run there.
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
