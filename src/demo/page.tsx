/** The demo's whole tree: the page, with a notice that it shows recorded data and a switch. */
import { Callout, ChoiceField } from '@jasonsdevspace/design-kit/react';
import { StrictMode, useEffect, useMemo, useState } from 'react';

import { App } from '../app/App.tsx';
import { createKvmdClient } from '../app/kvmd.ts';
import type { Screen } from '../app/screens.ts';
import v2 from '../stand-in/profiles/v2.json' with { type: 'json' };
import v4plus from '../stand-in/profiles/v4plus.json' with { type: 'json' };
import type { Scene } from '../stand-in/stand-in.ts';
import { inPageTransport } from './in-page.ts';

const PROFILES = { v4plus, v2 } as const;
type Named = keyof typeof PROFILES;

/**
 * The V4 Plus's scenes, a file of their own outside the demo's entry, loaded on its first switch, so
 * a visit that only reads never sends them. The V2's one scene is in its profile.
 */
const LATER = {
    v4plus: async (): Promise<readonly Scene[]> =>
        (await import('../stand-in/profiles/v4plus-scenes.json', { with: { type: 'json' } }))
            .default,
    v2: undefined,
};

/**
 * The demo has no login to open, since it logs in by kvmd's headers. One function for the page's
 * life, since the overview loads again whenever the one it is handed changes.
 */
const OPEN_LOGIN = () => undefined;

const Demo = ({ screen }: { readonly screen: Screen }) => {
    const [named, setNamed] = useState<Named>('v4plus');
    // The first HTML draws the switch turned off, so a press before the script runs is never lost.
    const [ready, setReady] = useState(false);
    useEffect(() => setReady(true), []);
    const client = useMemo(
        () => createKvmdClient(inPageTransport(PROFILES[named], LATER[named])),
        [named]
    );
    return (
        <App
            client={client}
            screen={screen}
            openLogin={OPEN_LOGIN}
            notice={
                <Callout title="This demo shows recorded data" headingLevel={2}>
                    <p>
                        Faceplate runs on a PiKVM, a small device that lets you use another computer
                        from a browser. None is connected here. What this page shows was recorded
                        from two real PiKVMs, with their names and addresses replaced.
                    </p>
                    <ChoiceField
                        label="Recorded from"
                        name="profile"
                        disabled={!ready}
                        row
                        choices={[
                            {
                                value: 'v4plus',
                                label: 'PiKVM V4 Plus',
                                checked: named === 'v4plus',
                                onChange: () => setNamed('v4plus'),
                            },
                            {
                                value: 'v2',
                                label: 'DIY PiKVM V2',
                                checked: named === 'v2',
                                onChange: () => setNamed('v2'),
                            },
                        ]}
                    />
                </Callout>
            }
        />
    );
};

export const page = (_transport?: unknown, screen: Screen = 'overview') => (
    <StrictMode>
        <Demo screen={screen} />
    </StrictMode>
);
