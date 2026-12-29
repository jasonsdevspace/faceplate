# 12. Each screen is a file of its own in the extra's folder

**Status:** accepted

## Context

The dashboard gains screens beside the overview, starting with the Computers screen on the PiKVM
Switch. Each needs an address a visitor can come back to and the README can link, with Back,
Forward and reload working. Faceplate installs as an extra with no route of its own, so kvmd's
nginx serves only the files in its folder and has no fallback to one page for any path. Record 9
renders the first HTML from the page so a visitor sees the screen before the script.

## Options

**A. One file per screen in the extra's folder, each with its own first HTML.** Chosen.

**B. A query on the one file.** Rejected. The first HTML would draw the overview on every address,
so a reload of another screen would show the overview until the script swapped it.

**C. A hash.** Rejected. It has B's first HTML, and the skip link's hash would replace the
screen's.

**D. A folder for each screen.** Rejected. Every relative address the page computes would depend on
the depth of the address it is on, and would change as the page moved between screens.

## Decision

Option A. Each screen is a file beside `index.html`, the overview's, such as `computers.html`. The
build renders each file's first HTML from the page's tree with that screen, and writes its title.
The page draws a screen change in place, by `history.pushState`, and reads `popstate` for Back and
Forward, moving focus to the new screen's heading either way. A press that asks for a new tab is
the browser's. A screen a device cannot show, such as the Computers screen with no Switch, gives
way to the overview by `history.replaceState`.

## Consequences

- A reload opens the screen it left, with its own first HTML.
- Each screen adds a file to the extra, about 7 kB, sent only when it is opened.
- The store and the socket outlive a screen change, since the page never reloads for one.
- A screen's code that only a device with the hardware needs is a chunk. Vite's helper for a
  dynamic import, 1,873 bytes, then sits in the entry every device sends, whether or not it has a
  Switch. With the tab bar and the load above the screens, the entry grew by 7,262 bytes raw, to
  263,070. The extra's raw limit rose from 260,000 to 265,000 for the helper.
- The demo keeps its recorded scenes out of its entry, in a chunk of their own, built from
  `v4plus-scenes.json`, that it loads on its first request that is not a GET, so a recording adds to that file and not to every visit. The
  next screen's scenes go into the same file.
- A screen whose content waits for the device draws a line of its own in its first HTML, so its
  largest paint does not wait for the data. The Lighthouse audit of the extra's Computers address holds
  it.
- Each file's source is the same shell, so a test holds the shells equal.
- Addresses end in `.html`, which the README's links show.
- kvmd's login opens the PiKVM's start page, so a signed-out visit to any screen's address lands
  there after signing in.

## How it is tested

- `e2e/screens.spec.ts` holds each screen's address, Back and Forward, a reload on each screen,
  focus on the new screen's heading after a tab press, a press with a modifier or a middle click
  left to the browser, each file's `<title>`, and the overview in place of the Computers screen on
  the V2.
- `e2e/computers.spec.ts` holds focus on the heading of the screen Back and Forward open.
- `e2e/first-html.spec.ts` holds the Computers file's first HTML kept through hydration.
- `scripts/build-output.test.ts` holds both files built from one shell and loading the same entry
  and style, each file's `<title>`, no other HTML file, the Computers chunk as the extra's one other
  script and within its own budgets, and every scene out of the demo's entry, in the one other
  chunk.
- `npm run lighthouse` audits the Computers address on the V4 Plus.
