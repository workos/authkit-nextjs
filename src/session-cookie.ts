import type { cookies } from 'next/headers';
import { serializeCookie } from './cookie.js';
import { WORKOS_COOKIE_NAME } from './env-variables.js';
import { CookieOptions } from './interfaces.js';

/**
 * Browsers drop a cookie whose name and value together exceed 4096 bytes, so a sealed
 * session larger than this is split across numbered cookies (`wos-session.0`,
 * `wos-session.1`, …). Sealed values are ASCII, so characters and bytes are the same.
 * The margin leaves room for the cookie name.
 */
const MAX_CHUNK_LENGTH = 3800;

type CookieStore = Awaited<ReturnType<typeof cookies>>;

/** Satisfied by both `await cookies()` and middleware's `request.cookies`. */
type CookieReader = Pick<CookieStore, 'get' | 'getAll'>;

type CookieWriter = Pick<CookieStore, 'get' | 'getAll' | 'set'>;

interface SessionCookie {
  name: string;
  value: string;
  expired: boolean;
}

function getSessionCookieName(): string {
  return WORKOS_COOKIE_NAME || 'wos-session';
}

function getChunkName(index: number): string {
  return `${getSessionCookieName()}.${index}`;
}

function isSessionCookieName(cookieName: string): boolean {
  const chunkPrefix = `${getSessionCookieName()}.`;
  return (
    cookieName === getSessionCookieName() ||
    (cookieName.startsWith(chunkPrefix) && /^\d+$/.test(cookieName.slice(chunkPrefix.length)))
  );
}

/**
 * The unchunked session cookie's name, plus every numbered chunk the browser sent. The unchunked
 * cookie is always included, so clearing by this list also clears a cookie the request
 * did not carry.
 */
export function getSessionCookieNames(cookies: CookieReader): string[] {
  const chunkNames = cookies
    .getAll()
    .map((cookie) => cookie.name)
    .filter((cookieName) => cookieName !== getSessionCookieName() && isSessionCookieName(cookieName));
  return [getSessionCookieName(), ...chunkNames];
}

/**
 * Reads the sealed session, whether it was written as one cookie or as numbered chunks.
 * The unchunked cookie wins when both are present. An empty value is a cookie expired
 * earlier in this request, which Next's cookie store still returns, so it counts as absent.
 */
export function readSessionCookie(cookies: CookieReader): string | undefined {
  const unchunkedCookie = cookies.get(getSessionCookieName());
  if (unchunkedCookie?.value) {
    return unchunkedCookie.value;
  }

  const chunks: string[] = [];
  for (let index = 0; ; index++) {
    const chunk = cookies.get(getChunkName(index));
    if (!chunk?.value) {
      break;
    }
    chunks.push(chunk.value);
  }

  return chunks.length > 0 ? chunks.join('') : undefined;
}

/**
 * The cookies that store `sealedSession`: one cookie when it fits, numbered chunks when it
 * does not. Every name in `existingNames` that this write does not overwrite is expired, so a session never reads back as a mix of old and new pieces. An empty
 * `sealedSession` expires them all.
 */
function getSessionCookiesToSet(existingNames: string[], sealedSession: string): SessionCookie[] {
  const sessionCookies: SessionCookie[] = (() => {
    if (sealedSession === '') {
      return [];
    }
    if (sealedSession.length <= MAX_CHUNK_LENGTH) {
      return [{ name: getSessionCookieName(), value: sealedSession, expired: false }];
    }
    const count = Math.ceil(sealedSession.length / MAX_CHUNK_LENGTH);
    return Array.from({ length: count }, (_, index) => ({
      name: getChunkName(index),
      value: sealedSession.slice(index * MAX_CHUNK_LENGTH, (index + 1) * MAX_CHUNK_LENGTH),
      expired: false,
    }));
  })();

  const setNames = new Set(sessionCookies.map((sessionCookie) => sessionCookie.name));
  const expiries = existingNames
    .filter((name) => !setNames.has(name))
    .map((name) => ({ name, value: '', expired: true }));

  return [...sessionCookies, ...expiries];
}

/** The names of the cookies that store `sealedSession`. */
export function getCookieNamesForSession(sealedSession: string): string[] {
  return getSessionCookiesToSet([], sealedSession).map((sessionCookie) => sessionCookie.name);
}

/** Appends `Set-Cookie` headers that store `sealedSession` (or clear it, when empty). */
export function appendSessionCookieHeaders(
  headers: Headers,
  cookies: CookieReader,
  sealedSession: string,
  options: CookieOptions,
): void {
  // Session cookies already set on this response are expired too, so a later write
  // (such as clearing after a failed refresh) replaces an earlier one completely.
  const pendingNames = headers
    .getSetCookie()
    .map((header) => header.slice(0, header.indexOf('=')))
    .filter(isSessionCookieName);
  const existingNames = [...new Set([...getSessionCookieNames(cookies), ...pendingNames])];
  for (const sessionCookie of getSessionCookiesToSet(existingNames, sealedSession)) {
    headers.append(
      'Set-Cookie',
      serializeCookie(
        sessionCookie.name,
        sessionCookie.value,
        sessionCookie.expired ? { ...options, maxAge: 0 } : options,
      ),
    );
  }
}

/** Stores `sealedSession` (or clears it, when empty) through Next's `cookies()` store. */
export function setSessionCookies(cookies: CookieWriter, sealedSession: string, options: CookieOptions): void {
  for (const sessionCookie of getSessionCookiesToSet(getSessionCookieNames(cookies), sealedSession)) {
    cookies.set(sessionCookie.name, sessionCookie.value, sessionCookie.expired ? { ...options, maxAge: 0 } : options);
  }
}
