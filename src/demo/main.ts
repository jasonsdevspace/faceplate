/** The demo's entry: the same page, reading the V4 Plus profile from the core inside it. */
import { mount } from '../app/mount.tsx';
import v4plus from '../stand-in/profiles/v4plus.json' with { type: 'json' };
import { inPageTransport } from './in-page.ts';

mount(inPageTransport(v4plus));
