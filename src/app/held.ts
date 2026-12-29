import { useEffect, useState } from 'react';

/** How long the drive light's On stays after the light goes out, in milliseconds. */
const HOLD = 1000;

/** Whether a light has been on within the last `HOLD`. */
export const useHeld = (on: boolean) => {
    const [held, setHeld] = useState(false);
    useEffect(() => {
        if (on) {
            setHeld(true);
            return undefined;
        }
        const timer = window.setTimeout(() => setHeld(false), HOLD);
        return () => window.clearTimeout(timer);
    }, [on]);
    return held;
};
