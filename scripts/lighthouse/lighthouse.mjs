/**
 * Lighthouse over the loaded page, in both builds, as a phone on a slow network loads it.
 *
 *   npm run lighthouse
 *
 * Runs after both builds. The extra is served as kvmd 4.248's nginx serves it, over HTTPS with
 * HTTP/1.1, whole, uncompressed and sent again on every visit, under `/extras/faceplate/` with the
 * stand-in on the same origin, and the stand-in's session cookie is passed in, so the audit measures
 * the page with the device's name and version drawn. Its certificate is made for the run and its
 * key never kept. The demo is served compressed, as a static host serves it. A run whose
 * `/api/info` did not answer 200, or that ended at another address than the one audited, measured
 * some other page, so it fails outright. Each trace prints its largest paint's element.
 *
 * Each must score a hundred for accessibility. Each must score at least ninety for performance,
 * paint its largest content and shift its layout within what a visit counts as good, and carry no
 * more script or style than the budgets module holds. One trace on a shared machine can be slow
 * for reasons of its own, so a page that misses on timing is traced twice more and judged on the
 * middle of the three. The page's failure draws after its failed request, which puts its largest
 * paint past the gate, so the browser tests hold that state instead.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

/**
 * The Computers screen on the V4 Plus, whose Switch reports ports, so its visit loads the entry
 * and the screen's chunk, and may carry both their limits.
 */
const COMPUTERS = {
    script: BUDGETS.extra.script.raw.limit + BUDGETS.computers.script.raw.limit,
    style: BUDGETS.extra.style.raw.limit,
};

/**
 * The first node a report's details name, by its selector and its markup.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
const nodeIn = (value) => {
    if (!value || typeof value !== 'object') return null;
    if ('type' in value && value.type === 'node' && 'snippet' in value)
        return String(value.snippet);
    for (const inner of Object.values(value)) {
        const found = nodeIn(inner);
        if (found) return found;
    }
    return null;
};

/**
 * The requests a report lists.
 *
 * @param {import('lighthouse').Result} report
 */
const requestsOf = (report) => {
    const details = report.audits['network-requests']?.details;
    return details && 'items' in details && Array.isArray(details.items) ? details.items : [];
};

/**
 * The status `/api/info` answered in a report, or null where the page never asked.
 *
 * @param {import('lighthouse').Result} report
 */
const infoStatusOf = (report) => {
    const info = requestsOf(report).find((request) => String(request['url']).endsWith('/api/info'));
    return info ? Number(info['statusCode']) : null;
};

/** @param {import('lighthouse').Result} report */
const measureOf = (report) => {
    const requests = requestsOf(report);
    /** @param {string} type */
    const bytes = (type) =>
        requests
            .filter((request) => request['resourceType'] === type)
            .reduce((sum, request) => sum + Number(request['transferSize'] ?? 0), 0);
    return {
        landed: report.finalDisplayedUrl,
        info: infoStatusOf(report),
        element: nodeIn(report.audits['lcp-breakdown-insight']?.details),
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

/**
 * A certificate for this run alone, made in a folder that is gone before the audit starts, so no
 * key is ever kept. A device serves its page over HTTPS, and setting up the connection is part of
 * what a phone waits for.
 */
const certificate = () => {
    const folder = mkdtempSync(join(tmpdir(), 'faceplate-lighthouse-'));
    try {
        const key = join(folder, 'key.pem');
        const cert = join(folder, 'cert.pem');
        execFileSync(
            'openssl',
            [
                ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1'],
                ...['-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'],
                ...['-keyout', key, '-out', cert],
            ],
            { stdio: 'ignore' }
        );
        return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
};

const tls = certificate();
const servers = /** @type {const} */ (['pikvm', 'static']).map((way) => {
    const server = way === 'pikvm' ? createBuildServer(way, tls) : createBuildServer(way);
    const scheme = way === 'pikvm' ? 'https' : 'http';
    return { way, server, url: `${scheme}://localhost:${PORTS[way]}${WAYS[way].prefix}` };
});
for (const { way, server } of servers)
    await new Promise((resolve) => server.listen(PORTS[way], 'localhost', () => resolve(null)));

const browser = await chromium.launch({
    channel: 'chromium',
    // The certificate is the run's own, so no authority vouches for it.
    args: [`--remote-debugging-port=${DEBUGGING}`, '--ignore-certificate-errors'],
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
        // The requests are listed in every run, so each is held to the page's answer from the API.
        onlyAudits: ['network-requests'],
        output: 'json',
        logLevel: 'error',
        ...(way === 'pikvm'
            ? { extraHeaders: { Cookie: SESSION_COOKIE.split(';')[0] ?? '' } }
            : {}),
    });
    if (!result) throw new Error(`Lighthouse returned nothing for ${url}`);
    if (result.lhr.runtimeError) throw new Error(`${url}: ${result.lhr.runtimeError.message}`);
    const measure = measureOf(result.lhr);
    if (measure.landed !== url)
        throw new Error(`${url} ended at ${measure.landed}, not the page audited`);
    if (way === 'pikvm' && measure.info !== 200)
        throw new Error(`${url}: /api/info answered ${String(measure.info)}, not 200`);
    return measure;
};

/**
 * One build's audit: accessibility once, then performance, traced again on a miss. Each miss is
 * added to `failures`.
 *
 * @param {Way} way
 * @param {string} url
 * @param {{ readonly script: number, readonly style: number }} limits
 */
const audit = async (way, url, limits = LIMITS[way]) => {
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
    for (const m of measures)
        console.log(
            `${url}: trace: largest paint ${Math.round(m.paint)} ms, its element ${m.element ?? 'not named'}, /api/info ${String(m.info)}`
        );
    const judged = middle(measures);
    console.log(
        `${url}: performance ${Math.round(judged.performance * 100)}, largest paint ${Math.round(judged.paint)} ms, layout shift ${judged.shift.toFixed(3)}, script ${judged.script} bytes, style ${judged.style} bytes${measures.length > 1 ? `, the middle of ${measures.length}` : ''}`
    );
    const misses = [
        ...timingMisses(judged),
        ...(judged.script > limits.script ? [`script ${judged.script} bytes`] : []),
        ...(judged.style > limits.style ? [`style ${judged.style} bytes`] : []),
    ];
    if (misses.length > 0) failures.push(`${url} ${misses.join(', ')}`);
};

try {
    for (const { way, url } of servers) {
        try {
            await audit(way, url);
            if (way === 'pikvm') await audit(way, `${url}computers.html`, COMPUTERS);
        } catch (error) {
            failures.push(error instanceof Error ? error.message : String(error));
        }
    }
} finally {
    await browser.close();
    for (const { server } of servers) server.close();
}

if (failures.length > 0) {
    console.error(`Short of the gate: ${failures.join('; ')}`);
    // On GitHub each failure is also an annotation, so the run's summary names it.
    if (process.env['GITHUB_ACTIONS'])
        for (const failure of failures) console.log(`::error title=Lighthouse::${failure}`);
    process.exit(1);
}
console.log('Both builds meet the gate.');
