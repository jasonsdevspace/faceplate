/**
 * Each recorded profile in each setting, idle or online, for the stand-in's Node adapter and the
 * tests. The demo imports the idle profiles alone, so it never carries the online answers, and it
 * loads the V4 Plus's scenes only on its first switch.
 */
import v2 from './profiles/v2.json' with { type: 'json' };
import v2Online from './profiles/v2-online.json' with { type: 'json' };
import v4plus from './profiles/v4plus.json' with { type: 'json' };
import v4plusOnline from './profiles/v4plus-online.json' with { type: 'json' };
import v4plusScenes from './profiles/v4plus-scenes.json' with { type: 'json' };
import { type Online, type Profile, type Stream, withStream } from './stand-in.ts';

/**
 * The V4 Plus profile with its idle scenes, which a file of their own holds, so the demo carries
 * the profile without them.
 */
export const V4PLUS: Profile = { ...v4plus, scenes: v4plusScenes };

export const PROFILES: Readonly<Record<string, Profile>> = { v2, v4plus: V4PLUS };

export const ONLINE: Readonly<Record<string, Online>> = { v2: v2Online, v4plus: v4plusOnline };

export const STREAMS: readonly Stream[] = ['idle', 'online'];

/** A profile in one setting. */
export const settingOf = (profile: Profile, stream: Stream): Profile =>
    withStream(
        profile,
        stream,
        Object.hasOwn(ONLINE, profile.name) ? ONLINE[profile.name] : undefined
    );

/** Every profile in every setting, each named as `v4plus online`. */
export const SETTINGS: readonly (readonly [string, Profile])[] = Object.values(PROFILES).flatMap(
    (profile) =>
        STREAMS.map((stream) => [`${profile.name} ${stream}`, settingOf(profile, stream)] as const)
);
