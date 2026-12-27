# Faceplate

**A web UI for PiKVM, built on design-kit.**

PiKVM turns a small computer into a KVM over IP, so another computer's screen, keyboard and mouse
can be used from a browser, from its startup screen on. Faceplate is a new face for PiKVM's web UI,
drawn from my design system, [design-kit](https://github.com/jasonsdevspace/design-kit): a
dashboard of the device and the computers on its PiKVM Switch, and a console for the remote screen.
It installs on the device as a PiKVM extra beside the stock UI, and talks only to the device's own
API. Nothing installs on a device yet. The repository holds the checks every change runs and the
decisions that shape it.

Faceplate is not affiliated with or endorsed by the PiKVM project.

## Why I built it

PiKVM's own UI does everything a KVM needs. I wanted one that works like the rest of my projects,
by keyboard and screen reader as well as by mouse, in both themes and in forced colors, and that
shows each computer on a PiKVM Switch at a glance. Building it on design-kit also tests design-kit
on an app unlike the others, and the pieces it lacks are tracked in [a
ledger](docs/design-kit-gaps.md) to weigh for a move into design-kit.

## Supported devices

Faceplate supports only the current PiKVM OS. The lowest supported version of kvmd, PiKVM's
service, is 4.248, and it rises to the current kvmd with each release. A newer kvmd is never
refused. Faceplate is built for a DIY PiKVM V2 with an HDMI-to-CSI bridge and a PiKVM V4 Plus with
the PiKVM Switch, and other models are expected to work but are not checked.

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

`npm run prepare` sets up two hooks, one that lints and formats the staged files and one that holds
each commit message to the house style. It runs by name, since the `.npmrc` turns npm's install
scripts off and npm skips `prepare` with them.

`npm run verify` runs what CI runs on every pull request: the type check of the scripts, the lint
rules, the formatting, a prose check, a check that everything names the Node version in `.nvmrc`, a
check that npm runs no install scripts, and the tests, which hold the workflows to the rules every
workflow follows.

## Project layout

- `scripts/` holds the workflow test and the module it reads the repository with.
- `.github/` holds the workflows, Dependabot's settings, and the templates for issues and pull
  requests.
- `docs/decisions/` holds the decision records.
- `docs/design-kit-gaps.md` is the ledger of pieces design-kit lacks.

## Decisions

The decisions that had a real alternative, with the options rejected and what each costs, are in
[the decision records](docs/decisions/README.md).

## Names and trademarks

PiKVM is a trademark of its owners, and Faceplate uses the name only to say what it works with.

## License

The code is under the [MIT License](LICENSE).
