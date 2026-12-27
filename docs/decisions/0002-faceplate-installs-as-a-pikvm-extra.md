# 2. Faceplate installs as a PiKVM extra

**Status:** accepted

## Context

Faceplate is a web UI for a PiKVM, so it has to be served to a browser and reach the device's API
with the visitor's login. PiKVM serves its own UI and API through nginx, and it takes add-ons
called extras: a folder in `/usr/share/kvmd/extras/` with a `manifest.yaml`, which adds a tile to
PiKVM's start page, and an `nginx.ctx-server.conf`, which adds routes to the same server. PiKVM's
web terminal ships this way, as the `kvmd-webterm` package. Faceplate also runs no code of its own
on the device, so what it installs is static files and their routes.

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

Option D. Faceplate is built into an extra folder: the static files, a `manifest.yaml` and an
`nginx.ctx-server.conf`. The page is served from the device's own address, so it calls the API
with the login PiKVM already holds, with no cross-origin setup and no second login.

## Consequences

- An extra's routes get no login by being included. Each location in Faceplate's nginx file puts
  itself behind PiKVM's login check, as `kvmd-webterm`'s do, and a mistake there would serve the UI
  to anyone on the network.
- The page lives under `/extras/` on a device and at another path for the demo, so one build has to
  work at either path, with every address in it relative.
- The stock UI stays installed beside Faceplate, so a visitor can always reach it.
- Removing the folder and reloading nginx removes Faceplate.

## How it is tested

- Review of each pull request, since no build writes the extra yet.
