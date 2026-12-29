# 11. The stand-in replays recorded scenes for the dashboard's actions

**Status:** accepted

## Context

The stand-in answers each read with what the test devices answered while idle. The dashboard's
screens also act, starting with switching the active port on the PiKVM Switch, and what kvmd
answers, which events follow and what later reads say decide what a screen can show. A screen
tested against a device that never changes would meet its first real answer on a device.

## Options

**A. Recorded scenes.** Chosen. Each action is recorded on the devices with the state it started
from, its answer and the events that followed, with their times.

**B. A model of kvmd's Switch.** Rejected. It would answer any port from any state, but it would
be code to keep correct against each kvmd release, and its answers would be what kvmd's source
says rather than what a device did.

**C. Answers for reads alone.** Rejected. It costs nothing, but it leaves the screen's one
action, and the seconds a device takes to carry it out, untested until a device.

## Decision

Option A.

- A scene is keyed by its request's method, path and query and by the fields of the answers it
  started from, and answers with its recorded answer, then sends its events to every open socket
  at their recorded times. A request sent while a scene's events are still coming is matched
  against the state they will leave, as kvmd carries out a command behind the one before it. A
  read is still served by its path alone, as record 10's amendment says.
- Each event a scene sends is merged into its endpoint's answer and into the opening event of its
  type, to the depth record 10's store merges it, so a later read and a socket opened later see
  the state the device reported after it. The recordings show the merge equals what the device
  answered after.
- A request no scene holds answers 501 `NotRecordedError`, an answer no kvmd sends, so a missing
  recording shows itself. Its answer is recorded on a device, never written from kvmd's source.
- Events no action caused, such as `info`'s readings every few seconds, are left out of a scene.
- Each profile's online answers are merge patches over its idle ones, and one setting,
  `STAND_IN_STREAM`, chooses between them. The demo stays idle.
- Known difference from the device: the snapshot answers 503 in both settings, since no picture
  of a real screen is kept, where an online device answers with a frame.

## Consequences

- The demo grows by 1,040 bytes, to 87,429 of its 90,000, and the extra not at all.
- An instance of the stand-in holds state, the answers and opening events as its scenes have left
  them, so a test that plays a scene makes its own, and a server that stops stops its scenes.
- Each new action, and each port or state a screen can reach, is a recording on a device before a
  screen is built on it.
- Replay takes the device's own time, up to 4.3 seconds, so a test steps a fake clock or waits
  on the result.
- The merge depths live in the core and in the page's store, and a test holds the two equal.

## How it is tested

- `src/stand-in/tests/scenes.test.ts` holds each scene's answer, its events at their times and
  not before, the state after, a later socket's opening, the refusals, the answer to a scene not
  recorded, the snapshot and the online answers, for every profile and setting.
- `src/stand-in/tests/profiles.test.ts` holds that no two scenes share a request and a state.
- `scripts/stand-in-server.test.ts` holds a scene's events reaching every open socket through the
  Node server and none reaching a closed one, and it and `scripts/stand-in-plugin.test.ts` hold
  each value of `STAND_IN_STREAM` for each profile.
- `src/app/tests/scenes.test.ts` holds a scene reaching the page's store through the demo's
  transport, a closed `InPageSocket` hearing none of it, and the two depth tables equal.
- `npm run test:real-values` holds every scene and online answer free of the devices' real
  values, and `src/stand-in/tests/profiles.test.ts` holds their addresses to documentation and
  loopback ones.
