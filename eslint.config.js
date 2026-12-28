import { builtinModules } from 'node:module';

import { base, tests, typed } from '@jasonsdevspace/config/eslint';
import { defineConfig } from 'eslint/config';

/**
 * Every module Node holds, which the stand-in's core may not import by either of its names. Each
 * name is escaped whole, `/` included, since the pattern sits in a selector's regular expression.
 */
const nodeModuleNames = builtinModules
    .map((name) => name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'))
    .join('|');
const nodeModulePattern = `^(?:node:.*|${nodeModuleNames})$`;
const nodeRefused = 'The stand-in runs in a browser too, so it uses nothing of Node.';
const pageRefused =
    'The page reads the device only through its transport, so it never imports the stand-in or the demo.';

/*
 * The house's presets from @jasonsdevspace/config, which every project repository takes, and after
 * them the rules of this repository's own.
 */
export default defineConfig(
    ...base(),
    ...typed({
        tsconfigRootDir: import.meta.dirname,
        // The files at the root, which no tsconfig.json includes.
        allowDefaultProject: ['vitest.config.ts', 'vite.config.ts'],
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
    },
    {
        // The stand-in's core runs in the demo's page as well as in Node, so it may not reach for
        // anything of Node's, by an import, an import() or a global. Its tests and the dev server's
        // adapter run in Node alone and may.
        files: ['src/stand-in/*.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: builtinModules.map((name) => ({
                        name,
                        message: nodeRefused,
                    })),
                    patterns: [
                        {
                            group: ['node:*'],
                            message: nodeRefused,
                        },
                    ],
                },
            ],
            'no-restricted-syntax': [
                'error',
                {
                    selector: `ImportExpression[source.value=/${nodeModulePattern}/]`,
                    message: nodeRefused,
                },
                {
                    // A template literal, by its text before any expression, which is the whole
                    // name when it has none and `node:` when it builds the rest.
                    selector: `ImportExpression > TemplateLiteral.source > TemplateElement:first-child[value.cooked=/${nodeModulePattern}/]`,
                    message: nodeRefused,
                },
            ],
            'no-restricted-globals': [
                'error',
                ...[
                    'process',
                    'Buffer',
                    'global',
                    'require',
                    'module',
                    'exports',
                    '__dirname',
                    '__filename',
                    'setImmediate',
                ].map((name) => ({
                    name,
                    message: nodeRefused,
                })),
            ],
        },
    },
    {
        // The page ships to every device, so its code reaches the API only through the transport
        // it is handed. The stand-in and the demo's entry reach the page through the demo alone,
        // and the client's tests may read them.
        files: ['src/app/**/*.{ts,tsx}'],
        ignores: ['src/app/tests/**'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            regex: '(^|/)(stand-in|demo)(/|$)',
                            message: pageRefused,
                        },
                    ],
                },
            ],
            'no-restricted-syntax': [
                'error',
                {
                    selector: 'ImportExpression[source.value=/(^|\\/)(stand-in|demo)(\\/|$)/]',
                    message: pageRefused,
                },
            ],
        },
    }
);
