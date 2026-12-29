# 9. The first HTML is rendered from the page at build time

**Status:** accepted

## Context

A device sends Faceplate's script whole and uncompressed on every visit, about 256 kB, so on a
phone the script arrives well after the HTML and the style. A first HTML that holds only waiting
lines leaves the visitor without the page meanwhile, and Lighthouse's simulation leaves a module
script off the largest paint's path when that paint is text in the first frame, so it reports a
load time that leaves the script out. The page's frame, its bar, the overview's section headings
and terms and the room each value takes, has to be in the first HTML, so the visitor sees the page
before the script and Lighthouse measures what they see. React then has to take that frame over in
place, since drawing it again with `createRoot` replaces the HTML's nodes and moves the largest
paint to React's own.

## Options

**A. A frame written by hand in `index.html`, with a test that it matches React's.** Rejected.
Hydration needs an exact match, so every change to the page would be made twice, once in the React
tree and once in the HTML, with fixed ids in place of `useId`, and the test would catch a drift only
after it was written.

**B. The frame rendered at build time from the same tree the entry hydrates.** Chosen.

## Decision

Option B. `src/app/page.tsx` exports the page's whole tree. A Vite plugin renders it in its loading
state with `react-dom/server`'s `renderToString` and puts it in place of a placeholder inside the
HTML's `#root`, in a build through Vite's `runnerImport` and in the dev server through its
`ssrLoadModule`, so the demo and every server get the same frame. The entry hydrates it with
`hydrateRoot`. `renderToString` keeps the text separators hydration needs, and `useId` stays,
since both renders run the same tree.

## Consequences

- Code in `src/app` touches no `window` or `document` as it is imported, since the build imports
  it in Node. A break fails the build loudly.
- The first load keeps the first HTML's two waiting statuses in the Model room, the same nodes
  through hydration, until the values or the failure draw. "Loading the device." shows only after
  Try again, so hydration never swaps the waiting line for one that restarts its wait.
- The extra's first HTML grew from 3,910 to 5,355 bytes, 1,879 gzipped.
- The overview's loading and loaded states are drawn by one component, so hydration and every
  later render keep each section, list, heading and term and change only what is inside each
  value. Its four sections, with every term and each value's room copy, grew the extra's first HTML
  to 8,402 bytes, 2,251 gzipped, from 5,302 and 1,845 on the page before them. A term the first
  HTML draws is the largest paint, in the first frame, at 1,651 milliseconds in Lighthouse's
  simulation. Drawn by React after the script, a term was the largest paint at 3,452 milliseconds
  against the 2,500 gate.
- A mismatch between the two renders shows as React's hydration error, which fails every browser
  test.

## How it is tested

- `e2e/first-html.spec.ts` holds the script back and checks the bar, the Device heading, the Model
  room and the theme switch keep their boxes and nodes as React hydrates, the waiting statuses stay
  the same nodes until the values draw, every section, list, heading and term the first HTML draws
  is the same node once the values draw, the status line says nothing on the first load, and the
  `noscript` line sits outside any busy part.
- `e2e/support.ts` fails a test on any error the page does not catch, a hydration mismatch included.

## Amendments

- December 29, 2026, with the Computers screen: every screen's file is rendered the same way, each
  with its own screen and title, by the one tree the page hydrates. The Computers screen's first
  HTML is its heading, a line saying what the screen does, the room's copy and the first load's
  waiting statuses, as the overview's is its terms and rooms.
