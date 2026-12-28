/*
 * The one seam the socket tests reach the client's upkeep through, so each test reads what the
 * status line was told, how often the session was found ended, and where the link stands.
 */
import type { KvmdClient } from '../kvmd.ts';
import {
    createLink,
    CURRENT,
    type DeviceStore,
    keepLive,
    type Link,
    OUT_OF_DATE,
    type PageEvents,
    QUIET,
} from '../live.ts';

export { CURRENT as BACK, OUT_OF_DATE as LOST, QUIET };

export const start = (
    client: KvmdClient,
    store: DeviceStore,
    signal: AbortSignal,
    page?: PageEvents
) => {
    const said: string[] = [];
    const links: Link[] = [];
    let ended = 0;
    const link = createLink();
    link.subscribe(() => links.push(link.get()));
    keepLive(
        client,
        { store, link },
        {
            say: (message) => said.push(message),
            onSessionEnded: () => {
                ended += 1;
            },
            ...(page ? { page } : {}),
        },
        signal
    );
    return { said, links, ended: () => ended, link: (): Link | undefined => link.get() };
};
