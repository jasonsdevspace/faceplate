# 10. The device's state is one store kept by kvmd's event socket

**Status:** accepted

## Context

The dashboard shows the device's health, its services and each computer on its Switch, all of
which can change while a visitor watches. kvmd sends each part's whole state on `/api/ws` when a
socket opens, then what changed, and the screens to come each need some of it. A value read once
goes stale without saying so.

## Options

**A. One store, filled by `/api/info` and the socket's events, read by every screen.** Chosen.

**B. Each screen reads its endpoints on a timer.** Rejected. Each screen would lag behind a
device that already pushes its changes, and the device would answer the same reads many times
over.

**C. A typed model of each part, built as each event comes in.** Rejected. Each screen would wait
on a model of every part before it could read one field, and a field kvmd adds would need a model
change before any screen could read it.

## Decision

Option A.

- Every event merges into its part to the depth of kvmd's granularity tables, in
  `kvmd/apps/kvmd/info/__init__.py`, `kvmd/plugins/hid/__init__.py`,
  `kvmd/plugins/atx/__init__.py`, `kvmd/plugins/msd/__init__.py` and
  `kvmd/apps/kvmd/streamer/__init__.py`: two levels for `hid` and `msd`, one for the rest. A
  value below that depth replaces the old one whole. A part's change that reaches a new socket
  before its whole state is merged, never taken for the whole state.
- The store holds only what kvmd sent. A screen reads a field with the client's `field()`, and no
  screen writes into the store.
- One store and one link for each page load, owned above every screen. The Device section holds
  them for now, and they move above the screens once a second screen reads them.
- Where the socket stands is its own value beside the store, so any screen can show that the
  values may be out of date.
- A kvmd restart ends every session, so the page opens PiKVM's login after one, as the stock UI
  does. A dropped link keeps the session, and the page opens the socket again.
- The dashboard's socket opens with `stream=0`, so it is no viewer of the video. The console opens
  its own socket for the stream.
- Values that other users set, such as image and Switch port names, are read with `field()`,
  drawn as text, and put in an address only through `URLSearchParams`.

## Consequences

- A screen reads the device in one place, and a field kvmd adds reaches it with no change here.
- A field kvmd stops sending in a whole state stays in the store, since nothing in kvmd's events
  says a field was removed.
- The warning that the values may be out of date sits in the Device section for now, and becomes
  one notice for the whole page once screens below it add controls.

## How it is tested

- `src/app/tests/live.test.ts` holds the merge, the upkeep's timing and what it says, in Node on
  a fake clock and through both transports with both profiles.
- `e2e/live.spec.ts` holds a pushed event reaching the screen, the warning and each line said once
  and in order, a socket that holds again saying nothing, the keepalive past its deadline, and the
  login after a kvmd restart.
