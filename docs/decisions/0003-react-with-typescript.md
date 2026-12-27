# 3. The UI is written in React with TypeScript

**Status:** accepted

## Context

Faceplate's screens are drawn from design-kit's pieces, and design-kit ships React components and
hooks beside its sheets. The dashboard updates live from kvmd's event WebSocket, so most of a
screen redraws as the device's state changes. The console is the exception: its video and its
pointer events arrive many times a second.

## Options

**A. Plain JavaScript, as PiKVM's own UI is written, or plain TypeScript.** Rejected. It ships no
runtime, but every screen would redraw by hand as the state changes, and design-kit's React
components could not be used.

**B. Preact.** Rejected. It keeps React's model with a much smaller runtime, but design-kit's
components are built and tested against React, and a compatibility layer would sit between them.

**C. React with TypeScript.** Chosen.

## Decision

Option C. Faceplate is React with TypeScript, under the shared strict TypeScript config, and draws
design-kit's React components where they fit. The console's video and full-rate pointer events stay
outside React's state, handled by the elements they arrive on.

## Consequences

- React's runtime ships in every page.
- design-kit's components are used as its other apps use them, so a piece built here is written as
  a design-kit component would be.
- The console's hot path is written apart from the rest, so it does not redraw a screen for each
  frame or each movement of the pointer.

## How it is tested

- `npm run type-check` holds the repository's TypeScript to the shared strict config.
- `npm run lint` refuses type assertions and non-null assertions in TypeScript.
