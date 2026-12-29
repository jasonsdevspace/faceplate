/**
 * How many ports the Switch reports, which the entry reads to know whether the Computers screen and
 * its tab are shown, kept apart from the chunk's readers so a module both import is not drawn into
 * the entry.
 */
import { field } from './kvmd.ts';
import { type DeviceState, hasWhole } from './live.ts';

/** How many ports the Switch reports, or undefined until its whole state has come. */
export const portCount = (state: DeviceState): number | undefined => {
    if (!hasWhole(state, 'switch')) return undefined;
    const ports = field(state.switch, 'model', 'ports');
    return Array.isArray(ports) ? ports.length : 0;
};
