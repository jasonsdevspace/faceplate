# Security

## Reporting a vulnerability

Please report security issues privately through
[GitHub's private vulnerability reporting](https://github.com/jasonsdevspace/faceplate/security/advisories/new)
rather than in a public issue.

## Supported versions

Fixes land in a new release on GitHub. Older releases are not patched, so upgrade to pick up a fix.
Each release supports the kvmd that is current when it ships, so the lowest supported version rises
with each release. It is kvmd 4.248 today.

## What is in scope

This is a web UI that runs in the browser and talks to a PiKVM's own API from the device's own
address. Reports about the code in this repository are welcome, especially anything that would serve
the UI without PiKVM's login, send the visitor's input anywhere but their own device, or let a page
on another origin drive the device through Faceplate. A vulnerability in PiKVM's own software
belongs to [the PiKVM project](https://github.com/pikvm/pikvm).

## Dependencies and licenses

Everything the repository installs is a tool for checking the code, and none of it ships. Among
them, Lightning CSS, which Vite depends on through the test runner, is under the Mozilla Public
License, which is accepted for a tool that runs only in development.
