// @vitest-environment node

import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/*
 * The stand-in's core runs in the demo's page, so the lint refuses anything of Node's in it, in
 * every form an import or a global takes, while the dev server's adapter, which runs in Node alone,
 * may use it. The page itself may import neither the stand-in nor the demo, so the extra can never
 * ship them.
 */

const eslint = new ESLint({ cwd: fileURLToPath(new URL('..', import.meta.url)) });

/**
 * The core file no other core file imports. A text linted as a file stands in for that file in
 * the types every later lint reads, so a probe linted as one the others import would leave them
 * reading the probe's exports.
 */
const PROBE = 'src/stand-in/settings.ts';

const NODE_RULES = new Set([
    'no-restricted-imports',
    'no-restricted-syntax',
    'no-restricted-globals',
]);

/** The Node rules a text breaks, linted as if it were the file at a path. */
const nodeRulesBroken = async (code: string, filePath: string): Promise<string[]> => {
    const [result] = await eslint.lintText(code, { filePath });
    // A message with no rule is a file that did not parse, which would hide every other.
    return (result?.messages ?? [])
        .filter(({ ruleId }) => ruleId === null || NODE_RULES.has(ruleId))
        .map(({ ruleId, message }) => ruleId ?? message);
};

/** Each form of reaching Node, and the rule that refuses it in the core. */
const forms: [string, string][] = [
    [
        "import { readFileSync } from 'node:fs';\nexport const read = readFileSync;\n",
        'no-restricted-imports',
    ],
    [
        "import { readFileSync } from 'fs';\nexport const read = readFileSync;\n",
        'no-restricted-imports',
    ],
    [
        "import { readFile } from 'fs/promises';\nexport const read = readFile;\n",
        'no-restricted-imports',
    ],
    ["import type { Stats } from 'node:fs';\nexport type Kept = Stats;\n", 'no-restricted-imports'],
    ["export { readFileSync } from 'node:fs';\n", 'no-restricted-imports'],
    ["export * from 'path';\n", 'no-restricted-imports'],
    ["export const load = () => import('node:fs');\n", 'no-restricted-syntax'],
    ["export const load = () => import('crypto');\n", 'no-restricted-syntax'],
    ['export const load = () => import(`node:fs`);\n', 'no-restricted-syntax'],
    ['export const load = () => import(`fs`);\n', 'no-restricted-syntax'],
    ['export const load = (name: string) => import(`node:${name}`);\n', 'no-restricted-syntax'],
    ["export const home = process.env['HOME'];\n", 'no-restricted-globals'],
    ["export const bytes = Buffer.from('a');\n", 'no-restricted-globals'],
    ['export const root = global;\n', 'no-restricted-globals'],
    ["export const fs: unknown = require('fs');\n", 'no-restricted-globals'],
    ['export const here = __dirname;\n', 'no-restricted-globals'],
    ['export const here = __filename;\n', 'no-restricted-globals'],
    ['export const own = module;\n', 'no-restricted-globals'],
    ['export const own = exports;\n', 'no-restricted-globals'],
    ['export const later = setImmediate;\n', 'no-restricted-globals'],
];

// Linting with types starts a TypeScript program, which takes longer than a test's usual limit.
describe('the lint on the stand-in', { timeout: 30_000 }, () => {
    it.each(forms)('refuses %j in a core file', async (code, rule) => {
        expect(await nodeRulesBroken(code, PROBE)).toContain(rule);
    });

    it('allows an import of Node in the adapter and in a test of the core', async () => {
        const code =
            "import { readFileSync } from 'node:fs';\n\nexport const read = readFileSync;\n";
        expect(await nodeRulesBroken(code, 'scripts/stand-in-server.mjs')).toEqual([]);
        expect(await nodeRulesBroken(code, 'src/stand-in/tests/stand-in.test.ts')).toEqual([]);
    });

    it('allows an import() of a package whose name starts like a Node module', async () => {
        const code = 'export const load = () => import(`pathe`);\n';
        expect(await nodeRulesBroken(code, PROBE)).toEqual([]);
    });

    // Reading a file's config starts no TypeScript program, so it can name stand-in.ts without
    // standing a probe in for it.
    it.each(['src/stand-in/stand-in.ts', 'src/stand-in/login.ts'])(
        'holds %s to the same Node rules as the probe',
        async (file) => {
            const rulesOf = async (path: string) => {
                const config: unknown = await eslint.calculateConfigForFile(path);
                const rules: unknown =
                    typeof config === 'object' && config !== null && 'rules' in config
                        ? config.rules
                        : undefined;
                return [...NODE_RULES].map((rule): [string, unknown] => [
                    rule,
                    typeof rules === 'object' && rules !== null
                        ? Object.getOwnPropertyDescriptor(rules, rule)?.value
                        : undefined,
                ]);
            };
            expect(await rulesOf(file)).toEqual(await rulesOf(PROBE));
        }
    );

    it('allows the core as it is', async () => {
        const results = await eslint.lintFiles(['src/stand-in/*.ts']);
        expect(results.flatMap(({ messages }) => messages.map(({ ruleId }) => ruleId))).toEqual([]);
    });
});

/** The import rules a text breaks, linted as if it were the file at a path. */
const importRulesBroken = async (code: string, filePath: string): Promise<string[]> => {
    const [result] = await eslint.lintText(code, { filePath });
    return (result?.messages ?? [])
        .filter(
            ({ ruleId }) =>
                ruleId === null ||
                ruleId === 'no-restricted-imports' ||
                ruleId === 'no-restricted-syntax'
        )
        .map(({ ruleId, message }) => ruleId ?? message);
};

describe('the lint on the page', { timeout: 30_000 }, () => {
    it.each([
        [
            "import { TOKEN } from '../stand-in/login.ts';\nexport const t = TOKEN;\n",
            'no-restricted-imports',
        ],
        [
            "import type { Profile } from '../stand-in/stand-in.ts';\nexport type P = Profile;\n",
            'no-restricted-imports',
        ],
        ["export { inPageTransport } from '../demo/in-page.ts';\n", 'no-restricted-imports'],
        ["export const load = () => import('../demo/main.ts');\n", 'no-restricted-syntax'],
        ["export const load = () => import('../stand-in/login.ts');\n", 'no-restricted-syntax'],
    ])('refuses %j in a file of the page', async (code, rule) => {
        // Linted as the page's entry, which no other file imports, so the text standing in for it
        // in the lint's program changes no other file's types.
        expect(await importRulesBroken(code, 'src/app/main.tsx')).toContain(rule);
    });

    it("allows the stand-in in the client's tests and in the demo", async () => {
        const code =
            "import { TOKEN } from '../../stand-in/login.ts';\n\nexport const t = TOKEN;\n";
        expect(await importRulesBroken(code, 'src/app/tests/client.test.ts')).toEqual([]);
        expect(
            await importRulesBroken(
                "import { TOKEN } from '../stand-in/login.ts';\n\nexport const t = TOKEN;\n",
                'src/demo/in-page.ts'
            )
        ).toEqual([]);
    });

    it('allows the page as it is', async () => {
        const results = await eslint.lintFiles(['src/app/*.ts', 'src/app/*.tsx']);
        expect(results.flatMap(({ messages }) => messages.map(({ ruleId }) => ruleId))).toEqual([]);
    });
});
