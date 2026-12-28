// @vitest-environment node

import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/*
 * The stand-in's core runs in the demo's page, so the lint refuses anything of Node's in it, in
 * every form an import or a global takes, while the dev server's adapter, which runs in Node alone,
 * may use it.
 */

const eslint = new ESLint({ cwd: fileURLToPath(new URL('..', import.meta.url)) });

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
        expect(await nodeRulesBroken(code, 'src/stand-in/stand-in.ts')).toContain(rule);
    });

    it('allows an import of Node in the adapter and in a test of the core', async () => {
        const code =
            "import { readFileSync } from 'node:fs';\n\nexport const read = readFileSync;\n";
        expect(await nodeRulesBroken(code, 'scripts/stand-in-server.mjs')).toEqual([]);
        expect(await nodeRulesBroken(code, 'src/stand-in/tests/stand-in.test.ts')).toEqual([]);
    });

    it('allows an import() of a package whose name starts like a Node module', async () => {
        const code = 'export const load = () => import(`pathe`);\n';
        expect(await nodeRulesBroken(code, 'src/stand-in/stand-in.ts')).toEqual([]);
    });

    it('allows the core as it is', async () => {
        const results = await eslint.lintFiles(['src/stand-in/*.ts']);
        expect(results.flatMap(({ messages }) => messages.map(({ ruleId }) => ruleId))).toEqual([]);
    });
});
