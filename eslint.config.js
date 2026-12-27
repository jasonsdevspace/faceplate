import { base, tests, typed } from '@jasonsdevspace/config/eslint';
import { defineConfig } from 'eslint/config';

/*
 * The house's presets from @jasonsdevspace/config, which every project repository takes, and after
 * them the rules of this repository's own.
 */
export default defineConfig(
    ...base(),
    ...typed({
        tsconfigRootDir: import.meta.dirname,
        // The files at the root, which no tsconfig.json includes.
        allowDefaultProject: ['vitest.config.ts'],
    }),
    ...tests(),
    {
        // A type assertion claims a shape nothing checked, and a non-null assertion claims a value
        // is there. Each value is typed by how it is built or narrowed by a check, and a cast that
        // is still needed is allowed on its own line by a disable comment that says why. A const
        // assertion claims nothing and is still allowed.
        files: ['**/*.{ts,tsx}'],
        rules: {
            '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
            '@typescript-eslint/no-non-null-assertion': 'error',
        },
    }
);
