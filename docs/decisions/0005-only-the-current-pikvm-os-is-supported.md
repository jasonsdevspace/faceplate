# 5. Only the current PiKVM OS is supported

**Status:** accepted

## Context

Faceplate reads kvmd's API, and the API gains fields and endpoints from one kvmd version to the
next. Supporting every version that has the endpoints Faceplate needs means testing against each,
and a fix written for one may need a workaround for another. PiKVM OS updates kvmd as a package
with the rest of the system, so a device that takes its updates runs the current kvmd. kvmd 4.248
was current when this record was written, on December 27, 2026.

## Options

**A. Each kvmd from the first that has every endpoint Faceplate needs.** Rejected. An owner who
never updates keeps working, but each release would be checked against a range of versions, and
the range grows with every release.

**B. Only the kvmd that is current when a release ships.** Chosen.

## Decision

Option B. Each release supports the kvmd that is current when it ships, so the lowest supported
version rises with each release, from 4.248. Nothing newer than the floor is refused. Three places
enforce it:

- The README and the security policy state the lowest supported version and the devices Faceplate
  is built for.
- The install script reads the device's kvmd version and platform, and refuses an older kvmd with
  a message that says why, and a flag that installs anyway for an owner who wants to try.
- The dashboard reads the same values from `/api/info`, and on a device below the floor shows a
  badge after the kvmd version, "Older than supported", and a notice with the full words. Both read
  one comparison, `isBelow` in `src/app/floor.ts`, so they never disagree.

The script and the dashboard read the floor from one file, `kvmd-floor.txt` at the repository's
root, and `scripts/floor.test.ts` holds the README and the security policy to it.

## Consequences

- An owner updates PiKVM OS to take a Faceplate update, or installs with the flag and takes the
  risk.
- Each release is checked against one kvmd version, the current one.
- A kvmd newer than a release is not refused, so a device that updates PiKVM OS keeps Faceplate
  working wherever the API has not changed.
- The floor is raised by hand in each place that names it at each release.
- At each release that raises the floor, `git ls-remote` reads the commit the new version's tag
  names, `kvmd-stock.json` moves to that commit, and the theme's checks run again against it. The
  tag is read then and never in CI, since a tag moved upstream changes nothing under test.
  `scripts/floor.test.ts` holds the pin's version to the floor, so a raise that forgets the pin
  fails.

## How it is tested

- `scripts/floor.test.ts` holds `kvmd-floor.txt` to one line of numbers, the README and the
  security policy to naming its floor and no other kvmd version, and `kvmd-stock.json` to kvmd's
  repository, the floor's version and a full commit.
- `src/app/tests/floor.test.ts` holds the comparison, and `src/app/tests/floor-file.test.ts` holds
  the page to the file's floor.
- `e2e/floor.spec.ts` holds the notice and the version's badge on a device below the floor, none at
  or above it or for a version that does not read as numbers, and the status line after Try again.
  `e2e/overview.spec.ts` holds the badge read as "4.99, Older than supported", inside its room at
  320 pixels at one and two times the text size and at 1280.
- Review of each pull request.
