<p><a href="https://jasonsdevspace.com/faceplate/"><picture>
<source media="(prefers-color-scheme: dark)" srcset=".github/readme/mark-dark.svg">
<img src=".github/readme/mark-light.svg" alt="Faceplate's demo" width="48" height="48">
</picture></a></p>

# Faceplate

**A web UI for PiKVM, built on design-kit.**

PiKVM turns a small computer into a KVM over IP, so you can use another computer's screen, keyboard
and mouse from a browser, down to its startup screen. Faceplate is a new PiKVM web UI built on my
design system, [design-kit](https://github.com/jasonsdevspace/design-kit). Its dashboard shows the
device's health and services at a glance, and every computer on a PiKVM Switch with a button to
change which one is in use. Faceplate is designed in two parts, that dashboard and a console that
shows the remote screen, both to install on the device as a PiKVM extra beside the stock UI and to
talk only to the device's own API. The dashboard is built, and the demo runs it in your browser on
data recorded from two PiKVMs.

**[Try the demo](https://jasonsdevspace.com/faceplate/)** ·
[Read the decision records](docs/decisions/README.md)

Faceplate is not affiliated with or endorsed by the PiKVM project.

<p><a href="https://jasonsdevspace.com/faceplate/computers.html"><picture>
<source media="(prefers-color-scheme: dark)" srcset=".github/readme/computers-dark.png">
<img src=".github/readme/computers-light.png" alt="Faceplate's Computers screen in the demo, listing the four ports of a PiKVM Switch under a notice that the data is recorded, with the port in use marked In use and a Use button on each of the others" width="280">
</picture></a></p>

## Why I built it

PiKVM's own UI does everything a KVM needs. I wanted one that works like the rest of my projects,
by keyboard and screen reader as well as by mouse, in light and dark themes and in forced colors,
and that shows each computer on a PiKVM Switch at a glance. Building it on design-kit also puts
design-kit to work on an app unlike the ones already built on it. Each piece design-kit lacks has an
entry in [a ledger](docs/design-kit-gaps.md), where it is weighed for a move into design-kit. These
are what the dashboard promises.

- **What it shows is current.** Each value follows kvmd, the service behind PiKVM's API, through its
  event socket as it changes. When the link drops, the page says what it shows might be out of date
  and keeps trying on its own.
- **Watching the device starts no video.** The dashboard opens kvmd's event socket without the
  video stream, so kvmd captures no screen for it and leaves it out of the viewers other users see.
- **Nothing moves as the values arrive.** Each value has its room from the first HTML on, so the
  page holds still as the device answers, from 320 pixels to a wide screen, at twice the text size
  and under WCAG text spacing.
- **A switch says what happened.** Pressing "Use" on a port marks it busy until the Switch reports
  the change. When the PiKVM turns the request down, or the Switch never reports the change, the
  screen says so.
- **It works by keyboard, by screen reader and in forced colors.** Each screen is checked with axe
  in both themes and in forced colors, and a change a screen reader should hear is said once.

## A path through the demo

The demo opens on the PiKVM V4 Plus. A notice at the top says the data is recorded, and its
"Recorded from" choice switches between the two recorded devices, the PiKVM V4 Plus with its Switch
and the DIY PiKVM V2 with none. The V2 has no Computers screen, so the demo shows its overview
alone, with no tabs. The theme switch at the foot of each screen saves your choice in the browser.

- **[The overview](https://jasonsdevspace.com/faceplate/)** shows the device's model, board, host
  name, version and uptime, its health from the CPU temperature to the fan, its services from the
  video stream to the virtual drive, and the lights of the computer it is connected to.
- **[The Computers screen](https://jasonsdevspace.com/faceplate/computers.html)** shows each port
  on the Switch as a tile, with its video and USB connections, its power and drive lights, and a
  "Use" button that makes it the port in use. Each switch replays what the V4 Plus answered when it
  was switched between the same two ports.

## Supported devices

Faceplate supports only the current PiKVM OS. The lowest supported version of kvmd, the service
behind PiKVM's API, is 4.248, and it rises to the current kvmd with each release. A newer kvmd is
never refused. On an older kvmd, the dashboard marks the version "Older than supported" and shows
a notice that says why. The floor is written once, in `kvmd-floor.txt`, and a test holds this
README and the security policy to it. Faceplate is designed for a DIY PiKVM V2 with an HDMI-to-CSI
bridge and a PiKVM V4 Plus with the PiKVM Switch. Other models are expected to work, but they are
not checked.

## The gotchas, and the test behind each

- The first HTML is rendered at build time from the same tree the script takes over, so the script
  keeps every node the first HTML drew. Tested in [`first-html.spec.ts`](e2e/first-html.spec.ts).
- Nothing on the page moves as each value arrives, at 320 pixels and a wide screen, at twice the
  text size and under WCAG text spacing, on both recorded devices. Tested in
  [`layout.spec.ts`](e2e/layout.spec.ts).
- The page keeps its values from kvmd's event socket, opens it with no video stream, and tries again
  on a growing wait once it drops. Tested in [`live.test.ts`](src/app/tests/live.test.ts) and
  [`live.spec.ts`](e2e/live.spec.ts).
- A drive light kvmd flickers many times a second reads On until a second after it last goes out,
  so a busy drive reads On rather than a blur of words. Tested in
  [`overview.spec.ts`](e2e/overview.spec.ts) and [`computers.spec.ts`](e2e/computers.spec.ts).
- A switch of ports waits for the Switch to report the change, keeps focus on the button pressed and
  says the port in use once. Tested in [`computers.spec.ts`](e2e/computers.spec.ts).
- A device older than the floor is marked and never refused, and the floor is written once. Tested
  in [`floor.spec.ts`](e2e/floor.spec.ts), [`floor.test.ts`](scripts/floor.test.ts) and
  [`floor-file.test.ts`](src/app/tests/floor-file.test.ts).
- The stand-in never reaches the extra, and the demo's policy allows it no connection, so it asks
  no API for anything. Tested in [`build-output.test.ts`](scripts/build-output.test.ts) and
  [`page.spec.ts`](e2e/page.spec.ts).
- No recorded answer holds one of the test devices' real values. Tested in
  [`real-values.test.mjs`](scripts/real-values.test.mjs), which `npm run test:real-values` runs
  against a list kept outside the repository, and its matcher in
  [`real-values-match.test.ts`](scripts/real-values-match.test.ts).

## Decisions

The decisions that had a real alternative, with the options rejected and what each costs, are in
[the decision records](docs/decisions/README.md):

1. [Every line is written against the kvmd API, under
   MIT](docs/decisions/0001-every-line-is-written-against-the-kvmd-api.md)
2. [Faceplate installs as a PiKVM extra](docs/decisions/0002-faceplate-installs-as-a-pikvm-extra.md)
3. [The UI is written in React with TypeScript](docs/decisions/0003-react-with-typescript.md)
4. [Releases are published on GitHub, not
   npm](docs/decisions/0004-releases-are-published-on-github.md)
5. [Only the current PiKVM OS is
   supported](docs/decisions/0005-only-the-current-pikvm-os-is-supported.md)
6. [The pieces design-kit lacks are built in Faceplate
   first](docs/decisions/0006-the-pieces-design-kit-lacks-are-built-in-faceplate-first.md)
7. [The stand-in reaches the page through the transport it is
   handed](docs/decisions/0007-the-stand-in-reaches-the-page-through-its-transport.md)
8. [The page carries its own Content Security
   Policy](docs/decisions/0008-the-page-carries-its-own-content-security-policy.md)
9. [The first HTML is rendered from the page at build
   time](docs/decisions/0009-the-first-html-is-rendered-from-the-page.md)
10. [The device's state is one store kept by kvmd's event
    socket](docs/decisions/0010-the-devices-state-is-one-store-kept-by-the-event-socket.md)
11. [The stand-in replays recorded scenes for the dashboard's
    actions](docs/decisions/0011-the-stand-in-replays-recorded-scenes-for-the-dashboards-actions.md)
12. [Each screen is a file of its own in the extra's
    folder](docs/decisions/0012-each-screen-is-a-file-of-its-own-in-the-extras-folder.md)

## Dev setup

How to contribute is in [CONTRIBUTING.md](.github/CONTRIBUTING.md), and how to report a security
issue is in [SECURITY.md](.github/SECURITY.md).

You need [Node.js 24](https://nodejs.org/) and Git. The version is in `.nvmrc`, so `nvm use` picks
it.

```bash
git clone https://github.com/jasonsdevspace/faceplate.git
cd faceplate
npm ci
npm run prepare
npm run verify
```

`npm run prepare` sets up three hooks, one that lints and formats the staged files, one that holds
each commit message to the house style, and one that runs the real-values check before a push that
changes the stand-in. It runs by name, since the `.npmrc` turns npm's install scripts
off and npm skips `prepare` with them.

`npm run verify` runs what CI's "Lint, test and build" job runs: the type check of the scripts, the
stand-in, the page, the demo, the browser tests and the Lighthouse audit, the lint rules, the
formatting, a prose check, a check that everything names the Node version in `.nvmrc`, a check that
npm runs no install scripts or fetches a package from git or an address, a fetch of kvmd's own web
folder at the commit `kvmd-stock.json` pins, which needs the network once after each install, the
tests, which hold the workflows to the rules every workflow follows, the stand-in to kvmd's answers
and the built extra to its layout and budgets, the README, the security policy and the stock pages'
pin to the kvmd floor, and then the build. CI's other jobs run `npm run e2e`, `npm run lighthouse`
and the real-values check. A push to main runs every one of CI's jobs through the deploy workflow,
which publishes the demo to GitHub Pages once they all pass.

### The page

`npm run dev` serves the page at `http://localhost:5173/extras/faceplate/`, its path on a device,
with the stand-in mounted on the same origin and the page behind its login, as kvmd's nginx puts it.
A visit with no session goes to the stand-in's `/login`, which logs in and returns to the page.
Each screen is a file of its own there, the overview at `index.html` and the Computers screen at
`computers.html`, which shows only on a device whose Switch reports ports, as in [the demo's
Computers screen](https://jasonsdevspace.com/faceplate/computers.html).
`npm run build` writes the extra to `dist/extra`, laid out as it installs on a device, and
`npm run build:demo` writes the demo to `dist/demo`, the same page with the stand-in inside it, a
notice that it shows recorded data and a switch between the two recorded devices.
`npm run preview` serves the built extra the way `npm run dev` serves the page.

`npm run e2e` builds both and drives them in Chromium, on a desktop and a phone profile, with two
workers outside CI. `npm run lighthouse` builds both and audits each, the extra served as a device
serves it, over HTTPS, whole and uncached, on the overview and the Computers screen, and the demo
compressed.

### The stand-in

The tests run against a stand-in for the kvmd API, which replays answers recorded from two PiKVMs,
a DIY V2 and a V4 Plus, with every name, serial and address replaced. `npm run stand-in` serves it
alone on port 8081, or on `STAND_IN_PORT`. `STAND_IN_PROFILE` chooses the device, `v2` or `v4plus`,
and the V4 Plus when unset. `STAND_IN_STREAM` chooses what the device answered, `idle` with its
stream unwatched, or `online` with its computer on and its stream watched, and idle when unset. A
request to switch the active port answers as the device did, from the scenes recorded on it, and
one with no recording answers 501. The stand-in takes the login `admin` and `admin`.

`npm run test:real-values` checks that no recorded answer holds one of the test devices' real
values. It reads the list from `STAND_IN_REAL_VALUES`, one value a line, or from the file
`STAND_IN_REAL_VALUES_FILE` names, which has to sit outside the repository. It runs apart from
`npm run verify`, so the checks need no list, and it needs nothing installed. Whenever a pushed
commit changes the stand-in, the push hook runs it, after checking each file under `src/stand-in/`
that each pushed commit changes, as that commit holds it.

## Project layout

- `src/app/` holds the page and its screens, the overview's sections, the Computers screen's ports
  and their words, the device's store and the API client, and `src/demo/` the demo's entry and its
  page, which runs the stand-in inside the page.
- `src/stand-in/` holds the stand-in for the kvmd API, its recorded profiles and its tests.
- `scripts/` holds the stand-in's Node server and its Vite plugin, the servers and the Lighthouse
  audit the checks run, the byte budgets, the real-values check, the build, workflow, floor and lint
  tests, and the module the tests read the repository with.
- `e2e/` holds the browser tests.
- `kvmd-floor.txt` names the lowest supported kvmd, which the page and the floor test read.
- `.github/` holds the workflows, Dependabot's settings, the security policy, the contributing
  guide, the templates for issues and pull requests, and in `readme/` this README's mark, drawn from
  the extra's icon, and its picture of the Computers screen, taken from the demo.
- `docs/decisions/` holds the decision records.
- `docs/design-kit-gaps.md` is the ledger of pieces design-kit lacks.

## Names and trademarks

PiKVM is a trademark of its owners, and Faceplate uses the name only to say what it is designed
to work with.

## License

The code is under the [MIT License](LICENSE).
