import { defineConfig, devices } from '@playwright/test';

/**
 * The page in a real browser, on a desktop and a phone profile. `npm run e2e` builds both first.
 * The extra's own files are served by Vite's preview with the stand-in mounted on the same origin,
 * behind its login, and the demo's build as GitHub Pages serves it, under `/faceplate/`.
 *
 * A test that passes only when run again fails the run in CI by name rather than hiding behind
 * the retry.
 */
export default defineConfig({
    testDir: '.',
    fullyParallel: true,
    // Two workers on a developer's machine, so a plain run leaves room for whatever else is running.
    // A `--workers` flag still wins.
    ...(process.env['CI'] ? {} : { workers: 2 }),
    forbidOnly: Boolean(process.env['CI']),
    retries: process.env['CI'] ? 1 : 0,
    failOnFlakyTests: Boolean(process.env['CI']),
    // In CI each failure is also an annotation on the run, by the `github` reporter.
    reporter: process.env['CI'] ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
    use: {
        baseURL: 'http://localhost:4173/extras/faceplate/',
        trace: 'retain-on-failure',
        contextOptions: { reducedMotion: 'reduce' },
    },
    projects: [
        { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
        { name: 'phone', use: { ...devices['Pixel 7'] } },
    ],
    webServer: [
        {
            command: 'npx --no-install vite preview',
            cwd: '..',
            // The page sits behind the login, so the server is ready once the API refuses a
            // visitor with no session.
            url: 'http://localhost:4173/api/auth/check',
            ignoreHTTPSErrors: true,
            reuseExistingServer: false,
            timeout: 30_000,
        },
        {
            command: 'node scripts/serve.mjs static 4174',
            cwd: '..',
            url: 'http://localhost:4174/faceplate/',
            reuseExistingServer: false,
            timeout: 30_000,
        },
    ],
});
