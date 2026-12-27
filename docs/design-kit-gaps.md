# The pieces design-kit lacks

Faceplate draws its screens from design-kit, the design system its pieces come from, and builds a
piece here only where design-kit has none that fits, as [record
6](decisions/0006-the-pieces-design-kit-lacks-are-built-in-faceplate-first.md) sets out. This
ledger holds an entry for each such piece, so that after each phase the pieces can be weighed for a
move into design-kit with what each would cost.

## How an entry is weighed

At each phase's review, each entry is read and given an outcome:

- **A gap.** design-kit has nothing that fits, and the piece stays here.
- **Covered by design-kit.** A design-kit piece does the job once checked, and Faceplate uses it.
- **Unchecked.** A design-kit piece may do the job, and has not been tried against it, so the
  entry is not yet taken for a gap.
- **Moving.** The piece should be design-kit's, and its design-kit issue is filed, with
  Faceplate's code as the start.

A piece moves when another app would use it, when the platform or the leading libraries, such as
React Aria and Radix, handle the same job, and when a generic piece can be drawn apart from kvmd's
protocol. Its bytes count against design-kit's size budgets, so the entry gives them once it is
built.

Each entry says what the piece does, the closest design-kit piece and why it falls short, where
Faceplate's version lives, whether another app would use it, what ties it to React or to kvmd, what
a move would take, its design-kit issue once filed, and its outcome and the date it was last
weighed. Once its piece is built, an entry also gives its gzipped bytes and the tests that hold it
to design-kit's conventions. A field with nothing to say yet is left out.

## A remote screen

- **What it does.** Shows the device's video and captures the keyboard and pointer while it has
  focus, with a way out by keyboard and a status that screen readers announce.
- **Closest design-kit piece.** None. design-kit's pieces take input for the page itself, and none
  hands every key, the system shortcuts included, to another computer.
- **Where it lives.** The console screen.
- **Another app.** Any remote desktop or KVM in a browser would use it. The browser's Keyboard Lock
  and Pointer Lock APIs are the platform's part of the job, and neither React Aria nor Radix has
  such a piece.
- **Ties.** The video and the input messages are kvmd's protocol. A generic piece would stop at the
  surface: focus, capture, the way out and the status, with the stream and the messages left to the
  app.
- **What a move would take.** The surface drawn apart from the kvmd adapter, and design-kit's
  hand checks with a screen reader on each platform.
- **Outcome.** A gap, as of December 27, 2026.

## A status light

- **What it does.** Shows a device's state, such as online, busy or off, in a form that does not
  rely on color alone.
- **Closest design-kit piece.** The badge, which may already do this with its tones and its text.
- **Where it lives.** The dashboard.
- **Another app.** Most dashboards show a state like this.
- **Ties.** None to kvmd beyond the states it is given.
- **What a move would take.** A check that the badge does not already cover it.
- **Outcome.** Unchecked against the badge, as of December 27, 2026.

## A grid of screen thumbnails

- **What it does.** Shows a snapshot of each computer on the PiKVM Switch, with a way to pick one.
- **Closest design-kit piece.** The button grid, which may hold the thumbnails as its buttons.
- **Where it lives.** The dashboard.
- **Another app.** A gallery or a switcher of any kind.
- **Ties.** The snapshots come from kvmd's API, and the grid needs only their images and names.
- **What a move would take.** A check that the button grid does not already cover it.
- **Outcome.** Unchecked against the button grid, as of December 27, 2026.

## An on-screen keyboard

- **What it does.** Sends keys a visitor's own keyboard cannot, such as a system shortcut, or any
  key from a phone.
- **Closest design-kit piece.** The button grid, which may lay out the keys.
- **Where it lives.** The console screen.
- **Another app.** A remote desktop, or a kiosk with no keyboard.
- **Ties.** The keys go out as kvmd's input messages, which the app sends.
- **What a move would take.** A check that the button grid does not already cover it.
- **Outcome.** Unchecked against the button grid, as of December 27, 2026.
