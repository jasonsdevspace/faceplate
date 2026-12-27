# 5. Only the current PiKVM OS is supported

**Status:** accepted

## Context

Faceplate reads kvmd's API, and the API gains fields and endpoints from one kvmd version to the
next. Supporting every version that has the endpoints Faceplate needs means testing against each,
and a fix written for one may need a workaround for another. PiKVM OS updates kvmd as a package
with the rest of the system, so a device that takes its updates runs the current kvmd. kvmd 4.248
is current today.

## Options

**A. Each kvmd from the first that has every endpoint Faceplate needs.** Rejected. An owner who
never updates keeps working, but each release would be checked against a range of versions, and
the range grows with every release.

**B. Only the kvmd that is current when a release ships.** Chosen.

## Decision

Option B. Each release supports the kvmd that is current when it ships, so the lowest supported
version rises with each release. It is kvmd 4.248 today. Nothing newer than the floor is refused.
Three places enforce it:

- The README and the security policy state the lowest supported version and the devices Faceplate
  is built for.
- The install script reads the device's kvmd version and platform, and refuses an older kvmd with
  a message that says why, and a flag that installs anyway for an owner who wants to try.
- The dashboard reads the same values from `/api/info`, and shows a notice on a device below the
  floor.

The script and the dashboard read the floor from one file, and a test holds the README and the
security policy to it, so the number is written once.

## Consequences

- An owner updates PiKVM OS to take a Faceplate update, or installs with the flag and takes the
  risk.
- Each release is checked against one kvmd version, the current one.
- A kvmd newer than a release is not refused, so a device that updates PiKVM OS keeps Faceplate
  working wherever the API has not changed.

## How it is tested

- Review of each pull request. The README and the security policy name the floor, and the script,
  the dashboard and the file they read come with the screens and the packaging.
