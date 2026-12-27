# 6. The pieces design-kit lacks are built in Faceplate first

**Status:** accepted

## Context

design-kit has most of the pieces a PiKVM UI needs, such as an app frame, tabs, a button grid,
dialogs, menus, badges and a status line. It lacks a few, above all a remote screen that captures
the keyboard and pointer. The usual order is a design-kit issue and a release before the app that
needs the piece, and the app's issue blocked until then. design-kit serves sites beyond these
projects, so what it takes in should be shaped by real use, and Faceplate is the first app to need
these pieces.

## Options

**A. A design-kit issue and release before each screen that needs a new piece.** Rejected. Each
piece would be designed before any screen had used it, and the console alone would wait on several
design-kit releases.

**B. Build the piece in Faceplate, and weigh it after each phase.** Chosen.

## Decision

Option B. A piece design-kit lacks is built in Faceplate under Faceplate's own class prefix, never
`dk-`, so it is never taken for a design-kit piece. It is built to design-kit's conventions: tokens
only, rules with no weight, keyboard, screen reader and forced colors, and 320 pixels to a wide
screen. Each one has an entry in [the ledger](../design-kit-gaps.md). After each phase the ledger
is read, and a piece that should move becomes a design-kit issue, with Faceplate's code as its
start. The entry links that issue, and Faceplate's version stays until the piece ships in
design-kit.

## Consequences

- Faceplate's screens are not held for design-kit releases.
- Each piece lives in Faceplate between reviews, so a fix to it is made here until it moves.
- A piece built to design-kit's conventions moves with little rewriting, and one that is not costs
  a rewrite at the move.
- A piece that design-kit already covers, once checked, leaves the ledger, and Faceplate uses
  design-kit's.

## How it is tested

- The ledger, read at each phase's review, with each entry's outcome and the date it was last
  weighed.
