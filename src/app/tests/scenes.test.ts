import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inPageTransport } from '../../demo/in-page.ts';
import { SETTINGS } from '../../stand-in/settings.ts';
import { EVENT_PARTS, type Profile, type Scene } from '../../stand-in/stand-in.ts';
import type { KvmdSocket } from '../kvmd.ts';
import { createDeviceStore, DEPTH, isFields, type PartName, PARTS } from '../live.ts';

/*
 * A recorded scene reaching the page through the demo's transport, into the store the extra
 * ships, on a fake clock, and the stand-in's merge depths held to the store's.
 */

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

const toEmpty = (profile: Profile): Scene => {
    const scene = profile.scenes?.find(({ name }) => name === 'to an empty port');
    if (!scene) throw new Error('no scene to an empty port');
    return scene;
};

const textsOf = (socket: KvmdSocket) => {
    const texts: string[] = [];
    socket.addEventListener('message', ({ data }) => {
        if (typeof data === 'string') texts.push(data);
    });
    return texts;
};

const post = (transport: ReturnType<typeof inPageTransport>, scene: Scene) =>
    transport.fetch(
        new Request(
            new URL(`${scene.request.path.slice(1)}?${scene.request.query}`, transport.base),
            {
                method: scene.request.method,
            }
        )
    );

describe.each(SETTINGS.filter(([name]) => name.startsWith('v4plus')))(
    'a scene through the demo’s transport, %s',
    (_name, profile) => {
        it('reaches the page’s store at its recorded times', async () => {
            const transport = inPageTransport(profile);
            const socket = transport.openSocket(new URL('api/ws?stream=0', transport.base));
            const store = createDeviceStore();
            socket.addEventListener('message', ({ data }) => {
                const read: unknown = typeof data === 'string' ? JSON.parse(data) : undefined;
                if (!isFields(read) || !isFields(read['event'])) return;
                const part = PARTS.find((each: PartName) => each === read['event_type']);
                if (part) store.apply(part, read['event']);
            });
            await vi.advanceTimersByTimeAsync(1000);
            const response = await post(transport, toEmpty(profile));
            expect(response.status).toBe(200);
            const summary = () => store.get().switch?.['summary'];
            expect(summary()).toEqual({ active_id: '1', active_port: 0, synced: true });
            await vi.advanceTimersByTimeAsync(20);
            expect(summary()).toMatchObject({ active_port: 1, synced: false });
            await vi.advanceTimersByTimeAsync(200);
            expect(summary()).toMatchObject({ active_port: 1, synced: true });
            await vi.advanceTimersByTimeAsync(5000);
            expect(store.get().hid?.['keyboard']).toMatchObject({ online: false });
            socket.close();
        });

        it('sends each event to every socket open, and none to one closed', async () => {
            const transport = inPageTransport(profile);
            const sockets = [1, 2, 3].map(() =>
                transport.openSocket(new URL('api/ws?stream=0', transport.base))
            );
            const texts = sockets.map(textsOf);
            await vi.advanceTimersByTimeAsync(1000);
            const opening = texts.map((each) => each.length);
            sockets[2]?.close();
            const scene = toEmpty(profile);
            await post(transport, scene);
            await vi.advanceTimersByTimeAsync(Math.max(...scene.events.map(({ at }) => at)) + 1);
            const expected = scene.events.map(({ event_type, event }) =>
                JSON.stringify({ event_type, event })
            );
            expect(texts.map((each, at) => each.slice(opening[at]))).toEqual([
                expected,
                expected,
                [],
            ]);
        });
    }
);

describe("the stand-in's merge depths", () => {
    it("are the page store's for every part both merge", () => {
        const parts = PARTS.filter((part) => part !== 'info');
        expect(Object.keys(EVENT_PARTS).sort()).toEqual([...parts].sort());
        expect(parts.map((part) => [part, EVENT_PARTS[part]?.depth])).toEqual(
            parts.map((part) => [part, DEPTH[part]])
        );
    });
});
