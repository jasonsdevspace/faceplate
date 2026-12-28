import '@jasonsdevspace/design-kit/tokens.css';
import '@jasonsdevspace/design-kit/base.css';
import '@jasonsdevspace/design-kit/components.css';
import './faceplate.css';

import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';

/**
 * Takes over the frame the first HTML holds in its root with the tree given, keeping its nodes. The
 * extra and the demo each hand it the tree their first HTML was rendered from.
 */
export const mount = (tree: ReactNode) => {
    const root = document.getElementById('root');
    if (!root) throw new Error('The page has no element with the id "root" to draw the app in.');
    hydrateRoot(root, tree);
};
