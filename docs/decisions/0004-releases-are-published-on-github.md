# 4. Releases are published on GitHub, not npm

**Status:** accepted

## Context

Faceplate is installed onto a PiKVM, not into another project. A release has to reach a device as a
built extra that its owner can install and update. PiKVM OS is Arch Linux ARM, with pacman as its
package manager and no npm.

## Options

**A. npm.** Rejected. npm is for code a project installs, and the name `faceplate` is taken there,
so it would be `@jasonsdevspace/faceplate`. A device has no npm, so an owner would still download
the release by another route.

**B. GitHub Releases.** Chosen.

## Decision

Option B. Each release is a GitHub Release, with its build attached. This record settles where a
release is published. The form it takes there, a pacman package and an install script, is settled
with the packaging work, and a pacman package can be attached to a release as it is.

## Consequences

- Nothing is published to npm, so no npm account, token or provenance setup is needed.
- Until a package exists, an update reaches a device only when its owner installs the new release
  by hand, so a security fix waits for them.
- A package that names the kvmd it needs must give a lowest version only. An upper bound would hold
  back PiKVM OS updates, security fixes included.

## How it is tested

- Review of each pull request, since no workflow publishes a release yet.
