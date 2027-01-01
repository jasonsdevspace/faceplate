# The pieces design-kit lacks

Faceplate builds its screens from my design system, design-kit, and builds a piece here only where
design-kit has none that fits, as [record
6](decisions/0006-the-pieces-design-kit-lacks-are-built-in-faceplate-first.md) sets out. This
ledger holds an entry for each such piece, so that after each phase the pieces can be weighed for a
move into design-kit with what each would cost.

## How an entry is weighed

At each phase's review, each entry is read and given an outcome:

- **A gap.** design-kit has nothing that fits, and the piece stays here.
- **Covered by design-kit.** A design-kit piece does the job, and Faceplate uses it.
- **Unchecked.** A design-kit piece may do the job, and has not been tried on a screen.
- **Moving.** The piece should be design-kit's, and its design-kit issue is filed, with Faceplate's
  code as the start.
- **Moved.** The piece ships in design-kit, and Faceplate uses design-kit's.

A piece moves when another app would use it, when the platform or the leading libraries, such as
React Aria and Radix, handle the same job, and when a generic piece can be drawn apart from kvmd's
protocol. Its bytes count against design-kit's size budgets.

Each entry says what the piece does, the closest design-kit piece and where it falls short, where
Faceplate's version lives, whether another app would use it, what ties it to React or to kvmd, what
a move would take, its design-kit issue once filed, and its outcome with the date it was last
weighed. Once its piece is built, an entry also gives its gzipped bytes and the tests that hold it
to design-kit's conventions.

## A remote screen

- **What it does.** Shows the device's video and captures the keyboard and pointer while it has
  focus, with a way out by keyboard and a status that screen readers announce.
- **Closest design-kit piece.** None. design-kit's pieces take input for the page itself, and none
  hands every key, the system shortcuts included, to another computer.
- **Where it lives.** The console screen.
- **Another app.** Any remote desktop or KVM in a browser would use it. The browser's Keyboard Lock
  and Pointer Lock APIs are the platform's part of the job, and neither React Aria nor Radix has
  such a piece.
- **Ties.** None to React beyond its own component. The video and the input messages are kvmd's
  protocol. A generic piece would stop at the surface: focus, capture, the way out and the status,
  with the stream and the messages left to the app.
- **What a move would take.** The surface drawn apart from the kvmd adapter, and design-kit's
  hand checks with a screen reader on each platform.
- **Outcome.** A gap, as of December 29, 2026.

## A status light

- **What it does.** Shows a device's state, such as online, busy or off, in a form that does not
  rely on color alone.
- **Closest design-kit piece.** The badge, whose words say what it means, never its color alone,
  and which forced colors draw as an edge around the words. A page sets its colors for each state
  by a class of its own. A change of state is announced through the status line.
- **Where it lives.** The overview, as design-kit's `dk-badge` with `fp-warning` for a state that
  needs care and `fp-danger` for a danger now, beside words that say the state.
- **Another app.** Most dashboards show a state like this.
- **Ties.** None to React or to kvmd beyond the states it is given.
- **What a move would take.** Nothing, since the badge and the status line cover it.
- **Bytes.** 170 bytes of the extra's style, 44 gzipped, the two classes in `src/app/faceplate.css`
  that set the badge's tones.
- **Tests.** `e2e/overview.spec.ts` holds each badge and its words inside its room, drawn with an
  edge in forced colors and with no axe findings in light, dark and forced colors, at 320 pixels at
  one and two times the text size and at 1280. `src/app/tests/overview.test.ts` holds each state's
  words and badge.
- **Outcome.** Covered by design-kit, as of December 29, 2026.

## A grid of screen thumbnails

- **What it does.** Shows each computer on the PiKVM Switch, with its state and a way to pick one.
- **Closest design-kit piece.** Tiled rows, `dk-rows-tiles`, with one `dk-button` in each tile's
  `dk-row-actions` group. design-kit's button draws the computer in use by `current`, as a place,
  with `aria-current` and `Highlight` in forced colors, and a switch under way by `busy`, which says
  its words once the wait is long and stops a second press. A tile that is itself a button has
  neither state, so each tile holds a button instead. A snapshot of each port that refreshes in
  place is unchecked, since kvmd gives a snapshot of the active port alone.
- **Where it lives.** The Computers screen, in `src/app/computers.tsx` and `src/app/tile.tsx`, as
  design-kit's tile with actions written as its reference writes it, with no rule of Faceplate's
  own.
- **Another app.** A gallery or a switcher of any kind.
- **Ties.** None to React. The ports' state and the switch come from kvmd's API, and the tiles need
  only their names, words and buttons.
- **What a move would take.** Nothing, since the tile with actions and its button cover the words
  and the switch.
- **Bytes.** None of Faceplate's own style, since the rules are design-kit's. The Computers chunk
  is 2,174 bytes gzipped.
- **Tests.** `e2e/computers.spec.ts` holds each button's name, the port in use by `aria-current`,
  the busy button, focus kept through a switch, and no axe findings in light, dark and forced
  colors. `e2e/layout.spec.ts` holds the tiles inside the body with no sideways scroll at 320 and
  1280 pixels, at one and two times the text size and under WCAG text spacing.
- **Outcome.** Covered by design-kit, as of December 29, 2026, with the snapshot that refreshes in
  place unchecked until the console brings pictures.

## An on-screen keyboard

- **What it does.** Sends keys a visitor's own keyboard cannot, such as a system shortcut, or any
  key from a phone.
- **Closest design-kit piece.** The button grid, a pad of plain keys and toggles, which can hold
  the keys and the modifiers that stay down. Where it falls short is that its cells share one
  size, while a keyboard's rows hold keys of different widths, such as Shift and the space bar.
- **Where it lives.** The console screen.
- **Another app.** A remote desktop, or a kiosk with no keyboard.
- **Ties.** None to React. The keys go out as kvmd's input messages, which the app sends.
- **What a move would take.** Cells of different widths in the button grid, with the arrow keys
  moving between rows of uneven length.
- **Outcome.** Unchecked against the button grid, as of December 29, 2026.

## A loading line over its room copy

- **What it does.** Holds a part's loading line over the room copy of what is coming, so the part
  keeps the same room while it waits as once its content comes, and nothing after it moves, while
  the copy is the tallest of what the room holds.
- **Closest design-kit piece.** A `dk-room` around a `dk-room-copy` and a `dk-loading` line or the
  first HTML's `dk-waiting` statuses, from design-kit 0.9.25. Before that release a copy and a line
  stood one after another in flow, so the part's room grew by the line while it waited, as
  [jasonsdevspace/design-kit#1712](https://github.com/jasonsdevspace/design-kit/issues/1712)
  tracked. A later waiting status also kept its room while hidden, so under WCAG text spacing the
  first HTML's two waiting lines outgrew the list, as
  [jasonsdevspace/design-kit#1713](https://github.com/jasonsdevspace/design-kit/issues/1713)
  tracked.
- **Where it lives.** Each of the overview's value rooms, in design-kit's `dk-room` written as its
  reference writes it, in place of the `fp-kept-room` rules Faceplate carried before. The Model
  room holds the first HTML's statuses, and each other section's first room its loading line. The
  Model room's copy holds the reload line in the status's own markup, a `dk-loading` line in a
  `dk-waiting`, since held as plain words it was shorter than the line under WCAG text spacing at
  320 pixels and twice the text, and the theme switch moved 64 pixels when the line came. Each other
  section's first room draws its copy in the loading line's own markup, a `dk-loading` paragraph,
  since as plain words it was shorter than the line under WCAG text spacing, and the theme switch
  moved 64 pixels at 1280 pixels as the values came. The Computers screen's room holds the first
  HTML's statuses on a first load and a `dk-loading` line, "Loading the computers.", after that,
  both in design-kit's markup.
- **Another app.** Any app that loads data into a part that has to hold its room meanwhile.
- **Ties.** None to React or to kvmd.
- **What a move would take.** Nothing, since it shipped in design-kit 0.9.25.
- **Bytes.** None of Faceplate's own, since the rules are design-kit's and count against its
  budgets.
- **Tests.** `e2e/layout.spec.ts`, on both Playwright profiles: the theme switch's top does not move
  when the list arrives on the first load at one and two times the text size, nor at 320 pixels at
  twice the text size under WCAG text spacing, on the first load and on a load after Try again,
  where the page's fit is checked too. There, with the script blocked, it does not move as the
  reload line shows either, and the reload line is no taller than the room copy. The fit is also
  checked at 320 and 1280 pixels, at one and two times the text size, in both themes and in forced
  colors. The Computers screen's describe in `e2e/layout.spec.ts` holds the theme switch still from
  the first HTML's statuses through "Loading the computers." to the ports, and
  `e2e/first-html.spec.ts` keeps the Computers file's waiting statuses through hydration.
- **Outcome.** Moved, as of December 29, 2026.

## A room that keeps its height once its part comes

- **What it does.** Keeps a room's copy once its part comes, so a value shorter than the longest
  words it can take leaves its row as tall as before, and nothing below it moves as the values
  arrive.
- **Closest design-kit piece.** A `dk-room` marked `dk-room-keep-copy`, from design-kit 0.9.26,
  which keeps its copy once its part comes and draws the two in one place. Before that release the
  room took its copy away once its part came, so a value shorter than its copy shrank its row and
  moved everything below it up. In the overview's first prototype six of eight cases moved, by 24
  to 505 pixels.
- **Where it lives.** Each of the overview's value rooms and the Computers screen's room, in
  design-kit's `dk-room-keep-copy` written as its reference writes it, from the first HTML on, in
  place of the copy Faceplate left beside each value on 0.9.25. Each value is one `span` after its
  copy, since the room draws the copy and one element in one place, and a copy that holds a badge is
  drawn in the badge's own markup, so it is as tall as the value under every font and text setting.
  The Computers screen's room keeps four tiles as its copy, `TilesCopy` in `src/app/tile.tsx`, and
  the ports sit with the danger callout in one `dk-stack` in `src/app/computers.tsx`, as does the
  chunk's failure box, `Opened` in `src/app/App.tsx`.
- **Another app.** Any page whose parts hold data of differing length, such as a dashboard of
  values. design-kit's own site header keeps a copy beside what it sizes, and web.dev's guide to
  layout shift recommends keeping a placeholder's space once content loads.
- **Ties.** None to React or to kvmd.
- **What a move would take.** Nothing, since it shipped in design-kit 0.9.26.
- **design-kit issue.**
  [jasonsdevspace/design-kit#1724](https://github.com/jasonsdevspace/design-kit/issues/1724).
- **Bytes.** None of Faceplate's own style, since the rules are design-kit's and count against its
  budgets. Each room's
  copy is in the first HTML, part of the overview's 3,100 bytes there. The Computers screen's tile
  copy is 111 bytes of the scripts, gzipped, measured by cutting it from a build, since without it
  the main script is 219 bytes smaller and the Computers chunk 108 larger as the tile moves there.
  It is 175 of the Computers file's 2,038 gzipped bytes of first HTML.
- **Tests.** `e2e/layout.spec.ts`, on both Playwright profiles: no heading and not the theme switch
  moves as `/api/info` and then the socket's whole states come, for the V4 Plus, the V2 and a V2
  with its drive turned off, at 320 and 1280 pixels and one and two times the text size, with and
  without WCAG text spacing. `e2e/overview.spec.ts` holds every piece of every value inside its
  room's box and no value taller than its copy, with each badge shown, at 320 pixels at one and two
  times the text size and at 1280. The Computers screen's describe in `e2e/layout.spec.ts` holds the
  theme switch still as the ports come, at 320 and 1280 pixels, at one and two times the text size,
  with and without WCAG text spacing.
- **Outcome.** Moved, in design-kit 0.9.26, as of December 31, 2026.

## A wait timed to design-kit's

- **What it does.** Times two changes of Faceplate's own to design-kit's `--dk-wait`: the status
  line says "Loading the device." once a load after Try again has run that long, and the Computers
  screen draws the other ports off once a switch has run that long, so a fast answer shows and says
  nothing.
- **Closest design-kit piece.** `waitOf()` from `./controls`, from design-kit 0.9.26, which gives an
  element's `--dk-wait` in milliseconds. Where it falls short is that 0.9.26 ships it in the busy
  button's module, so importing it in the entry brings `attachBusy` out of the Computers chunk and
  takes the demo's entry script to 90,173 gzipped bytes, past its 90,000 budget.
- **Where it lives.** `WAIT` in `src/app/App.tsx` and in `src/app/computers.tsx`, 400 ms each, the
  value `--dk-wait` has in design-kit's tokens. A page that sets `--dk-wait` gets design-kit's
  sheet on the new value and Faceplate's two changes on the old one.
- **Another app.** Any page that times a change of its own to a busy button's or a loading line's
  wait, as design-kit's reference shows for a status line.
- **Ties.** None to React or to kvmd.
- **What a move would take.** `waitOf` in a module of its own in design-kit, then both waits read
  through it from the element each is for, in
  [jasonsdevspace/faceplate#53](https://github.com/jasonsdevspace/faceplate/issues/53).
- **design-kit issue.**
  [jasonsdevspace/design-kit#1775](https://github.com/jasonsdevspace/design-kit/issues/1775).
- **Bytes.** Two constants in the scripts, and none of Faceplate's own style.
- **Tests.** `e2e/computers.spec.ts` draws one button off at the press and the rest off only after
  400 ms, on both Playwright profiles. `e2e/page.spec.ts` says "Loading the device." on the status
  line once a load after Try again outlasts the wait.
- **Outcome.** Moving, as of December 31, 2026.

## Focus on a screen's heading as it opens

- **What it does.** Moves focus to the new screen's heading when a tab opens it, and when Back or
  Forward does, and, when the Switch goes away while focus is on the Computers screen, moves it with
  the screen to the overview's heading. Focus stays where it is when the visitor is elsewhere, such
  as on the demo's picker.
- **Closest design-kit piece.** `useArrivalFocus`, whose reference names the view a tab bar opens
  and treats Back and Forward as a press through the Navigation API, with `useKeptFocus` for a
  change no press asked for that takes away the focused control. Where it may fall short is that its
  reference gives no focus to a view drawn for the first time on Back or Forward, and the overview
  and the Computers screen are components of their own, so Back draws the new screen's heading for
  the first time. [Record
  12](decisions/0012-each-screen-is-a-file-of-its-own-in-the-extras-folder.md) decides that Back and
  Forward move focus to the new screen's heading, and one heading kept across both screens and keyed
  on the screen has not been tried against it.
- **Where it lives.** `useScreen`, `Tabs`, `go` and the effect for a Switch that goes away in
  `src/app/App.tsx`, which call design-kit's `useFocusAfterDraw` from the tab's handler, a
  `popstate` listener and that effect, with the screens in `src/app/screens.ts`.
- **Another app.** Any app with a tab bar. design-kit's own reference shows one, with Play, History
  and Players.
- **Ties.** React for the hook, though design-kit also has `focusOnArrival` without it. None to
  kvmd, beyond the Switch's port count that tells when it goes away.
- **What a move would take.** Nothing in design-kit, if the trial holds. Faceplate would use
  `useArrivalFocus` on one heading keyed on the screen and `useKeptFocus` for the Switch that goes
  away, with today's focus tests kept as the floor, and record 12 amended if focus on Back changes.
- **Bytes.** 105 bytes of the main script, gzipped, measured by cutting from a build the focus in
  the tab's handler, the `popstate` listener and the effect for a Switch that goes away, with
  `useFocusAfterDraw` kept for Try again.
- **Tests.** `e2e/screens.spec.ts` holds focus after a tab press, a press with a modifier left to
  the browser, the overview's heading focused when the Switch goes away under a port, and focus
  kept on the demo's picker. `e2e/computers.spec.ts` holds focus on the heading of the screen Back
  and Forward open.
- **Outcome.** Unchecked against `useArrivalFocus` and `useKeptFocus`, as of December 29, 2026.
