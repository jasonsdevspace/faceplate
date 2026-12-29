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
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';

import { isBelow, LOADED_OLD, OLD_TITLE, oldText } from './floor.ts';
import { type DeviceInfo, hostOf, type KvmdClient, SessionEnded, versionOf } from './kvmd.ts';
import {
    browserPage,
    createLink,
    type DeviceStore,
    keepLive,
    type LinkState,
    LOST_TEXT,
    LOST_TITLE,
    storeFrom,
} from './live.ts';

/**
 * How long a failure waits after the callout empties, so a failure that comes back at once is
 * still a change a screen reader hears.
 */
const SETTLE = 100;

/** How long a load runs before the status line says it is loading, `--dk-wait`. */
const WAIT = 400;

/**
 * Where the load stands. A load is `again` once an earlier one has ended, as after Try again or a
 * new client, and only the page's first load draws the first HTML's waiting lines.
 */
type Loaded =
    | { readonly state: 'loading'; readonly again: boolean }
    | { readonly state: 'failed' }
    | { readonly state: 'loaded'; readonly store: DeviceStore; readonly link: LinkState };

interface Props {
    readonly client: KvmdClient;
    /** Opens PiKVM's login, once kvmd says the session has ended. */
    readonly openLogin: () => void;
}

/** The Device section's props: the page's, and where it hands the store each load fills. */
interface DeviceProps extends Props {
    /** Handed null as each load starts, and the store once a load fills it. */
    readonly onStore: (store: DeviceStore | null) => void;
}

/** The two facts the Device section shows, as a description list. */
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

/**
 * The page's own waiting line, and its reload line once the script is plainly slow or blocked. The
 * first HTML draws them before the script arrives, and the first load keeps them, the same nodes,
 * until the list or the failure draws, so hydration never swaps them for a line that waits again.
 * They have no box around them, since design-kit's room places only the statuses that are its own
 * children, and in a wrapper the later one would hold its room while it waits.
 */
const PageWaiting = () => (
    <>
        <div className="dk-waiting" role="status">
            <p className="dk-loading">Loading Faceplate.</p>
        </div>
        <div className="dk-waiting stalled" role="status">
            <p className="dk-loading">Faceplate is slow to load. Reload the page.</p>
        </div>
    </>
);

/** The two facts the Device section shows, read from the store. */
const Shown = ({ store }: { readonly store: DeviceStore }) => {
    const { info } = useSyncExternalStore(store.subscribe, store.get, store.get);
    return <Terms info={{ host: hostOf(info) ?? '', kvmd: versionOf(info) ?? '' }} />;
};

/**
 * The warning that the values may be out of date, shown from the moment the status line says so
 * until they are current again. It is no live region, since the status line speaks for it.
 */
const OutOfDate = ({ link }: { readonly link: LinkState }) => {
    const now = useSyncExternalStore(link.subscribe, link.get, link.get);
    return now === 'stale' ? (
        <Callout tone="warning" title={LOST_TITLE}>
            <p>{LOST_TEXT}</p>
        </Callout>
    ) : null;
};

/**
 * The warning shown while the device's kvmd is below the lowest supported kvmd, read from the
 * store, so it follows the version the Device section shows. It is drawn last in the body, below
 * everything already on screen, so it moves nothing as it comes or goes. It is no live region,
 * since it comes with the device's values as the page draws them, and its heading is how a visitor
 * finds it.
 */
const OldKvmd = ({ store }: { readonly store: DeviceStore }) => {
    const { info } = useSyncExternalStore(store.subscribe, store.get, store.get);
    const version = versionOf(info);
    return version !== undefined && isBelow(version) ? (
        <Callout tone="warning" title={OLD_TITLE} headingLevel={2}>
            <p>{oldText(version)}</p>
        </Callout>
    ) : null;
};

const Device = ({ client, openLogin, onStore }: DeviceProps) => {
    const [loaded, setLoaded] = useState<Loaded>({ state: 'loading', again: false });
    // Each press of Try again counts, and starts the load again.
    const [attempt, setAttempt] = useState(0);
    const heading = useId();
    const focusNext = useFocusAfterDraw();
    const say = useStatus();
    const loading = useRef(false);
    // Whether the load under way was asked for by Try again.
    const retrying = useRef(false);
    // The client the page opened with, whose load is the first. A load for any other, as the demo's
    // switch makes, follows the visitor's own choice as Try again does, so the status line says its
    // result. StrictMode runs the first load twice, and both runs read this client, so neither
    // speaks.
    const opened = useRef(client);
    // Whether a load has drawn the list or the failure. Until one has, the first HTML's waiting
    // statuses are still in the room and say the load is on its way, so the status line leaves the
    // loading words to them, a switch made before the first load ends included.
    const ended = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        loading.current = true;
        onStore(null);
        setLoaded((now) => ({
            state: 'loading',
            again: now.state !== 'loading' || now.again,
        }));
        // The first load says nothing here, since a visitor arriving reads the page as it draws.
        const asked = retrying.current || client !== opened.current;
        if (asked && ended.current)
            say(() => (loading.current && !signal.aborted ? 'Loading the device.' : null), {
                settle: WAIT,
            });
        client.info(signal).then(
            (info) => {
                if (signal.aborted) return;
                loading.current = false;
                const store = storeFrom(info);
                const link = createLink();
                ended.current = true;
                setLoaded({ state: 'loaded', store, link });
                if (asked) say(isBelow(versionOf(info)) ? LOADED_OLD : 'Device loaded.');
                onStore(store);
                retrying.current = false;
                keepLive(
                    client,
                    { store, link },
                    { say, onSessionEnded: openLogin, page: browserPage() },
                    signal
                );
            },
            (error: unknown) => {
                if (signal.aborted) return;
                loading.current = false;
                retrying.current = false;
                if (error instanceof SessionEnded) {
                    openLogin();
                    return;
                }
                window.setTimeout(() => {
                    if (signal.aborted) return;
                    ended.current = true;
                    setLoaded({ state: 'failed' });
                }, SETTLE);
            }
        );
        return () => controller.abort();
    }, [client, openLogin, onStore, say, attempt]);

    const tryAgain = () => {
        retrying.current = true;
        setAttempt((at) => at + 1);
        // Try again goes with the failure, so focus goes to what is loading again.
        focusNext(heading);
    };

    const failed = loaded.state === 'failed';
    const waiting = loaded.state === 'loading';
    const first = waiting && !loaded.again;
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
            {loaded.state === 'loaded' ? <OutOfDate link={loaded.link} /> : null}
            {/*
             * On the first load the waiting statuses are the busy signal, and design-kit keeps a
             * status out of a busy part, so the room is busy only while a later load runs.
             */}
            <div className="dk-room" aria-busy={waiting && !first ? true : undefined}>
                {waiting ? (
                    <div className="dk-room-copy" aria-hidden="true" inert>
                        <Terms info={ROOM} />
                    </div>
                ) : null}
                {first ? <PageWaiting /> : null}
                {waiting && !first ? <p className="dk-loading">Loading the device.</p> : null}
                {loaded.state === 'loaded' ? <Shown store={loaded.store} /> : null}
            </div>
            <noscript>
                <p className="dk-muted">
                    Faceplate needs JavaScript. Turn it on in this browser and reload the page.
                </p>
            </noscript>
        </section>
    );
};

/**
 * The page: design-kit's app frame, with the device's section and the theme switch in its body. A
 * `notice` is drawn first in the body, as the demo draws its own, since it is known when the first
 * HTML is drawn. The notice for a kvmd below the floor is known only once the device answers, so it
 * is drawn last, from the store the Device section hands up, and moves nothing as it comes.
 */
export const App = ({ notice, ...props }: Props & { readonly notice?: ReactNode }) => {
    const theme = useRef<HTMLDivElement>(null);
    const [store, setStore] = useState<DeviceStore | null>(null);
    useEffect(() => (theme.current ? attachThemeSwitch(theme.current) : undefined), []);
    return (
        <StatusProvider>
            <SkipLink />
            <div className="dk-app">
                <header className="dk-app-bar">
                    <h1 className="dk-app-title">Faceplate</h1>
                </header>
                <main id="main-content" tabIndex={0} className="dk-app-body">
                    {notice}
                    <Device {...props} onStore={setStore} />
                    <div ref={theme}>
                        <ThemeSwitch
                            waits
                            noscript=""
                            note="Your choice is saved in this browser."
                        />
                    </div>
                    {store ? <OldKvmd store={store} /> : null}
                </main>
            </div>
        </StatusProvider>
    );
};
