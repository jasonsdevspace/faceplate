import '@jasonsdevspace/design-kit/tokens.css';
import '@jasonsdevspace/design-kit/base.css';
import '@jasonsdevspace/design-kit/components.css';
import './faceplate.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
import { createKvmdClient, type KvmdTransport } from './kvmd.ts';

/**
 * Draws the page in its root, in place of the waiting lines the first HTML holds, reading the
 * device through the transport given.
 */
export const mount = (transport: KvmdTransport) => {
    const root = document.getElementById('root');
    if (!root) throw new Error('The page has no element with the id "root" to draw the app in.');
    const client = createKvmdClient(transport);
    createRoot(root).render(
        <StrictMode>
            <App client={client} openLogin={() => window.location.assign(client.login)} />
        </StrictMode>
    );
};
