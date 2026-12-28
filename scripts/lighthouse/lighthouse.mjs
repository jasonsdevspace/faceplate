/**
 * Lighthouse over the loaded page, in both builds, as a phone on a slow network loads it.
 *
 *   npm run lighthouse
 *
 * Runs after both builds. The extra is served as kvmd 4.248's nginx serves it, whole, uncompressed
 * and sent again on every visit, under `/extras/faceplate/` with the stand-in on the same origin,
 * and the stand-in's session cookie is passed in, so the audit measures the page with the device's
 * name and version drawn. The demo is served compressed, as a static host serves it.
 *
 * Each must score a hundred for accessibility. Each must score at least ninety for performance,
 * paint its largest content and shift its layout within what a visit counts as good, and carry no
 * more script or style than the budgets module holds. One trace on a shared machine can be slow
 * for reasons of its own, so a page that misses on timing is traced twice more and judged on the
 * middle of the three. The page's failure draws after its failed request, which puts its largest
 * paint past the gate, so the browser tests hold that state instead.
 */
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';

import { SESSION_COOKIE } from '../../src/stand-in/login.ts';
import { BUDGETS } from '../budgets.mjs';
import { createBuildServer, WAYS } from '../serve.mjs';

/** The port Chromium takes Lighthouse's connection on, and each server's. */
const DEBUGGING = 9322;
const PORTS = { pikvm: 4185, static: 4186 };
const TRACES = 3;

/** @typedef {'pikvm' | 'static'} Way */

/** What each way's page may carry, in bytes sent over the network. */
const LIMITS = {
    pikvm: { script: BUDGETS.extra.script.raw.limit, style: BUDGETS.extra.style.raw.limit },
    static: { script: BUDGETS.demo.script.gzip.limit, style: BUDGETS.demo.style.gzip.limit },
};

/** @param {import('lighthouse').Result} report */
const measureOf = (report) => {
    const details = report.audits['network-requests']?.details;
    const requests =
        details && 'items' in details && Array.isArray(details.items) ? details.items : [];
    /** @param {string} type */
    const bytes = (type) =>
        requests
            .filter((request) => request['resourceType'] === type)
            .reduce((sum, request) => sum + Number(request['transferSize'] ?? 0), 0);
    return {
        accessibility: report.categories['accessibility']?.score ?? 0,
        performance: report.categories['performance']?.score ?? 0,
        paint: report.audits['largest-contentful-paint']?.numericValue ?? Number.POSITIVE_INFINITY,
        shift: report.audits['cumulative-layout-shift']?.numericValue ?? Number.POSITIVE_INFINITY,
        script: bytes('Script'),
        style: bytes('Stylesheet'),
        findings: (report.categories['accessibility']?.auditRefs ?? []).flatMap((ref) => {
            const audit = report.audits[ref.id];
            return audit && audit.score !== null && audit.score < 1 ? [audit.id] : [];
        }),
    };
};

/** @typedef {ReturnType<typeof measureOf>} Measure */

/**
 * Each timing's middle value across the traces, so one slow trace does not decide.
 *
 * @param {Measure[]} measures
 * @returns {Measure}
 */
const middle = (measures) => {
    /** @param {(measure: Measure) => number} pick */
    const of = (pick) => {
        const sorted = measures.map(pick).sort((a, b) => a - b);
        return sorted[Math.floor(sorted.length / 2)] ?? Number.POSITIVE_INFINITY;
    };
    const [first] = measures;
    if (!first) throw new Error('No trace was taken.');
    return {
        ...first,
        performance: of((m) => m.performance),
        paint: of((m) => m.paint),
        shift: of((m) => m.shift),
    };
};

/** @param {Measure} m */
const timingMisses = (m) => [
    ...(m.performance < BUDGETS.performance
        ? [`performance ${Math.round(m.performance * 100)}`]
        : []),
    ...(m.paint > BUDGETS.largestPaint ? [`largest paint ${Math.round(m.paint)} ms`] : []),
    ...(m.shift > BUDGETS.layoutShift ? [`layout shift ${m.shift.toFixed(3)}`] : []),
];

const servers = /** @type {const} */ (['pikvm', 'static']).map((way) => {
    const server = createBuildServer(way);
    return { way, server, url: `http://localhost:${PORTS[way]}${WAYS[way].prefix}` };
});
for (const { way, server } of servers)
    await new Promise((resolve) => server.listen(PORTS[way], 'localhost', () => resolve(null)));

const browser = await chromium.launch({
    channel: 'chromium',
    args: [`--remote-debugging-port=${DEBUGGING}`],
});
/** @type {string[]} */
const failures = [];

/**
 * One Lighthouse run of the categories given, read as a measure.
 *
 * @param {Way} way
 * @param {string} url
 * @param {string[]} categories
 */
const run = async (way, url, categories) => {
    const result = await lighthouse(url, {
        port: DEBUGGING,
        onlyCategories: categories,
        output: 'json',
        logLevel: 'error',
        ...(way === 'pikvm'
            ? { extraHeaders: { Cookie: SESSION_COOKIE.split(';')[0] ?? '' } }
            : {}),
    });
    if (!result) throw new Error(`Lighthouse returned nothing for ${url}`);
    if (result.lhr.runtimeError) throw new Error(`${url}: ${result.lhr.runtimeError.message}`);
    return measureOf(result.lhr);
};

try {
    for (const { way, url } of servers) {
        const { accessibility, findings } = await run(way, url, ['accessibility']);
        const detail = findings.length > 0 ? ` (${findings.join(', ')})` : '';
        console.log(`${url}: accessibility ${Math.round(accessibility * 100)}${detail}`);
        if (accessibility < BUDGETS.accessibility)
            failures.push(`${url} accessibility ${Math.round(accessibility * 100)}${detail}`);

        const first = await run(way, url, ['performance']);
        const measures = [first];
        // A page that misses on timing is traced until there are three, and judged on the middle.
        if (timingMisses(first).length > 0)
            while (measures.length < TRACES) measures.push(await run(way, url, ['performance']));
        const judged = middle(measures);
        console.log(
            `${url}: performance ${Math.round(judged.performance * 100)}, largest paint ${Math.round(judged.paint)} ms, layout shift ${judged.shift.toFixed(3)}, script ${judged.script} bytes, style ${judged.style} bytes${measures.length > 1 ? `, the middle of ${measures.length}` : ''}`
        );
        const misses = [
            ...timingMisses(judged),
            ...(judged.script > LIMITS[way].script ? [`script ${judged.script} bytes`] : []),
            ...(judged.style > LIMITS[way].style ? [`style ${judged.style} bytes`] : []),
        ];
        if (misses.length > 0) failures.push(`${url} ${misses.join(', ')}`);
    }
} finally {
    await browser.close();
    for (const { server } of servers) server.close();
}

if (failures.length > 0) {
    console.error(`Short of the gate: ${failures.join('; ')}`);
    process.exit(1);
}
console.log('Both builds meet the gate.');
