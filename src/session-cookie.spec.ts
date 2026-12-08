import { NextResponse } from 'next/server';
import { getCookieOptions } from './cookie.js';
import {
  appendSessionCookieHeaders,
  getSessionCookieNames,
  readSessionCookie,
  setSessionCookies,
} from './session-cookie.js';

function createCookieStore(initial: Record<string, string> = {}) {
  const jar = new Map(Object.entries(initial));
  // Next's `set` returns the response's cookies; nothing here reads them.
  const responseCookies = NextResponse.next().cookies;
  const set = vi.fn((name: string, value: string, options: { maxAge: number }) => {
    if (options.maxAge === 0) {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
    return responseCookies;
  });
  return {
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
    set,
    jar,
  };
}

const options = getCookieOptions(['https://example.com']);
const small = 'a'.repeat(100);
const large = 'b'.repeat(3800) + 'c'.repeat(3800) + 'd'.repeat(10);

describe('session-cookie.ts', () => {
  describe('readSessionCookie', () => {
    it.each<{ case: string; cookies: Record<string, string>; expected: string | undefined }>([
      { case: 'no session cookie', cookies: {}, expected: undefined },
      { case: 'an unchunked cookie', cookies: { 'wos-session': small }, expected: small },
      {
        case: 'numbered chunks, in order',
        cookies: { 'wos-session.1': 'second', 'wos-session.0': 'first' },
        expected: 'firstsecond',
      },
      {
        case: 'the unchunked cookie over leftover chunks',
        cookies: { 'wos-session': small, 'wos-session.0': 'stale' },
        expected: small,
      },
      {
        case: 'chunks up to the first gap',
        cookies: { 'wos-session.0': 'first', 'wos-session.2': 'orphan' },
        expected: 'first',
      },
    ])('reads $case', ({ cookies, expected }) => {
      expect(readSessionCookie(createCookieStore(cookies))).toBe(expected);
    });
  });

  describe('getSessionCookieNames', () => {
    it('lists the unchunked cookie and numbered chunks, ignoring other cookies', () => {
      const store = createCookieStore({
        'wos-session.0': 'x',
        'wos-session.12': 'x',
        'wos-session.x': 'x',
        'wos-session-other': 'x',
        'wos-session.0.1': 'x',
        unrelated: 'x',
      });

      expect(getSessionCookieNames(store)).toEqual(['wos-session', 'wos-session.0', 'wos-session.12']);
    });
  });

  describe('setSessionCookies', () => {
    it.each<{ case: string; before: Record<string, string>; sealed: string; after: Record<string, string> }>([
      {
        case: 'a session that fits as one cookie',
        before: {},
        sealed: small,
        after: { 'wos-session': small },
      },
      {
        case: 'a session too large for one cookie as chunks',
        before: {},
        sealed: large,
        after: {
          'wos-session.0': 'b'.repeat(3800),
          'wos-session.1': 'c'.repeat(3800),
          'wos-session.2': 'd'.repeat(10),
        },
      },
      {
        case: 'a session that grew into chunks, expiring the unchunked cookie',
        before: { 'wos-session': small },
        sealed: large,
        after: {
          'wos-session.0': 'b'.repeat(3800),
          'wos-session.1': 'c'.repeat(3800),
          'wos-session.2': 'd'.repeat(10),
        },
      },
      {
        case: 'a session that shrank to one cookie, expiring every chunk',
        before: { 'wos-session.0': 'x', 'wos-session.1': 'y', 'wos-session.2': 'z' },
        sealed: small,
        after: { 'wos-session': small },
      },
      {
        case: 'a session that needs fewer chunks, expiring the extra ones',
        before: { 'wos-session.0': 'w', 'wos-session.1': 'x', 'wos-session.2': 'y', 'wos-session.3': 'z' },
        sealed: large,
        after: {
          'wos-session.0': 'b'.repeat(3800),
          'wos-session.1': 'c'.repeat(3800),
          'wos-session.2': 'd'.repeat(10),
        },
      },
      {
        case: 'an empty session as a clear of every session cookie',
        before: { 'wos-session': small, 'wos-session.0': 'x', other: 'kept' },
        sealed: '',
        after: { other: 'kept' },
      },
    ])('stores $case', ({ before, sealed, after }) => {
      const store = createCookieStore(before);

      setSessionCookies(store, sealed, options);

      expect(Object.fromEntries(store.jar)).toEqual(after);
      expect(readSessionCookie(store)).toBe(sealed === '' ? undefined : sealed);
    });

    it.each<{ case: string; sealed: string; expected: string | undefined }>([
      { case: 'the new chunks', sealed: large, expected: large },
      { case: 'nothing, once cleared', sealed: '', expected: undefined },
    ])("reads back $case in the same request, through Next's own cookie store", ({ sealed, expected }) => {
      const responseCookies = NextResponse.next().cookies;
      responseCookies.set('wos-session', small);

      setSessionCookies(responseCookies, sealed, options);

      expect(readSessionCookie(responseCookies)).toBe(expected);
    });

    it('keeps every chunk within the browser cookie size limit', () => {
      const store = createCookieStore();

      setSessionCookies(store, 'e'.repeat(20000), options);

      expect(store.getAll().every(({ name, value }) => name.length + value.length <= 4096)).toBe(true);
    });
  });

  describe('appendSessionCookieHeaders', () => {
    it('expires chunks set earlier on the same response when the session is cleared', () => {
      const headers = new Headers();
      appendSessionCookieHeaders(headers, createCookieStore(), large, options);

      appendSessionCookieHeaders(headers, createCookieStore(), '', options);

      const lastHeaderByName = new Map(headers.getSetCookie().map((header) => [header.split('=')[0], header]));
      expect([...lastHeaderByName].filter(([, header]) => !header.includes('Max-Age=0'))).toEqual([]);
    });

    it('writes chunks and expires the leftover unchunked cookie as Set-Cookie headers', () => {
      const headers = new Headers();

      appendSessionCookieHeaders(headers, createCookieStore({ 'wos-session': small }), large, options);

      expect(
        headers.getSetCookie().map((header) =>
          header
            .split(';')
            .slice(0, 1)
            .concat(header.includes('Max-Age=0') ? ['expired'] : [])
            .join(' '),
        ),
      ).toEqual([
        `wos-session.0=${'b'.repeat(3800)}`,
        `wos-session.1=${'c'.repeat(3800)}`,
        `wos-session.2=${'d'.repeat(10)}`,
        'wos-session= expired',
      ]);
    });
  });
});
