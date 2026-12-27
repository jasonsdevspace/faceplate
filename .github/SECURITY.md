# Security

## Reporting a vulnerability

Report a security issue through [GitHub's private vulnerability
reporting](https://github.com/jasonsdevspace/faceplate/security/advisories/new), not in a public
issue.

## Supported versions

Fixes land in a new release on GitHub. Older releases are not patched, so upgrade to pick up a fix.
Each release supports the kvmd that is current when it ships, so the lowest supported version rises
with each release. It is kvmd 4.248 today. The devices Faceplate is designed for are listed under
[Supported devices](../README.md#supported-devices) in the README.

## What is in scope

Faceplate is designed as a web UI that the device serves from its own address, and that talks only
to the device's own API, as [decision record
2](../docs/decisions/0002-faceplate-installs-as-a-pikvm-extra.md) sets out. Reports about the code
in this repository are welcome, especially anything that would serve the UI without PiKVM's login,
send the visitor's input anywhere but their own device, or let a page on another origin drive the
device through Faceplate. Report a vulnerability in PiKVM's own software to [the PiKVM
project](https://github.com/pikvm/pikvm).

## Dependencies and licenses

Everything the repository installs is a tool for checking the code, and none of it ships. One of
them, Lightning CSS, comes in through Vite, which the test runner depends on. It is under the
Mozilla Public License, which this repository accepts for a tool that runs only in development.
