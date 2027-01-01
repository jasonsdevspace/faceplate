/**
 * The Switch's ports as tiles, each with its state in words and a button that makes it the port in
 * use. This is a chunk of its own, loaded only once the Switch reports ports, so a device with no
 * Switch never loads it.
 */
import { waitOf } from '@jasonsdevspace/design-kit/controls';
import { Button, Callout, useBusy, useStatus } from '@jasonsdevspace/design-kit/react';
import { type RefObject, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';

import { useHeld } from './held.ts';
import { field, type KvmdClient, Refused, SessionEnded } from './kvmd.ts';
import type { DeviceStore, LinkState } from './live.ts';
import { portFlag, titleOf, wordsOf } from './ports.ts';
import { Tile } from './tile.tsx';

/**
 * How long the Switch has to report the change after kvmd takes the request, in milliseconds. The
 * recordings report it in about 200.
 */
export const SYNC_DEADLINE = 8000;

/** What failed, for the danger callout. */
type Failure = { readonly port: number; readonly kind: 'unreached' | 'refused' | 'unsynced' };

const FAILED: Readonly<Record<Failure['kind'], string>> = {
    unreached:
        "Faceplate couldn't reach the PiKVM. Check that it's on and connected to your network.",
    refused: 'The PiKVM turned the request down. Press "Use" to try again.',
    unsynced:
        "The Switch didn't report the change. Check that it's connected to the PiKVM. If it switches later, this page updates.",
};

/**
 * Whether `on` has held for the `--dk-wait` the ports' busy button waits before it is drawn busy,
 * read from the list that holds the ports, so a switch as fast as the recorded ones draws no port
 * off.
 */
const useLate = (on: boolean, list: RefObject<HTMLElement | null>) => {
    const [late, setLate] = useState(false);
    useEffect(() => {
        if (!on) {
            setLate(false);
            return undefined;
        }
        const wait = waitOf(list.current ?? document.documentElement);
        const timer = window.setTimeout(() => setLate(true), wait);
        return () => window.clearTimeout(timer);
    }, [on, list]);
    return late;
};

/** One port's tile. */
const Port = ({
    sw,
    port,
    inUse,
    busy,
    off,
    choose,
}: {
    readonly sw: unknown;
    readonly port: number;
    readonly inUse: boolean;
    readonly busy: boolean;
    readonly off: boolean;
    readonly choose: (port: number) => void;
}) => {
    const detail = useId();
    const label = useId();
    const name = useId();
    const busyRef = useBusy<HTMLButtonElement>();
    const title = titleOf(sw, port);
    const drive = portFlag(sw, port, 'atx', 'leds', 'hdd');
    const held = useHeld(drive === true);
    return (
        <Tile
            title={title.text}
            own={title.own}
            titleId={name}
            words={wordsOf(sw, port, held || drive)}
            detail={detail}
        >
            <Button
                ref={busyRef}
                current={inUse ? true : undefined}
                busy={busy ? `Switching to ${title.text}.` : false}
                off={off}
                aria-labelledby={`${label} ${name}`}
                aria-describedby={detail}
                onClick={() => choose(port)}
            >
                <span className="dk-button-label" id={label}>
                    {inUse ? 'In use' : 'Use'}
                </span>
            </Button>
        </Tile>
    );
};

/**
 * The ports, the danger callout for a switch that failed, and the line said once a port is in use,
 * whether this page or another asked for it. While the socket is not holding, the store may not
 * show where the Switch is, so every button is off and no request goes out.
 */
const Ports = ({
    store,
    link,
    client,
    heading,
    openLogin,
}: {
    readonly store: DeviceStore;
    readonly link: LinkState;
    readonly client: KvmdClient;
    readonly heading: string;
    readonly openLogin: () => void;
}) => {
    const { switch: sw } = useSyncExternalStore(store.subscribe, store.get, store.get);
    const live = useSyncExternalStore(link.subscribe, link.get, link.get) === 'live';
    const say = useStatus();
    const [asked, setAsked] = useState<number | null>(null);
    const [failure, setFailure] = useState<Failure | null>(null);
    const list = field(sw, 'model', 'ports');
    const ports = Array.isArray(list) ? list.length : 0;
    const active = field(sw, 'summary', 'active_port');
    const synced = field(sw, 'summary', 'synced') === true;
    const now = typeof active === 'number' && active >= 0 ? active : undefined;
    // No port is in use while the Switch moves, and the port it moves to is busy.
    const inUse = synced ? now : undefined;
    const moving = asked !== null || !synced;
    const rows = useRef<HTMLUListElement>(null);
    const late = useLate(moving, rows);

    // The port in use is said once each time it changes, and never as the screen first draws.
    const said = useRef(inUse);
    useEffect(() => {
        if (inUse === undefined || inUse === said.current) return;
        said.current = inUse;
        say(`${titleOf(sw, inUse).text} is in use now.`);
    }, [inUse, sw, say]);

    // A report that comes after the deadline ends the failure it caused, as its words promise.
    useEffect(() => {
        if (failure?.kind === 'unsynced' && inUse === failure.port) setFailure(null);
    }, [failure, inUse]);

    // The wait ends once the Switch reports the port asked for, or fails at the deadline.
    useEffect(() => {
        if (asked === null) return undefined;
        if (inUse === asked) {
            setAsked(null);
            return undefined;
        }
        const timer = window.setTimeout(() => {
            setAsked(null);
            setFailure({ port: asked, kind: 'unsynced' });
        }, SYNC_DEADLINE);
        return () => window.clearTimeout(timer);
    }, [asked, inUse]);

    const choose = (port: number) => {
        if (port === inUse || moving || !live) return;
        setFailure(null);
        setAsked(port);
        client.setActive(port).catch((error: unknown) => {
            setAsked(null);
            if (error instanceof SessionEnded) {
                openLogin();
                return;
            }
            setFailure({ port, kind: error instanceof Refused ? 'refused' : 'unreached' });
        });
    };

    // The callout and the list are one box, since the room draws one element over its copy.
    return (
        <div className="dk-stack">
            <Callout
                tone="danger"
                live="alert"
                title={
                    failure
                        ? `Faceplate couldn't switch to ${titleOf(sw, failure.port).text}`
                        : undefined
                }
            >
                {failure ? <p>{FAILED[failure.kind]}</p> : null}
            </Callout>
            <ul ref={rows} className="dk-rows dk-rows-tiles" role="list" aria-labelledby={heading}>
                {Array.from({ length: ports }, (_, port) => (
                    <Port
                        key={port}
                        sw={sw}
                        port={port}
                        inUse={port === inUse}
                        busy={port === asked || (!synced && port === now)}
                        off={
                            !live ||
                            (late && moving && port !== asked && !(port === now && !synced))
                        }
                        choose={choose}
                    />
                ))}
            </ul>
        </div>
    );
};

export default Ports;
