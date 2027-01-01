import { attachThemeSwitch, waitOf } from '@jasonsdevspace/design-kit/controls';
import {
    Button,
    Callout,
    SkipLink,
    StatusProvider,
    ThemeSwitch,
    useFocusAfterDraw,
    useStatus,
} from '@jasonsdevspace/design-kit/react';
import {
    Component,
    lazy,
    type ReactNode,
    type RefObject,
    Suspense,
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react';

import { isBelow, LOADED_OLD, OLD_TITLE, oldText } from './floor.ts';
import { useHeld } from './held.ts';
import { type KvmdClient, SessionEnded, versionOf } from './kvmd.ts';
import {
    browserPage,
    createLink,
    type DeviceState,
    type DeviceStore,
    keepLive,
    type LinkState,
    LOST_TEXT,
    LOST_TITLE,
    storeFrom,
} from './live.ts';
import {
    DRIVE_LIGHT,
    RECONNECTING,
    sayAlerts,
    type Section,
    SECTIONS,
    STALLED,
    type Term,
    UNKNOWN,
    UNREACHED,
    type Value,
} from './overview.ts';
import { portCount } from './port-count.ts';
import { ORDER, type Screen, screenAt, SCREENS, screenTitle } from './screens.ts';
import { TilesCopy } from './tile.tsx';

/**
 * How long a failure waits after the callout empties, so a failure that comes back at once is
 * still a change a screen reader hears.
 */
const SETTLE = 100;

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

/**
 * The page's own waiting line, and its reload line once the script is plainly slow or blocked. The
 * first HTML draws them in the Model room before the script arrives, and the first load keeps them,
 * the same nodes, until the values or the failure draw, so hydration never swaps them for a line
 * that waits again. They have no box around them, since design-kit's room places only the statuses
 * that are its own children, and in a wrapper the later one would hold its room while it waits.
 */
const PageWaiting = () => (
    <>
        <div className="dk-waiting" role="status">
            <p className="dk-loading">Loading Faceplate.</p>
        </div>
        <div className="dk-waiting stalled" role="status">
            <p className="dk-loading">{STALLED}</p>
        </div>
    </>
);

/**
 * A value in its room: the badge, a pause for a screen reader, and the words. It is one span,
 * since a room that keeps its copy draws the copy and one element over each other, and bare text
 * would drop below the copy.
 */
const Shown = ({ value }: { readonly value: Value }) => {
    const badge =
        value.badge === undefined ? null : (
            <span className={`dk-badge fp-${value.tone ?? 'warning'}`}>{value.badge}</span>
        );
    const words =
        value.text === undefined ? null : (
            <span translate={value.own ? 'no' : undefined}>{value.text}</span>
        );
    const pause = badge && words ? <span className="dk-visually-hidden">,</span> : null;
    return value.badgeAfter ? (
        <span>
            {words}
            {pause} {badge}
        </span>
    ) : (
        <span>
            {badge}
            {pause} {words}
        </span>
    );
};

/**
 * A room's copy. Where it holds the reload line it is drawn in the status's own markup, where it
 * holds a badge in the badge's, and in a room that also holds a loading line in that line's own
 * paragraph, so the room is as tall as what it sizes under every font and text setting, WCAG's
 * text spacing included.
 */
const Copy = ({
    words,
    line,
}: {
    readonly words: string | Value;
    /** Whether the room also holds a loading line. */
    readonly line: boolean;
}) => {
    if (typeof words !== 'string') return <Shown value={words} />;
    if (words === STALLED)
        return (
            <div className="dk-waiting">
                <p className="dk-loading">{STALLED}</p>
            </div>
        );
    return line ? <p className="dk-loading">{words}</p> : words;
};

/** Where the load stands, for every section's values. */
type Stage =
    | { readonly kind: 'first' }
    | { readonly kind: 'again' }
    | { readonly kind: 'failed' }
    | { readonly kind: 'shown'; readonly state: DeviceState; readonly stale: boolean };

/**
 * A term's value in this stage. kvmd may send the drive light ten times a second, so its On is held
 * for `HOLD` after the light goes out, and its word changes at most about once a second.
 */
const useValue = (term: Term, stage: Stage): Value | undefined => {
    const value = stage.kind === 'shown' ? term.read(stage.state) : undefined;
    const held = useHeld(term.term === DRIVE_LIGHT && value?.text === 'On');
    return held && value?.text === 'Off' ? { text: 'On' } : value;
};

/** What a section's rooms show while their values are not there. */
interface Missing {
    /** The first HTML's statuses, in the section's first room on the first load. */
    readonly lead?: ReactNode;
    /** The loading line, in the section's first room while its values are on their way. */
    readonly line?: string | undefined;
    /**
     * Whether a failed load leaves the section's values saying why, as it does below the Device
     * section.
     */
    readonly unread?: boolean;
    /**
     * Whether the section's first room holds a loading line at any stage, so its copy is drawn in
     * the line's markup from the first HTML on.
     */
    readonly lined?: boolean;
}

/**
 * One term and its value. The `dd` holds a room with the copy of the longest words the value can
 * take, marked to keep the copy once the value comes, since a value shorter than its copy would
 * pull everything below it up. While the value is on its way the room is busy, unless it holds the
 * first HTML's statuses, since design-kit keeps a status out of a busy part.
 */
const Row = ({
    term,
    stage,
    first,
    missing,
}: {
    readonly term: Term;
    readonly stage: Stage;
    /** Whether this is the section's first term, which says why the section has no values. */
    readonly first: boolean;
    readonly missing: Missing;
}) => {
    const value = useValue(term, stage);
    // A part that never came while the link is stale will not draw, so its rooms stop waiting.
    const lost = stage.kind === 'shown' && stage.stale;
    const failed = stage.kind === 'failed';
    const lead = first ? missing.lead : undefined;
    const busy = value === undefined && !lost && !failed && lead === undefined;
    const instead = (): ReactNode => {
        if (lost) return <span>{first ? RECONNECTING : UNKNOWN.text}</span>;
        // A reader who moves straight to a section never hears the Device section's callout, so the
        // section's first value says what happened.
        if (failed) return missing.unread ? <span>{first ? UNREACHED : UNKNOWN.text}</span> : null;
        if (lead !== undefined) return lead;
        return first && missing.line !== undefined ? (
            <p className="dk-loading">{missing.line}</p>
        ) : null;
    };
    return (
        <div>
            <dt>{term.term}</dt>
            <dd>
                <div className="dk-room dk-room-keep-copy" aria-busy={busy ? true : undefined}>
                    <div className="dk-room-copy" aria-hidden="true" inert>
                        <Copy words={term.longest} line={first && missing.lined === true} />
                    </div>
                    {value === undefined ? instead() : <Shown value={value} />}
                </div>
            </dd>
        </div>
    );
};

/**
 * A section's terms, drawn by the one component from the first HTML to the values, so hydration
 * and every later render keep the `dl` and `dt` nodes and change only what is inside each `dd`.
 */
const Facts = ({
    section,
    stage,
    missing,
}: {
    readonly section: Section;
    readonly stage: Stage;
    readonly missing: Missing;
}) => (
    <dl className="dk-terms">
        {section.terms.map((term, at) => (
            <Row key={term.term} term={term} stage={stage} first={at === 0} missing={missing} />
        ))}
    </dl>
);

/** A section below the Device section, named by its heading. */
const Part = ({
    section,
    stage,
    line,
}: {
    readonly section: Section;
    readonly stage: Stage;
    readonly line: string | undefined;
}) => {
    const heading = useId();
    return (
        <section aria-labelledby={heading}>
            <h2 id={heading}>{section.title}</h2>
            <Facts section={section} stage={stage} missing={{ line, unread: true, lined: true }} />
        </section>
    );
};

/** What the sections read before a load has filled a store and a link. */
const IDLE = {
    subscribe: () => () => undefined,
    get: () => undefined,
};

/**
 * Where the load stands for every section, read from the store and the link once a load fills
 * them, so the sections are the same components from the first HTML to the values.
 */
const useStage = (loaded: Loaded): Stage => {
    const store = loaded.state === 'loaded' ? loaded.store : IDLE;
    const link = loaded.state === 'loaded' ? loaded.link : IDLE;
    const state = useSyncExternalStore(store.subscribe, store.get, store.get);
    const now = useSyncExternalStore(link.subscribe, link.get, link.get);
    if (loaded.state === 'failed') return { kind: 'failed' };
    if (loaded.state === 'loading') return { kind: loaded.again ? 'again' : 'first' };
    return { kind: 'shown', state: state ?? {}, stale: now === 'stale' };
};

/**
 * Says the alerts as a part of the status line of their own, so a line the link says in the same
 * moment, such as that Faceplate reconnected, is heard as well.
 */
const Alerts = ({ store }: { readonly store: DeviceStore }) => {
    const say = useStatus();
    useEffect(() => sayAlerts(store, say), [store, say]);
    return null;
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
/**
 * The device's load, kept above the screens since more than one reads its store and link: it
 * loads, keeps the store live and says the result of a load a visitor asked for.
 */
const useDevice = (
    client: KvmdClient,
    openLogin: () => void,
    body: RefObject<HTMLElement | null>
) => {
    const [loaded, setLoaded] = useState<Loaded>({ state: 'loading', again: false });
    // Each press of Try again counts, and starts the load again.
    const [attempt, setAttempt] = useState(0);
    const say = useStatus();
    const loading = useRef(false);
    // Whether the load under way was asked for by Try again.
    const retrying = useRef(false);
    // The client the page opened with, whose load is the first. A load for any other, as the demo's
    // switch makes, follows the visitor's own choice as Try again does, so the status line says its
    // result. StrictMode runs the first load twice, and both runs read this client, so neither
    // speaks.
    const opened = useRef(client);
    // Whether a load has drawn the values or the failure. Until one has, the first HTML's waiting
    // statuses are still in the Model room and say the load is on its way, so the status line
    // leaves the loading words to them, a switch made before the first load ends included.
    const ended = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        loading.current = true;
        setLoaded((now) => ({
            state: 'loading',
            again: now.state !== 'loading' || now.again,
        }));
        // The first load says nothing here, since a visitor arriving reads the page as it draws.
        const asked = retrying.current || client !== opened.current;
        if (asked && ended.current)
            say(() => (loading.current && !signal.aborted ? 'Loading the device.' : null), {
                // Settled for the `--dk-wait` the screen's loading line waits by, in the body.
                settle: waitOf(body.current ?? document.documentElement),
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
    }, [client, openLogin, say, attempt, body]);

    const tryAgain = () => {
        retrying.current = true;
        setAttempt((at) => at + 1);
    };
    return { loaded, tryAgain };
};

/** A screen's props: where the load stands, Try again, and the id its heading takes. */
interface ScreenProps {
    readonly loaded: Loaded;
    readonly tryAgain: () => void;
    readonly heading: string;
}

/** The failure of a load, with Try again, at the top of whichever screen is shown. */
const Unreached = ({
    failed,
    tryAgain,
}: {
    readonly failed: boolean;
    readonly tryAgain: () => void;
}) => (
    <Callout
        tone="danger"
        live="alert"
        title={failed ? UNREACHED : undefined}
        actions={failed ? <Button onClick={tryAgain}>Try again</Button> : undefined}
    >
        {failed ? <p>Check that the PiKVM is on and connected to your network.</p> : null}
    </Callout>
);

/** The overview: the device's four sections, drawn from the load above it. */
const Overview = ({ loaded, tryAgain, heading }: ScreenProps) => {
    const failed = loaded.state === 'failed';
    const waiting = loaded.state === 'loading';
    const first = waiting && !loaded.again;
    const stage = useStage(loaded);
    const [device, ...parts] = SECTIONS;
    return (
        <div className="dk-sections">
            <section aria-labelledby={heading}>
                <h2 id={heading} tabIndex={-1}>
                    {device.title}
                </h2>
                <Unreached failed={failed} tryAgain={tryAgain} />
                {/*
                 * The Device section's values stay empty after a failure, since its callout sits
                 * above them and says why.
                 */}
                <Facts
                    section={device}
                    stage={stage}
                    missing={{
                        lead: first ? <PageWaiting /> : undefined,
                        line: waiting && !first ? 'Loading the device.' : undefined,
                    }}
                />
                <noscript>
                    <p className="dk-muted">
                        Faceplate needs JavaScript. Turn it on in this browser and reload the page.
                    </p>
                </noscript>
            </section>
            {parts.map((section) => (
                <Part
                    key={section.title}
                    section={section}
                    stage={stage}
                    // The first load's statuses are in the Device section, and with scripts off a
                    // loading line here would stay up, so the other sections show none then.
                    line={first ? undefined : 'Loading.'}
                />
            ))}
        </div>
    );
};

/** The Switch's ports and their switching, loaded only once a Switch reports ports. */
const Ports = lazy(() => import('./computers.tsx'));

/**
 * The ports' chunk failing to load, as after Faceplate is updated under an open tab or the session
 * ends, shows design-kit's danger callout with a reload in the ports' place, and the page stays.
 */
class Opened extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
    override state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    override render() {
        const { failed } = this.state;
        // The callout is drawn empty from the start, so its words are read as they come, and it
        // shares one box with the ports, since the room draws one element over its copy.
        return (
            <div className="dk-stack">
                <Callout
                    tone="danger"
                    live="alert"
                    title={failed ? "Faceplate couldn't open Computers" : undefined}
                    actions={
                        failed ? (
                            <Button onClick={() => window.location.reload()}>
                                Reload the page
                            </Button>
                        ) : undefined
                    }
                >
                    {failed ? (
                        <p>
                            Faceplate might have been updated since this tab opened, or you were
                            signed out.
                        </p>
                    ) : null}
                </Callout>
                {failed ? null : this.props.children}
            </div>
        );
    }
}

/**
 * The line under the Computers heading, which the first HTML draws, so the screen's largest paint
 * never waits for the device.
 */
const COMPUTERS_LEAD =
    'Each port on the PiKVM Switch connects one computer. Press "Use" on a port to control that computer through the PiKVM. Its button then reads "In use".';

/** The words the Computers screen's loading line takes. */
const LOADING_COMPUTERS = 'Loading the computers.';

/**
 * The Computers screen: its heading, then the ports once the Switch's whole state has come. Its
 * frame is in the entry, so the first HTML of its own file draws it, and the ports' chunk loads
 * only on a device whose Switch reports ports.
 */
const Computers = ({
    loaded,
    tryAgain,
    heading,
    client,
    openLogin,
}: ScreenProps & { readonly client: KvmdClient; readonly openLogin: () => void }) => {
    const stage = useStage(loaded);
    const ports = stage.kind === 'shown' ? portCount(stage.state) : undefined;
    const failed = stage.kind === 'failed';
    const lost = stage.kind === 'shown' && stage.stale;
    const first = stage.kind === 'first';
    const waiting = ports === undefined && !failed && !lost;
    const line = <p className="dk-loading">{LOADING_COMPUTERS}</p>;
    // The first load holds the first HTML's own statuses, which design-kit keeps out of a busy part.
    const instead = first ? <PageWaiting /> : waiting ? line : lost ? <p>{RECONNECTING}</p> : null;
    return (
        <div className="dk-sections">
            <section aria-labelledby={heading}>
                <h2 id={heading} tabIndex={-1}>
                    Computers
                </h2>
                <p>{COMPUTERS_LEAD}</p>
                <Unreached failed={failed} tryAgain={tryAgain} />
                {/*
                 * The room keeps its copy once the ports come, as the overview's rooms keep theirs,
                 * so ports whose words are shorter than the copy's leave everything below in place.
                 */}
                <div
                    className="dk-room dk-room-keep-copy"
                    aria-busy={waiting && !first ? true : undefined}
                >
                    {failed ? null : (
                        <div className="dk-room-copy" aria-hidden="true" inert>
                            <TilesCopy />
                        </div>
                    )}
                    {ports !== undefined && ports > 0 && loaded.state === 'loaded' ? (
                        <Opened>
                            <Suspense fallback={line}>
                                <Ports
                                    store={loaded.store}
                                    link={loaded.link}
                                    client={client}
                                    heading={heading}
                                    openLogin={openLogin}
                                />
                            </Suspense>
                        </Opened>
                    ) : (
                        instead
                    )}
                </div>
                <noscript>
                    <p className="dk-muted">
                        Faceplate needs JavaScript. Turn it on in this browser and reload the page.
                    </p>
                </noscript>
            </section>
        </div>
    );
};

/** The screen a visitor is on, which follows Back and Forward. */
const useScreen = (first: Screen, arrived: () => void) => {
    const [screen, setScreen] = useState(first);
    useEffect(() => {
        // Back and Forward move focus to the screen they open, as a tab does.
        const moved = () => {
            setScreen(screenAt(window.location.pathname));
            arrived();
        };
        window.addEventListener('popstate', moved);
        return () => window.removeEventListener('popstate', moved);
    }, [arrived]);
    useEffect(() => {
        document.title = screenTitle(screen);
    }, [screen]);
    return [screen, setScreen] as const;
};

/** The screens' links at the frame's foot, shown only on a device whose Switch reports ports. */
const Tabs = ({ screen, go }: { readonly screen: Screen; readonly go: (to: Screen) => void }) => (
    <nav className="dk-app-tabs dk-tabbar" aria-label="Screens">
        <ul>
            {ORDER.map((each) => (
                <li key={each}>
                    <a
                        href={SCREENS[each].file}
                        aria-current={each === screen ? 'page' : undefined}
                        onClick={(event) => {
                            // A click that asks for a new tab or window is the browser's.
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                                return;
                            event.preventDefault();
                            go(each);
                        }}
                    >
                        {SCREENS[each].label}
                    </a>
                </li>
            ))}
        </ul>
    </nav>
);

/** The store's state, or none before a load has filled one. */
const useDeviceState = (loaded: Loaded) => {
    const store = loaded.state === 'loaded' ? loaded.store : IDLE;
    return useSyncExternalStore(store.subscribe, store.get, store.get);
};

/**
 * design-kit's app frame, with the screen shown and the theme switch in its body and the screens'
 * links at its foot. A `notice` is drawn first in the body, as the demo draws its own, since it is
 * known when the first HTML is drawn. The notice for a kvmd below the floor is known only once the
 * device answers, so it is drawn last, and moves nothing as it comes.
 */
const Frame = ({
    client,
    openLogin,
    notice,
    screen: first,
}: Props & { readonly notice?: ReactNode; readonly screen: Screen }) => {
    const theme = useRef<HTMLDivElement>(null);
    const body = useRef<HTMLElement>(null);
    const { loaded, tryAgain } = useDevice(client, openLogin, body);
    const heading = useId();
    const focusNext = useFocusAfterDraw();
    const arrived = useCallback(() => focusNext(heading), [focusNext, heading]);
    const [screen, setScreen] = useScreen(first, arrived);
    // Whether this visit has shown the Switch's ports, so losing them moves focus with the screen.
    const shownPorts = useRef(false);
    const say = useStatus();
    const state = useDeviceState(loaded);
    const ports = portCount(state ?? {});
    const tabs = ports !== undefined && ports > 0;
    if (tabs) shownPorts.current = true;
    useEffect(() => (theme.current ? attachThemeSwitch(theme.current) : undefined), []);
    // A device whose Switch reports no ports has no Computers screen, so an address kept from
    // another device opens the overview in its place.
    useEffect(() => {
        if (screen === 'computers' && ports === 0) {
            window.history.replaceState(null, '', SCREENS.overview.file);
            setScreen('overview');
            say('This PiKVM has no Switch, so Faceplate shows its overview.');
            // The Switch went away under the visitor, so focus goes with the screen, unless the
            // visitor is elsewhere on the page, such as the demo's device picker.
            const focused = document.activeElement;
            const section = document.getElementById(heading)?.closest('section');
            if (
                shownPorts.current &&
                (focused === null || focused === document.body || section?.contains(focused))
            )
                arrived();
        }
    }, [screen, ports, setScreen, say, arrived, heading]);
    const go = (to: Screen) => {
        if (to !== screen) {
            window.history.pushState(null, '', SCREENS[to].file);
            setScreen(to);
        }
        focusNext(heading);
    };
    const shown = {
        loaded,
        tryAgain: () => {
            tryAgain();
            // Try again goes with the failure, so focus goes to what is loading again.
            focusNext(heading);
        },
        heading,
    };
    return (
        <div className="dk-app">
            <header className="dk-app-bar">
                <h1 className="dk-app-title">Faceplate</h1>
            </header>
            <main id="main-content" tabIndex={0} className="dk-app-body" ref={body}>
                {notice}
                {loaded.state === 'loaded' ? <OutOfDate link={loaded.link} /> : null}
                {screen === 'computers' ? (
                    <Computers {...shown} client={client} openLogin={openLogin} />
                ) : (
                    <Overview {...shown} />
                )}
                {loaded.state === 'loaded' ? <Alerts store={loaded.store} /> : null}
                <div ref={theme}>
                    <ThemeSwitch waits noscript="" note="Your choice is saved in this browser." />
                </div>
                {loaded.state === 'loaded' ? <OldKvmd store={loaded.store} /> : null}
            </main>
            {tabs ? <Tabs screen={screen} go={go} /> : null}
        </div>
    );
};

/** The page: the frame under its status line, opened on the screen its address names. */
export const App = (props: Props & { readonly notice?: ReactNode; readonly screen: Screen }) => (
    <StatusProvider>
        <SkipLink />
        <Frame {...props} />
    </StatusProvider>
);
