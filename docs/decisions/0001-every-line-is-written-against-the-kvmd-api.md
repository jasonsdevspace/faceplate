# 1. Every line is written against the kvmd API, under MIT

**Status:** accepted

## Context

PiKVM's own web UI is plain JavaScript in the kvmd repository, under GPL-3.0. Faceplate replaces
that UI with one built on design-kit, the design system Faceplate draws its pieces from, which is
under MIT. Code taken from the stock UI, or rewritten from it line by line, would bring its license
with it, and the whole of Faceplate would have to be GPL-3.0. The kvmd API is documented and covers
everything the stock UI does, from status and snapshots to keyboard and mouse, the virtual drive,
ATX power and the PiKVM Switch.

## Options

**A. Reuse the stock UI's code.** Rejected. The console's stream and keyboard handling are already
written there, and the protocol's corners are already solved. But Faceplate would become GPL-3.0,
and design-kit's pieces could never move the other way without the same license.

**B. Write every line against the API.** Chosen.

## Decision

Option B. Faceplate is MIT, and every line of it is written from the API's documentation and what
the API answers. Where the documentation stops, as with the keyboard and mouse messages on the
WebSocket and video over WebRTC, the protocol is learned by reading the stock UI and kvmd as a
source of facts: message names, fields and the order they come in. No code is copied or
paraphrased from either, and the extra's nginx file is written fresh rather than adapted from
another extra's.

## Consequences

- The license stays MIT, so a piece built here can move into design-kit as it stands.
- The console's stream and input are written from scratch, which is the largest piece of work in
  the project.
- Reading the stock UI to learn a message's shape is allowed, so each pull request that does it
  says which facts it took, and from where.
- This is the decision hardest to undo. Code copied into a commit stays in the history after it is
  removed, so the line is held before a merge, never after.

## How it is tested

- Review of each pull request. Copied source is not a dependency, so no tool that reads the
  lockfile or the licenses can find it.
- `LICENSE` holds the MIT license, and `package.json` names it.
