# Decision records

The decisions in Faceplate that had a real alternative, with the options rejected, what the choice
costs, and what holds it.

1. [Every line is written against the kvmd API, under
   MIT](0001-every-line-is-written-against-the-kvmd-api.md): code written from the API and its
   protocol, over reusing the stock UI's GPL-3.0 code.
2. [Faceplate installs as a PiKVM extra](0002-faceplate-installs-as-a-pikvm-extra.md): an extra
   served from the device, over a server of its own, a hosted app on another origin and files
   written over the stock UI's.
3. [The UI is written in React with TypeScript](0003-react-with-typescript.md): React, over plain
   JavaScript or TypeScript and Preact.
4. [Releases are published on GitHub, not npm](0004-releases-are-published-on-github.md): GitHub
   Releases, over npm.
5. [Only the current PiKVM OS is supported](0005-only-the-current-pikvm-os-is-supported.md): the
   kvmd current at each release, over every kvmd with the endpoints Faceplate needs.
6. [The pieces design-kit lacks are built in Faceplate
   first](0006-the-pieces-design-kit-lacks-are-built-in-faceplate-first.md): built here and weighed
   after each phase, over a design-kit issue and release before each screen.
7. [The stand-in reaches the page through the transport it is
   handed](0007-the-stand-in-reaches-the-page-through-its-transport.md): the API client's transport
   as a value, over Mock Service Worker.
