import { StrictMode } from 'react';

import { App } from './App.tsx';
import { createKvmdClient, type KvmdTransport } from './kvmd.ts';

/**
 * The page's whole tree, reading the device through the transport given. The build renders it to
 * the first HTML and the entry hydrates that HTML with it, so the two can never draw different
 * markup. It imports no style, since the build renders it in Node, and reaches for `window` only
 * once the session has ended.
 */
export const page = (transport: KvmdTransport) => {
    const client = createKvmdClient(transport);
    return (
        <StrictMode>
            <App
                client={client}
                // A replace, as kvmd's start page does, so Back leaves no entry that only redirects.
                openLogin={() => window.location.replace(client.login)}
            />
        </StrictMode>
    );
};
