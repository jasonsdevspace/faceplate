# 7. The stand-in reaches the page through the transport it is handed

**Status:** accepted

## Context

The page is developed and tested away from a PiKVM, against the stand-in for the kvmd API that
replays answers recorded from the test devices. The dev server, the preview, the browser tests and
the public demo each need the stand-in to answer the page, and the extra a device runs must ship
none of it. The page's API client is the code that matters most to test, so whatever answers in
place of a device should reach that same client, with no path of the client's own for it.

## Options

**A. Mock Service Worker 3.0.10, answering the page's requests from a service worker.**
Rejected. Built on the same page and profiles:

- It added 164.6 kB gzipped to the demo, against 4.2 kB for the stand-in's core inside the page.
- Its cookie login worked in the browser only with two workarounds in the handler, so the core's
  own cookie check never ran. It kept the `HttpOnly` token in `localStorage`, where page script can
  read it, and the browser held no cookie at all.
- It could serve only the demo's build, so the browser tests could not drive the extra's own files,
  and Playwright's `page.route` never saw a request it answered.
- It left a service worker and an origin-wide `localStorage` entry in a visitor's browser, and the
  page stayed blank where service workers are blocked.

**B. The client takes its transport as a value, and the stand-in answers through it.** Chosen.

## Decision

Option B. The API client is handed a `fetch`, a socket opener and the base its `api/` paths are
read against, and knows nothing of who answers. On a device, and in the dev server, the preview and
the browser tests of the extra, the transport is the browser's own, with the session in kvmd's `HttpOnly`
cookie. The dev and preview servers mount the stand-in's Node adapter through a small Vite plugin,
so the page, the API and the cookie share one origin, and the plugin puts the page behind a login
as kvmd's nginx does. In the demo the transport is the stand-in's core inside the page, with kvmd's
login headers on each request and a socket that replays the profile's events, so nothing goes to
the network. Of the code a browser loads, only the demo's, in `src/demo/`, imports the stand-in.

## Consequences

- The extra and the demo are one page with two entries, and the demo carries the core, about 4 kB
  gzipped.
- The demo logs in by kvmd's headers rather than its cookie, which is harmless since the demo has
  no login page, and its policy allows no connection at all.
- The browser tests drive the extra's own built files, and can answer or refuse any request the
  page makes.
- The transport is the only seam between the page and whatever answers it. Video and snapshots will
  each add a member to it, and will change both builds' policies.
- The dev and preview servers' `/login` logs in at once and returns to the page, a convenience of
  their own, since kvmd's login opens the start page.

## How it is tested

- `src/app/tests/client.test.ts` reads both profiles through the demo's transport and through the
  stand-in's Node server with its cookie, with the same client the extra ships.
- `src/app/tests/live.test.ts` reads both profiles' opening events and their pings and pongs
  through the same two transports, an ended session through both, and a dropped link through the
  stand-in's Node server, with the store and its upkeep the extra ships.
- `scripts/stand-in-plugin.test.ts` holds the dev and preview servers' login, cookie, API and
  socket on one origin, a return address that never leaves the page, and a raw path that resolves
  into `/api/`, which the stand-in answers and never the page.
- `scripts/build-output.test.ts` fails if the extra holds any mark of the stand-in, and checks the
  demo holds each mark its login and the V4 Plus profile carry.
- `scripts/lint.test.ts` holds the lint rule that refuses an import of the stand-in or the demo from
  the page's code.
- `e2e/page.spec.ts` drives the extra behind the stand-in's login and the demo at a path of its own.

## Amendments

- December 29, 2026, with the Switch scenes: `src/app/tests/scenes.test.ts` holds a recorded
  scene's events reaching the store through the demo's transport, to every socket open and none
  closed.
