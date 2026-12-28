# 8. The page carries its own Content Security Policy

**Status:** accepted

## Context

kvmd's nginx sends no Content Security Policy. On a device, any script that runs in Faceplate's
page runs with the visitor's session, and the session controls the attached computer's keyboard,
mouse and power. A policy that allows only the page's own files keeps an injected script from
running there. The page renders every device string as text, so the policy is the second guard
behind that one.

## Options

**A. A header from an `nginx.ctx-server.conf` in the extra.** Rejected. kvmd's nginx includes an
extra's server-context file inside the one server that holds the login check, so a file of that
kind can turn the check off for any route it names. Record 2 keeps Faceplate from shipping one for
that reason.

**B. A `meta` tag the build writes as the first element of the page's `<head>`.** Chosen.

## Decision

Option B. The build writes the policy into the page's HTML, before any other element of its head,
with `<meta name="referrer" content="no-referrer">` beside it. The extra's policy is:

```text
default-src 'none'; script-src 'self' <themeScriptHash>; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; require-trusted-types-for 'script'; trusted-types 'none'
```

The hash is design-kit's exported `themeScriptHash`, for the theme script in the head. The demo's
policy is the same with `connect-src 'none'`, since nothing in the demo goes to the network, which
also proves its login never leaves the page.

## Consequences

- A meta tag cannot set `frame-ancestors`, so the page names no frame rule. That rests on kvmd's
  session cookie, which is `SameSite=Strict`, so a frame on another site loads PiKVM's login and
  not Faceplate.
- The page takes no inline script or style beyond the theme script, so a custom property the page
  sets goes in its sheet, never in the HTML.
- The console phase will load video and snapshots, which will loosen `img-src` and `media-src`.
  That phase amends this record with the sources it adds.

## How it is tested

- `scripts/build-output.test.ts` holds `policyFor` to the policy above, word for word, in each
  build, and checks the meta is the first element of each built page's head.
- `e2e/support.ts` fails every browser test on a `securitypolicyviolation` event or a console error
  that names the policy, and `e2e/page.spec.ts` checks the meta and the referrer rule in the served
  page.
