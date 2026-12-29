# Faceplate

**A web UI for PiKVM, designed with design-kit.**

PiKVM turns a small computer into a KVM over IP, so you can use another computer's screen, keyboard
and mouse from a browser, down to its startup screen. Faceplate is the design for a new PiKVM web
UI that uses my design system, [design-kit](https://github.com/jasonsdevspace/design-kit). It has
two parts. A dashboard shows the device and each computer on its PiKVM Switch, and a console shows
the remote screen. It is designed to install on the device as a PiKVM extra beside the stock UI,
and to talk only to the device's own API. The repository holds the decisions behind that design,
the checks every change runs and a ledger of the pieces design-kit lacks.

Try [the demo](https://jasonsdevspace.com/faceplate/), which runs in your browser on data recorded
from two PiKVMs.

Faceplate is not affiliated with or endorsed by the PiKVM project.

## Why I started it

PiKVM's own UI does everything a KVM needs. I wanted one that works like the rest of my projects,
by keyboard and screen reader as well as by mouse, in light and dark themes and in forced colors,
and that shows each computer on a PiKVM Switch at a glance. Building it on design-kit also puts
design-kit to work on an app unlike the ones already built on it. Each piece design-kit lacks has an
entry in [a ledger](docs/design-kit-gaps.md), where it is weighed for a move into design-kit.

## Supported devices

Faceplate supports only the current PiKVM OS. The lowest supported version of kvmd, the service
behind PiKVM's API, is 4.248, and it rises to the current kvmd with each release. A newer kvmd is
never refused. On an older kvmd, the dashboard marks the version "Older than supported" and shows
a notice that says why. The floor is written once, in `kvmd-floor.txt`, and a test holds this
README and the security policy to it. Faceplate is designed for a DIY PiKVM V2 with an HDMI-to-CSI
bridge and a PiKVM V4 Plus with the PiKVM Switch. Other models are expected to work, but they are
not checked.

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

Each piece Faceplate builds because design-kit has none that fits has an entry in [the
ledger](docs/design-kit-gaps.md).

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
npm runs no install scripts or fetches a package from git or an address, the tests, which hold the
workflows to the rules every workflow follows, the stand-in to kvmd's answers and the built extra to
its layout and budgets, the README and the security policy to the kvmd floor, and then the build.
CI's other jobs run `npm run e2e` and `npm run lighthouse`. A push to main runs every one of CI's
jobs through the deploy workflow, which publishes the demo to GitHub Pages once they all pass.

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
commit changes the stand-in, the push hook runs it, and checks each file under `src/stand-in/` that
each pushed commit changes, as that commit holds it.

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
  guide, and the templates for issues and pull requests.
- `docs/decisions/` holds the decision records.
- `docs/design-kit-gaps.md` is the ledger of pieces design-kit lacks.

## Names and trademarks

PiKVM is a trademark of its owners, and Faceplate uses the name only to say what it is designed
to work with.

## License

The code is under the [MIT License](LICENSE).
