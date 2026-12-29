# 2. Faceplate installs as a PiKVM extra

**Status:** accepted

## Context

Faceplate is a web UI for a PiKVM, so it has to be served to a browser and reach the device's API
with the visitor's login. PiKVM serves its own UI and API through nginx, and it takes add-ons
called extras. An extra has a folder in `/usr/share/kvmd/extras/` with a `manifest.yaml`, which
adds a tile to PiKVM's start page, and may add an `nginx.ctx-server.conf` with routes of its own.
Its static files sit in `/usr/share/kvmd/web/extras/`, which kvmd's nginx already serves. PiKVM's
web terminal ships this way, as the `kvmd-webterm` package. Faceplate runs no code of its own on the
device, so what it installs is static files and their settings.

## Options

**A. A server of its own on the device.** Rejected. It would be new code running beside kvmd, with
its own port, process and updates, which is what Faceplate sets out not to add.

**B. A hosted app that talks to the device from another origin.** Rejected. Every request would
cross origins, so kvmd's nginx would need a cross-origin setup, and the visitor would log in to the
app and to the device.

**C. Files written over the stock UI's.** Rejected. They belong to the kvmd package, so each update
of PiKVM OS writes them back.

**D. An extra.** Chosen.

## Decision

Option D. Faceplate installs as an extra: its `manifest.yaml` in `/usr/share/kvmd/extras/faceplate`
and its static files in `/usr/share/kvmd/web/extras/faceplate`, as `kvmd-webterm` lays out its own.
The page is served from the device's own address, so it calls the API with the login PiKVM already
holds, with no cross-origin setup and no second login. An `nginx.ctx-server.conf` is added only for
a route kvmd's own does not give.

## Consequences

- kvmd's nginx sets its login check once for the whole server, and includes each extra's routes in
  that server, so they inherit it. A visitor with no session is sent to PiKVM's login page. A route
  that writes `auth_request off` would serve Faceplate to anyone on the network, so none of
  Faceplate's does.
- The page lives under `/extras/faceplate/` on a device and at another path for the demo, so one
  build has to work at either path, with every address in it relative.
- The stock UI stays installed beside Faceplate, so a visitor can always reach it.
- Removing the two folders removes Faceplate.

## How it is tested

- Review of each pull request.

## Amendments

- December 28, 2026, with the app skeleton: the layout is now built and tested. `npm run build`
  empties `dist/extra`, then writes the page's files under `usr/share/kvmd/web/extras/faceplate/`
  and its `manifest.yaml` under `usr/share/kvmd/extras/faceplate/`, with every address relative.
  The manifest sets `enabled: true` and a `place`, since kvmd rewrites those only for an extra with
  a daemon, and no `nginx.ctx-server.conf` ships, since the page needs no route of its own. These
  now hold it:
    - `scripts/build-output.test.ts`, which builds into a fresh folder of its own and fails on a file
      outside the two folders, a link, an nginx file, an address that starts with `/`, a manifest
      whose tile would not show or would open nothing, or a stale file a build left behind.
    - `e2e/page.spec.ts`, which serves the built extra under `/extras/faceplate/` behind the
      stand-in's login and drives it in a browser.
- December 29, 2026, with the Computers screen: the extra's web folder holds `computers.html` beside
  `index.html`, and the chunk `assets/computers-*.js`. kvmd's nginx serves both behind its login
  with no file of Faceplate's own. A reload of `computers.html` on a device is one of the hand
  checks before a release, since only a device runs kvmd's nginx.
