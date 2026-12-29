/** The demo's entry: its own page, reading the profiles from the stand-in's core inside it. */
import { mount } from '../app/mount.tsx';
import { screenAt } from '../app/screens.ts';
import { page } from './page.tsx';

mount(page(undefined, screenAt(window.location.pathname)));
