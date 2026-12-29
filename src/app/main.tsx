import { deviceTransport } from './device.ts';
import { mount } from './mount.tsx';
import { page } from './page.tsx';
import { screenAt } from './screens.ts';

mount(page(deviceTransport(), screenAt(window.location.pathname)));
