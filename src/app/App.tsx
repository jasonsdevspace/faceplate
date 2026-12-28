import { attachThemeSwitch } from '@jasonsdevspace/design-kit/controls';
import {
    Button,
    Callout,
    SkipLink,
    StatusProvider,
    ThemeSwitch,
    useFocusAfterDraw,
    useStatus,
} from '@jasonsdevspace/design-kit/react';
import { useEffect, useId, useRef, useState } from 'react';

import { type DeviceInfo, type KvmdClient, SessionEnded } from './kvmd.ts';

/**
 * How long a failure waits after the callout empties, so a failure that comes back at once is
 * still a change a screen reader hears.
 */
const SETTLE = 100;

/** How long a load runs before the status line says it is loading, `--dk-wait`. */
const WAIT = 400;

type Loaded =
    | { readonly state: 'loading' }
    | { readonly state: 'failed' }
    | { readonly state: 'loaded'; readonly info: DeviceInfo };

interface Props {
    readonly client: KvmdClient;
    /** Opens PiKVM's login, once kvmd says the session has ended. */
    readonly openLogin: () => void;
}

/** The two facts the skeleton shows, as a description list. */
const Terms = ({ info }: { readonly info: DeviceInfo }) => (
    <dl className="dk-terms">
        <div>
            <dt>Host name</dt>
            <dd translate="no">{info.host}</dd>
        </div>
        <div>
            <dt>kvmd version</dt>
            <dd translate="no">{info.kvmd}</dd>
        </div>
    </dl>
);

/** A value one line tall, so the copy of the list keeps the room the list takes. */
const ROOM: DeviceInfo = { host: '\u00a0', kvmd: '\u00a0' };

const Device = ({ client, openLogin }: Props) => {
    const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
    // Each press of Try again counts, and starts the load again.
    const [attempt, setAttempt] = useState(0);
    const heading = useId();
    const focusNext = useFocusAfterDraw();
    const say = useStatus();
    const loading = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        loading.current = true;
        setLoaded({ state: 'loading' });
        // The first load says nothing here, since a visitor arriving reads the page as it draws.
        if (attempt > 0)
            say(() => (loading.current && !signal.aborted ? 'Loading the device.' : null), {
                settle: WAIT,
            });
        client.info(signal).then(
            (info) => {
                if (signal.aborted) return;
                loading.current = false;
                setLoaded({ state: 'loaded', info });
                if (attempt > 0) say('Device loaded.');
                client.watchInfo((part) => {
                    setLoaded((now) =>
                        now.state === 'loaded'
                            ? { state: 'loaded', info: { ...now.info, ...part } }
                            : now
                    );
                }, signal);
            },
            (error: unknown) => {
                if (signal.aborted) return;
                loading.current = false;
                if (error instanceof SessionEnded) {
                    openLogin();
                    return;
                }
                window.setTimeout(() => {
                    if (!signal.aborted) setLoaded({ state: 'failed' });
                }, SETTLE);
            }
        );
        return () => controller.abort();
    }, [client, openLogin, say, attempt]);

    const tryAgain = () => {
        setAttempt((at) => at + 1);
        // Try again goes with the failure, so focus goes to what is loading again.
        focusNext(heading);
    };

    const failed = loaded.state === 'failed';
    return (
        <section aria-labelledby={heading}>
            <h2 id={heading} tabIndex={-1}>
                Device
            </h2>
            <Callout
                tone="danger"
                live="alert"
                title={failed ? 'The PiKVM could not be reached' : undefined}
                actions={failed ? <Button onClick={tryAgain}>Try again</Button> : undefined}
            >
                {failed ? <p>Check that the PiKVM is on and connected to your network.</p> : null}
            </Callout>
            <div className="fp-kept-room" aria-busy={loaded.state === 'loading'}>
                {loaded.state === 'loading' ? (
                    <>
                        <p className="dk-loading">Loading the device.</p>
                        <div className="dk-room-copy" aria-hidden="true" inert>
                            <Terms info={ROOM} />
                        </div>
                    </>
                ) : null}
                {loaded.state === 'loaded' ? <Terms info={loaded.info} /> : null}
            </div>
        </section>
    );
};

/** The page: design-kit's app frame, with the device's section and the theme switch in its body. */
export const App = (props: Props) => {
    const theme = useRef<HTMLDivElement>(null);
    useEffect(() => (theme.current ? attachThemeSwitch(theme.current) : undefined), []);
    return (
        <StatusProvider>
            <SkipLink />
            <div className="dk-app">
                <header className="dk-app-bar">
                    <h1 className="dk-app-title">Faceplate</h1>
                </header>
                <main id="main-content" tabIndex={0} className="dk-app-body">
                    <Device {...props} />
                    <div ref={theme}>
                        <ThemeSwitch />
                    </div>
                </main>
            </div>
        </StatusProvider>
    );
};
