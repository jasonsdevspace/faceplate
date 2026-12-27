# 6. The pieces design-kit lacks are built in Faceplate first

**Status:** accepted

## Context

design-kit has most of the pieces a PiKVM UI needs, such as an app frame, tabs, a button grid,
dialogs, popovers, badges and a status line. It lacks a few, above all a remote screen that captures
the keyboard and pointer. The usual order is a design-kit issue filed first, the app's issue blocked
by it, and any workaround the app carries meanwhile tracked by that issue. design-kit serves sites
beyond my own, so what it takes in should be shaped by real use, and Faceplate is the first app to
need these pieces.

## Options

**A. A design-kit issue filed before each screen that needs a new piece, with the screen held for
its release or Faceplate's piece tracked as its workaround.** Rejected. Each issue would be written
before any screen had shown the piece's shape, and the console alone would wait on several
design-kit releases.

**B. Build the piece in Faceplate, and weigh it after each phase.** Chosen.

## Decision

Option B. A piece design-kit lacks is built in Faceplate under Faceplate's own class prefix, never
`dk-`, so it is never taken for a design-kit piece. It is built to design-kit's conventions: tokens
only, rules with no weight, keyboard, screen reader and forced colors, and 320 pixels to a wide
screen at one to two times the text size and under WCAG text spacing. Each one has an entry in [the
ledger](../design-kit-gaps.md). After each phase the ledger is read, and a piece that should move
becomes a design-kit issue, with Faceplate's code as its start. The entry links that issue, and
Faceplate's version stays until the piece ships in design-kit.

## Consequences

- Faceplate's screens are not held for design-kit releases.
- Each piece lives in Faceplate between reviews, so a fix to it is made here until it moves.
- A piece built to design-kit's conventions moves with little rewriting, and one that is not costs
  a rewrite at the move.
- A piece that design-kit already covers, once checked, keeps its entry with that outcome, and
  Faceplate uses design-kit's.

## How it is tested

- The ledger, read at each phase's review, with each entry's outcome and the date it was last
  weighed.
