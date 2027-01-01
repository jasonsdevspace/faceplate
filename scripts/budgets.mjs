/**
 * The byte and load budgets, read by the build-output test and the Lighthouse audit, each with the
 * size it measured when it was set.
 *
 * kvmd's nginx turns on no compression and sends every file with `Cache-Control: no-store`, so a
 * device sends the extra whole on every visit, and the extra is held raw as well as at gzip's
 * level 6. The demo is served compressed by a static host, so it is held as it travels. A budget
 * is raised only by the owner's call, with the new size it measured beside it.
 */

/** @typedef {{ readonly limit: number, readonly measured: number }} Budget */

export const BUDGETS = {
    extra: {
        script: {
            raw: { limit: 265_000, measured: 263_070 },
            gzip: { limit: 85_000, measured: 82_833 },
        },
        style: {
            raw: { limit: 160_000, measured: 143_125 },
            gzip: { limit: 22_000, measured: 19_425 },
        },
    },
    /**
     * The Computers screen's chunk, which loads only once a Switch reports ports, in the extra and
     * the demo alike, held raw and at gzip's level 6 as the extra is.
     */
    computers: {
        script: {
            raw: { limit: 5000, measured: 4358 },
            gzip: { limit: 2500, measured: 2174 },
        },
    },
    demo: {
        script: { gzip: { limit: 90_500, measured: 89_806 } },
        style: { gzip: { limit: 22_000, measured: 19_425 } },
    },
    /** The largest paint a visit counts as good, in milliseconds, for both. */
    largestPaint: 2500,
    /** The layout shift past which a visit no longer counts as good, for both. */
    layoutShift: 0.1,
    /** The lowest Lighthouse scores either may have. */
    performance: 0.9,
    accessibility: 1,
};
