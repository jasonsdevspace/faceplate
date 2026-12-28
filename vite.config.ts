import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { browserFloor, themeScriptHash, themeScriptPlugin } from '@jasonsdevspace/design-kit/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type UserConfig } from 'vite';

import { PAGE, standInPlugin } from './scripts/stand-in-plugin.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

/** Where each build goes under the folder it is given: the extra's layout, and the demo. */
export const layoutUnder = (out: string) => ({
    extra: join(out, 'extra'),
    manifest: join(out, 'extra/usr/share/kvmd/extras/faceplate/manifest.yaml'),
    web: join(out, 'extra/usr/share/kvmd/web/extras/faceplate'),
    demo: join(out, 'demo'),
});

/**
 * The tile on PiKVM's start page. kvmd 4.248 shows one when `place` is zero or more and the extra
 * is `enabled` or started, and rewrites those only for an extra with a `daemon`, which this has
 * none of, so the values here stand. The tile links to the path with a trailing slash.
 */
export const MANIFEST = `name: Faceplate
description: Open the Faceplate web interface
icon: extras/faceplate/icon.svg
path: extras/faceplate
place: 15
enabled: true
`;

/**
 * The page's policy. kvmd sends none, and on a device any script in the page runs with the
 * visitor's session and controls the attached computer, so the page allows only its own files and
 * design-kit's theme script by its hash. The demo reaches nothing over the network, so it allows
 * no connection at all, which also holds its login inside the page. A meta tag cannot set
 * `frame-ancestors`, and kvmd's `SameSite=Strict` session cookie keeps a frame on another site on
 * PiKVM's login rather than on this page.
 */
export const policyFor = (demo: boolean) =>
    [
        "default-src 'none'",
        `script-src 'self' ${themeScriptHash}`,
        "style-src 'self'",
        "img-src 'self'",
        `connect-src ${demo ? "'none'" : "'self'"}`,
        "base-uri 'none'",
        "form-action 'none'",
        "object-src 'none'",
        "require-trusted-types-for 'script'",
        "trusted-types 'none'",
    ].join('; ');

/** The policy and the referrer rule, the first elements of the built page's head. */
const policy = (demo: boolean): Plugin => ({
    name: 'faceplate-policy',
    apply: 'build',
    transformIndexHtml: {
        order: 'post',
        handler: (html) =>
            html.replace(
                /<head>/,
                `<head>\n        <meta http-equiv="Content-Security-Policy" content="${policyFor(demo)}" />\n        <meta name="referrer" content="no-referrer" />`
            ),
    },
});

/** The extra's `manifest.yaml`, beside its web folder, after the whole extra was emptied. */
const extraLayout = (out: string): Plugin => {
    const layout = layoutUnder(out);
    return {
        name: 'faceplate-extra-layout',
        apply: 'build',
        async buildStart() {
            await rm(layout.extra, { recursive: true, force: true });
        },
        async closeBundle() {
            await mkdir(join(layout.manifest, '..'), { recursive: true });
            await writeFile(layout.manifest, MANIFEST);
        },
    };
};

/** The demo's entry in place of the page's, so only the demo imports the stand-in. */
const demoEntry = (): Plugin => ({
    name: 'faceplate-demo-entry',
    transformIndexHtml: {
        order: 'pre',
        handler: (html) => html.replace('src="./main.tsx"', 'src="../demo/main.ts"'),
    },
});

/**
 * The config for a command and mode, with every build under `out`. `npm run build` writes the
 * extra, and `--mode demo` the demo. The dev and preview servers serve the page at its device path,
 * with the stand-in mounted beside it.
 */
export const configFor = ({
    command,
    mode,
    out,
}: {
    readonly command: 'build' | 'serve';
    readonly mode: string;
    readonly out: string;
}): UserConfig => {
    const demo = mode === 'demo';
    const layout = layoutUnder(out);
    return {
        root: join(ROOT, 'src/app'),
        // Every address in a build is relative, so one build works at the device's path and at
        // the demo's.
        base: command === 'serve' ? PAGE : './',
        publicDir: 'public',
        plugins: [
            react(),
            themeScriptPlugin(),
            policy(demo),
            ...(demo ? [demoEntry()] : command === 'build' ? [extraLayout(out)] : []),
            standInPlugin(),
        ],
        build: {
            outDir: demo ? layout.demo : layout.web,
            emptyOutDir: true,
            target: browserFloor(),
            // Every browser at design-kit's floor preloads modules itself, so the polyfill stays out.
            modulePreload: { polyfill: false },
        },
        preview: { port: 4173, strictPort: true },
        server: { port: 5173, strictPort: true },
    };
};

export default defineConfig(({ command, mode }) =>
    configFor({ command, mode, out: join(ROOT, 'dist') })
);
