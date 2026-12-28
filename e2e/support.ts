import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test as base } from '@playwright/test';

import v2 from '../src/stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../src/stand-in/profiles/v4plus.json' with { type: 'json' };

/** Where the demo's build is served, at the path GitHub Pages serves it under. */
export const DEMO = 'http://localhost:4174/faceplate/';

/** What the demo's notice says, word for word, and its switch's label and choices. */
export const NOTICE = {
    heading: 'This demo shows recorded data',
    text: 'Faceplate runs on a PiKVM, a small device that lets you use another computer from a browser. None is connected here. The data under Device was recorded from two real PiKVMs, with their names and addresses replaced.',
    label: 'Recorded from',
    v4plus: 'PiKVM V4 Plus',
    v2: 'DIY PiKVM V2',
} as const;

/** Waits for the demo's switch to be turned on, which the script does once it takes the page over. */
export const switchReady = (page: Page) =>
    expect(page.getByRole('radio', { name: NOTICE.v2 })).toBeEnabled();

/**
 * Answers `/api/info` with the body given, and holds the event socket open with nothing on it, so
 * no event the stand-in replays shows another profile's host name over the answer.
 */
export const answerInfo = async (page: Page, body: string) => {
    await page.routeWebSocket('**/api/ws', () => {});
    await page.route('**/api/info', (route) =>
        route.fulfill({ contentType: 'application/json', body })
    );
};

/** What each profile's page shows. */
export const SHOWN = {
    v2: { host: v2.http['/api/info'].body.result.node.host, kvmd: '4.248' },
    v4plus: { host: v4plus.http['/api/info'].body.result.node.host, kvmd: '4.248' },
};

/** The V4 Plus profile's `/api/info` answer with another host name, as JSON text. */
export const infoWithHost = (host: string) => {
    const body = structuredClone(v4plus.http['/api/info'].body);
    body.result.node.host = host;
    return JSON.stringify(body);
};

/** The `/api/info` answer each profile recorded, as JSON text. */
export const infoBodyOf = (profile: 'v2' | 'v4plus') =>
    JSON.stringify((profile === 'v2' ? v2 : v4plus).http['/api/info'].body);

/**
 * Every test, with each page's policy watched from its first byte: a `securitypolicyviolation`
 * event, or a console error that names the policy, fails the test when it ends, as does an error
 * the page did not catch.
 */
export const test = base.extend<{ watched: undefined }>({
    watched: [
        async ({ page }, use) => {
            const problems: string[] = [];
            await page.addInitScript(() => {
                document.addEventListener('securitypolicyviolation', (event) => {
                    console.error(
                        `Content Security Policy violation: ${event.violatedDirective} ${event.blockedURI}`
                    );
                });
            });
            page.on('console', (message) => {
                if (
                    message.type() === 'error' &&
                    /Content Security Policy|Trusted Type/i.test(message.text())
                )
                    problems.push(message.text());
            });
            page.on('pageerror', (error) => problems.push(error.message));
            await use(undefined);
            expect(problems).toEqual([]);
        },
        { auto: true },
    ],
});

export { expect };

/** Waits for the device's host name and version to be shown. */
export const expectShown = async (page: Page, shown: { host: string; kvmd: string }) => {
    await expect(page.getByRole('term')).toHaveText(['Host name', 'kvmd version']);
    await expect(page.getByRole('definition')).toHaveText([shown.host, shown.kvmd]);
};

/** axe's findings on the page as it stands, which a test expects to be none. */
export const axeFindings = async (page: Page) =>
    (await new AxeBuilder({ page }).analyze()).violations.map(
        ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`
    );

/** The page's danger callout, by its alert. */
export const alertOf = (page: Page) => page.getByRole('alert');

/** The screen's status line, which design-kit's `StatusProvider` draws. */
export const statusLineOf = (page: Page) => page.getByRole('log');
