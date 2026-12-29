import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { browserFloor, themeScriptHash, themeScriptPlugin } from '@jasonsdevspace/design-kit/vite';
import react from '@vitejs/plugin-react';
import type { ReactNode } from 'react';
import { defineConfig, type Plugin, runnerImport, type UserConfig } from 'vite';

import { PAGE, standInPlugin } from './scripts/stand-in-plugin.mjs';
import type { KvmdTransport } from './src/app/kvmd.ts';
import { type Screen, screenAt, screenTitle } from './src/app/screens.ts';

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

/** Where the page's HTML holds the frame, inside its root. */
const FRAME_PLACE = '<!-- page-frame -->';

/**
 * The transport the frame is rendered with. A render to text runs no effect, so nothing reads the
 * device through it, and each member says so if one ever does.
 */
const FRAME_TRANSPORT: KvmdTransport = {
    fetch: () => Promise.reject(new Error('The first HTML is rendered with nothing loaded.')),
    openSocket: () => {
        throw new Error('The first HTML is rendered with nothing loaded.');
    },
    base: new URL('https://frame.invalid/'),
};

/** Whether a module holds a page's tree, as the extra's and the demo's `page.tsx` export one. */
const holdsTree = (
    loaded: unknown
): loaded is { readonly page: (transport: KvmdTransport, screen: Screen) => ReactNode } =>
    typeof loaded === 'object' &&
    loaded !== null &&
    'page' in loaded &&
    typeof loaded.page === 'function';

/**
 * The page's frame in its first HTML: the tree the entry hydrates, rendered in its loading state,
 * so a visitor sees the page before its script arrives and React keeps every node it finds. A build
 * loads the tree through a module runner of its own, the demo's from `src/demo/page.tsx`, and the
 * dev server through its own, so each build and every server get the frame of the tree they
 * hydrate. `renderToString` keeps the text separators hydration
 * needs.
 */
const frame = (demo: boolean): Plugin => {
    const tree = demo ? 'src/demo/page.tsx' : 'src/app/page.tsx';
    const render = async (loaded: unknown, screen: Screen) => {
        if (!holdsTree(loaded)) throw new Error(`${tree} exports no page to render.`);
        const { renderToString } = await import('react-dom/server');
        return renderToString(loaded.page(FRAME_TRANSPORT, screen));
    };
    return {
        name: 'faceplate-frame',
        transformIndexHtml: {
            order: 'pre',
            handler: async (html, { server, path }) => {
                const screen = screenAt(path);
                const asks = html.split(FRAME_PLACE).length - 1;
                if (asks !== 1)
                    throw new Error(`The page needs one place for its frame, ${FRAME_PLACE}.`);
                const loaded: unknown = server
                    ? await server.ssrLoadModule('/page.tsx')
                    : (
                          await runnerImport(join(ROOT, tree), {
                              configFile: false,
                              logLevel: 'silent',
                          })
                      ).module;
                const drawn = await render(loaded, screen);
                return html
                    .replace(FRAME_PLACE, () => drawn)
                    .replace('<title>Faceplate</title>', `<title>${screenTitle(screen)}</title>`);
            },
        },
    };
};

/**
 * The extra's layout. It empties the whole extra first, and writes the manifest under
 * `usr/share/kvmd/extras/faceplate/`, while the page goes under
 * `usr/share/kvmd/web/extras/faceplate/`.
 */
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
            frame(demo),
            policy(demo),
            ...(demo ? [demoEntry()] : command === 'build' ? [extraLayout(out)] : []),
            standInPlugin(),
        ],
        build: {
            outDir: demo ? layout.demo : layout.web,
            emptyOutDir: true,
            target: browserFloor(),
            // Every browser at design-kit's floor preloads modules itself, so the polyfill stays
            // out.
            modulePreload: { polyfill: false },
            rollupOptions: {
                input: {
                    index: join(ROOT, 'src/app/index.html'),
                    computers: join(ROOT, 'src/app/computers.html'),
                },
            },
        },
        preview: { port: 4173, strictPort: true },
        server: { port: 5173, strictPort: true },
    };
};

export default defineConfig(({ command, mode }) =>
    configFor({ command, mode, out: join(ROOT, 'dist') })
);
