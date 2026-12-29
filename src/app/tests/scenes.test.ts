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

/** The page's store, filled by every event the socket hands over. */
const storeOn = (socket: KvmdSocket) => {
    const store = createDeviceStore();
    socket.addEventListener('message', ({ data }) => {
        const read: unknown = typeof data === 'string' ? JSON.parse(data) : undefined;
        if (!isFields(read) || !isFields(read['event'])) return;
        const part = PARTS.find((each: PartName) => each === read['event_type']);
        if (part) store.apply(part, read['event']);
    });
    return store;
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
            const store = storeOn(socket);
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
            const last = toEmpty(profile).events.findLast(({ event_type }) => event_type === 'hid');
            const hid = isFields(last?.event) ? last.event : {};
            expect(store.get().hid).toMatchObject({
                keyboard: hid['keyboard'],
                mouse: hid['mouse'],
            });
            expect(store.get().hid?.['keyboard']).toMatchObject({ online: false });
            socket.close();
        });

        it('plays every scene in recorded order into the store, each leaving the port it asked for', async () => {
            const transport = inPageTransport(profile);
            const socket = transport.openSocket(new URL('api/ws?stream=0', transport.base));
            const store = storeOn(socket);
            await vi.advanceTimersByTimeAsync(1000);
            for (const scene of profile.scenes ?? []) {
                expect((await post(transport, scene)).status, scene.name).toBe(200);
                await vi.advanceTimersByTimeAsync(
                    Math.max(0, ...scene.events.map(({ at }) => at)) + 1
                );
                const asked = Number(new URLSearchParams(scene.request.query).get('port'));
                expect(store.get().switch?.['summary'], scene.name).toMatchObject({
                    active_port: asked,
                    synced: true,
                });
            }
            socket.close();
        });

        it('keeps a scene sent during the opening replay behind the state it changes', async () => {
            // The scene's events are timed at once, so they fall while the opening events are
            // still being handed over a task apart.
            const scene = toEmpty(profile);
            const now = { ...scene, events: scene.events.map((event) => ({ ...event, at: 0 })) };
            const transport = inPageTransport({ ...profile, scenes: [now] });
            const socket = transport.openSocket(new URL('api/ws?stream=0', transport.base));
            const store = storeOn(socket);
            let posted = false;
            socket.addEventListener('message', () => {
                if (posted) return;
                posted = true;
                void post(transport, now);
            });
            await vi.advanceTimersByTimeAsync(1000);
            expect(posted).toBe(true);
            expect(store.get().switch?.['summary']).toEqual({
                active_id: '2',
                active_port: 1,
                synced: true,
            });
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
