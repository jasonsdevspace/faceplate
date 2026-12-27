/**
 * The stand-in's login, checked as kvmd checks its own.
 *
 * kvmd takes a login by the `X-KVMD-User` and `X-KVMD-Passwd` headers, or by the `auth_token`
 * cookie that a login posted to `/api/auth/login` sets. The token here is fixed, so every instance
 * of the stand-in accepts a cookie any other one set, and the server can be restarted under a page
 * that is still open.
 */

/** The one login the stand-in accepts, as a fresh PiKVM's default. */
export const USER = 'admin';
export const PASSWORD = 'admin';

/** The session token the stand-in hands out and accepts, the same on every instance. */
export const TOKEN = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

/** The cookie a login sets, with the attributes kvmd gives it. */
export const SESSION_COOKIE = `auth_token=${TOKEN}; HttpOnly; Path=/; SameSite=Strict`;

/**
 * What a request's login comes to: `missing` when it names none, which kvmd answers with 401, and
 * `refused` when it names a wrong one, which kvmd answers with 403.
 */
export type Login = 'accepted' | 'missing' | 'refused';

/** Whether a user and a password are the stand-in's own. */
export const isOwnLogin = (user: string | null, password: string | null): boolean =>
    user === USER && password === PASSWORD;

/** The value of one cookie in a `Cookie` header, or null when it is not there. */
const cookieValue = (header: string | null, name: string): string | null => {
    for (const pair of (header ?? '').split(';')) {
        const at = pair.indexOf('=');
        if (at !== -1 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
    }
    return null;
};

/**
 * The login a request carries. The headers win over the cookie, as in kvmd, so a wrong user in
 * the headers is refused even beside a good cookie.
 */
export const loginOf = (headers: Headers): Login => {
    const user = headers.get('X-KVMD-User');
    if (user !== null && user !== '')
        return isOwnLogin(user, headers.get('X-KVMD-Passwd')) ? 'accepted' : 'refused';
    const token = cookieValue(headers.get('Cookie'), 'auth_token');
    if (token !== null && token !== '') return token === TOKEN ? 'accepted' : 'refused';
    return 'missing';
};
