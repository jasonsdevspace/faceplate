import { deviceTransport } from './device.ts';
import { mount } from './mount.tsx';
import { page } from './page.tsx';

mount(page(deviceTransport()));
