/**
 * The page's screens, each at an address of its own beside the others in the extra's folder, so
 * every relative address in the page holds on each, and a reload opens the screen it left. The
 * build reads it in Node to render each screen's first HTML, so it imports nothing.
 */
export type Screen = 'overview' | 'computers';

/** Each screen's file, relative to the extra's folder, and the words its tab and title take. */
export const SCREENS: Readonly<Record<Screen, { readonly file: string; readonly label: string }>> =
    {
        overview: { file: './', label: 'Overview' },
        computers: { file: 'computers.html', label: 'Computers' },
    };

/** The screens in the order their tabs take. */
export const ORDER: readonly Screen[] = ['overview', 'computers'];

/**
 * The screen an address opens: the Computers screen at its file, with or without `.html`, since
 * GitHub Pages and Vite's dev server serve the file at both, and the overview anywhere else.
 */
export const screenAt = (pathname: string): Screen =>
    /\/computers(\.html)?$/.test(pathname) ? 'computers' : 'overview';

/** A screen's title, which its file's `<title>` and the page's `document.title` take. */
export const screenTitle = (screen: Screen): string =>
    screen === 'overview' ? 'Faceplate' : `${SCREENS[screen].label} - Faceplate`;
