import { defineConfig } from 'vitest/config';

/*
 * The real-values test alone, so the private list it reads reaches no other test, and
 * `npm run verify` needs no list.
 */
export default defineConfig({
    test: {
        environment: 'node',
        include: ['scripts/real-values.test.ts'],
    },
});
