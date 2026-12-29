import type { ReactNode } from 'react';

/**
 * A port's tile, as design-kit's tile with actions writes it: its title, its state in words, and
 * one button in the actions group, which moves under the words where they would have less than
 * twelve characters beside it. The Computers screen's room draws four of them as its copy, so the
 * tiles keep the room they will take while the Switch's state is on its way.
 */
export const Tile = ({
    title,
    own,
    words,
    detail,
    titleId,
    children,
}: {
    readonly title: string;
    /** The title's id, which names the button with its own words. */
    readonly titleId?: string;
    /** Whether an owner set the title, which a translator leaves alone. */
    readonly own?: boolean;
    readonly words: string;
    /** The detail's id, which the button is described by. */
    readonly detail?: string;
    readonly children: ReactNode;
}) => (
    <li>
        <div className="dk-row">
            <span className="dk-row-text">
                <span className="dk-row-title" id={titleId} translate={own ? 'no' : undefined}>
                    {title}
                </span>
                <span className="dk-visually-hidden">,</span>{' '}
                <span className="dk-row-detail" id={detail}>
                    {words}
                </span>
            </span>
            <span className="dk-row-actions">{children}</span>
        </div>
    </li>
);

/**
 * The longest words a named port's state takes with each field kvmd sends, which the copy holds. A
 * field kvmd leaves out reads as not known and makes its tile taller.
 */
const LONGEST = 'Port 4. No video connection, no USB connection. Power light off, drive light off.';

/** The Switch's four ports as the room's copy, with no ids, state or handlers. */
export const TilesCopy = () => (
    <ul className="dk-rows dk-rows-tiles" role="list">
        {[1, 2, 3, 4].map((port) => (
            <Tile key={port} title={`Port ${port}`} words={LONGEST}>
                <button type="button" className="dk-button">
                    <span className="dk-button-label">In use</span>
                </button>
            </Tile>
        ))}
    </ul>
);
