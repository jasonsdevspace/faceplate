import '@jasonsdevspace/design-kit/tokens.css';
import '@jasonsdevspace/design-kit/base.css';
import '@jasonsdevspace/design-kit/components.css';
import './faceplate.css';

import { hydrateRoot } from 'react-dom/client';

import type { KvmdTransport } from './kvmd.ts';
import { page } from './page.tsx';

/**
 * Takes over the frame the first HTML holds in its root, keeping its nodes, and reads the device
 * through the transport given.
 */
export const mount = (transport: KvmdTransport) => {
    const root = document.getElementById('root');
    if (!root) throw new Error('The page has no element with the id "root" to draw the app in.');
    hydrateRoot(root, page(transport));
};
