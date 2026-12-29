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
8. [The page carries its own Content Security
   Policy](0008-the-page-carries-its-own-content-security-policy.md): a meta tag the build writes,
   over a header from an `nginx.ctx-server.conf`.
9. [The first HTML is rendered from the page at build
   time](0009-the-first-html-is-rendered-from-the-page.md): the frame rendered from the tree the
   entry hydrates, over a frame written by hand.
10. [The device's state is one store kept by kvmd's event
    socket](0010-the-devices-state-is-one-store-kept-by-the-event-socket.md): one store filled by
    `/api/info` and the socket's events, over reads on a timer in each screen and a typed model of
    each part.
11. [The stand-in replays recorded scenes for the dashboard's
    actions](0011-the-stand-in-replays-recorded-scenes-for-the-dashboards-actions.md): recorded
    scenes, over a model of kvmd's Switch and answers for reads alone.
12. [Each screen is a file of its own in the extra's
    folder](0012-each-screen-is-a-file-of-its-own-in-the-extras-folder.md): a file per screen, each
    with its own first HTML, over a query, a hash and a folder for each screen.
