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

- Every event merges into its part to the depth kvmd sends it at, from the granularity tables in
  `kvmd/apps/kvmd/info/__init__.py`, `kvmd/plugins/hid/__init__.py`,
  `kvmd/plugins/atx/__init__.py`, `kvmd/plugins/msd/__init__.py` and
  `kvmd/apps/kvmd/streamer/__init__.py`, and from the masks in `kvmd/apps/kvmd/switch/state.py`,
  which has none: two levels for `hid` and `msd`, one for the rest. A value below that depth
  replaces the old one whole. A whole state merges like any change, since kvmd adds a new socket to
  those it sends changes to before it sends the whole states, so a change can come first.
- `/api/info` answers in kvmd's legacy shape, which moves `health` and `system.platform` into
  `hw`. The client puts them back where the socket sends them, kvmd's `get_state_legacy` read in
  reverse, and keeps no `hw`, so the store fills its `info` from the one answer and the socket's
  `info` events replace it field by field. `/api/info?legacy=0` gives the socket's shape directly,
  but the stand-in serves by path alone and both profiles recorded the legacy answer, so reading it
  would take a new recording on both devices for the same fields.
- The overview says an alert on the status line when the store shows undervoltage or throttling
  start now, or a monitored fan fail or go unread. A value's first arrival, a whole state that
  brings the same value again and an end say nothing, since the overview compares the store before
  and after each change, and a load says nothing of the device's health, after Try again included,
  since the rows show it. kvmd polls the health and the fan apart, so two alerts can start a few
  milliseconds apart, and design-kit's `say` lets a part's new words replace its earlier ones, so
  two lines said in one moment would leave one heard. Starts within half a second of each other are
  said as one line, cause first, since too little power can cause throttling. The alerts speak
  through a `useStatus` part of their own, so a line the link says in the same moment, such as that
  Faceplate reconnected, is heard as well. An alert counts as said only once a line holds it, and
  is said again only after it has stayed off for 5 minutes from its last end, so a supply that
  flickers at kvmd's 5-second poll is said once, and a start that ended before its line was said
  leaves the next start to be said.
- The store holds only what kvmd sent. A screen reads a field with the client's `field()`, and no
  screen writes into the store.
- One store and one link for each page load. The overview owns them while it is the only screen
  that reads them, and they move above the screens when a second screen reads them. The overview
  hands the store up to the page as each load fills it, for the notice of a kvmd below the
  floor [record 5](0005-only-the-current-pikvm-os-is-supported.md) sets, and that notice reads the
  store and writes nothing.
- A notice known when the first HTML is drawn goes first in the body, as the demo's does. One known
  only once the device answers goes last, below the theme switch, so it moves nothing as it comes.
  Drawn above the Device section, it moved the theme switch at 320 and 1280 pixels at one and two
  times the text size.
- Where the socket stands is its own value beside the store, so any screen can show that the
  values may be out of date.
- The page pings every 5 seconds and counts a socket closed when a pong has not come in 10. It
  opens one again after 1 second, doubling to 8, and says the values may be out of date only once
  2 seconds pass with none holding, so a link back at its first try says nothing. The network
  coming back, or the page becoming visible, cuts a wait short.
- The first socket holds at the pong to its first ping, since `/api/info` has just filled the
  store. A later one holds once it has brought what kvmd's socket handler in
  `kvmd/apps/kvmd/server.py` sends every new socket, each part's whole state and each of `info`'s
  fields, and then the pong to a ping sent after the last of them. A part's whole state is known by
  the field only it holds, `enabled` for `hid`, `atx` and `msd`, `features` for `streamer` and
  `model` for `switch`, so a change that comes first never holds a socket early. A screen reads a
  part only once the store holds its whole state, by `hasWhole` on the same fields, so a change
  that comes first never draws a part from a store that holds only that change. `info` is counted
  by field, since kvmd sends its whole state one field to an event.
- A kvmd restart ends every session, so the page opens PiKVM's login after one, as the stock UI
  does. A dropped link keeps the session, and the page asks `/api/auth/check` before each new
  socket, since a browser shows a refused upgrade only as a close.
- The dashboard's socket opens with `stream=0`, so kvmd neither captures the screen for it nor
  counts it among the viewers other users see.
- Values that other users set, such as image and Switch port names, are read with `field()`,
  drawn as text, and put in an address only through `URLSearchParams`.

## Consequences

- A screen reads the device in one place, and a field kvmd adds reaches it with no change here.
- A field kvmd stops sending in a whole state stays in the store, since nothing in kvmd's events
  says a field was removed.
- The warning that the values may be out of date sits in the Device section while the overview is
  the only screen, and becomes one notice for the whole page once screens below it add controls, so
  a visitor sees it before acting on a value that may be stale. While it shows, it moves the Device
  section's values, the sections below them and the theme switch down.
- The notice for a kvmd below the floor sits below the theme switch, which the overview puts at
  1,613 pixels from the top at 320 pixels and one times the text, so on a phone it starts below the
  first screen at every text size. The badge after the kvmd version is what shows the warning in
  the first screen there, and the notice's level 2 heading is how a visitor finds its full words.
  The foot of the body moves down as screens arrive, so a notice drawn there sits further from the
  top with each one.
- kvmd sends every part's whole state and every `info` field to each new socket, a device with no
  Switch and no fan included, so no part stops coming while kvmd stays the same. A kvmd that
  stopped sending one would leave each later socket short of holding, and the page would say its
  values may be out of date until it loads again.

## How it is tested

- `src/app/tests/live.test.ts` holds the merge, the upkeep's timing and what it says, in Node on
  a fake clock and through both transports with both profiles.
- `e2e/live.spec.ts` holds a pushed event reaching the screen, the warning and each line said once
  and in order, a socket that holds again saying nothing, the keepalive past its deadline, a part
  whose whole state never came no longer busy once the link is lost, and the login after a kvmd
  restart.
- `src/app/tests/overview.test.ts` holds the overview reading a part only once its whole state has
  come and each rule of the alerts on a fake clock, and `src/app/tests/client.test.ts` holds
  `/api/info`'s legacy `hw` put back where the socket sends its fields.
- `e2e/overview.spec.ts` holds two alerts that start moments apart said as one line, cause first,
  beside the line that the link is back, with focus where it was, both when they start after that
  line and when they come with it.
- `e2e/floor.spec.ts` holds the notice drawn last, moving nothing as it comes at 320 and 1280
  pixels and one and two times the text size, and following a version the socket brings.
- `e2e/layout.spec.ts` holds the page inside its column with the warning and the notice for an old
  kvmd shown, at 320 and 1280 pixels and one and two times the text size.
- No screen puts a value other users set in an address yet, so no test holds the
  `URLSearchParams` rule.

## Amendments

- December 29, 2026, with the Switch scenes: the stand-in serves a read by its path alone, and
  record 11 keys a scene by its query as well, so reading `/api/info?legacy=0` would still take a
  new recording on both devices.
- December 29, 2026, with the Computers screen: the load, the store and the link sit above the
  screens, in the frame, so a screen change keeps the socket and the values. The warning that the
  values may be out of date is one callout at the top of the body, above whichever screen is open,
  which the consequences above foresaw for a screen with controls. While the socket is not holding,
  every control that would act on what the store shows is off, and no request goes out.
