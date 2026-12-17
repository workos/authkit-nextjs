import { getSignInUrl, getSignUpUrl, signOut, switchToOrganization } from './auth.js';
import * as session from './session.js';
import * as cache from 'next/cache';
import * as workosModule from './workos.js';

// These are mocked in vitest.setup.ts
import { cookies, headers } from 'next/headers';
import * as nextHeadersModule from 'next/headers';
import { NextResponse } from 'next/server';
import { redirect } from 'next/navigation';
import { generateSession, generateTestToken } from './test-helpers.js';
import { sealData } from 'iron-session';
import { getWorkOS } from './workos.js';
import { getStateFromPKCECookieValue } from './pkce.js';
import * as envVariables from './env-variables.js';

function setEnvVar(mod: Record<string, unknown>, key: string, value: unknown) {
  Object.defineProperty(mod, key, { value, configurable: true });
}

const workos = getWorkOS();

vi.mock('next/cache', async () => {
  const actual = await vi.importActual<typeof cache>('next/cache');
  return {
    ...actual,
    revalidateTag: vi.fn(),
    revalidatePath: vi.fn(),
  };
});

// Create a fake WorkOS instance that will be used only in the "on error" tests
const fakeWorkosInstance = {
  userManagement: {
    authenticateWithRefreshToken: vi.fn(),
    getAuthorizationUrl: vi.fn(),
    getJwksUrl: vi.fn(() => 'https://api.workos.com/sso/jwks/client_1234567890'),
    getLogoutUrl: vi.fn(),
  },
  pkce: {
    generate: vi.fn().mockResolvedValue({
      codeVerifier: 'test-code-verifier',
      codeChallenge: 'test-code-challenge',
      codeChallengeMethod: 'S256' as const,
    }),
  },
};

const revalidatePath = vi.mocked(cache.revalidatePath);
const revalidateTag = vi.mocked(cache.revalidateTag);
// We'll only use these in the "on error" tests
const authenticateWithRefreshToken = fakeWorkosInstance.userManagement.authenticateWithRefreshToken;
const getAuthorizationUrl = fakeWorkosInstance.userManagement.getAuthorizationUrl;

vi.mock('../src/session', async () => {
  const actual = await vi.importActual<typeof session>('../src/session');

  return {
    ...actual,
    refreshSession: vi.fn(actual.refreshSession),
  };
});

describe('auth.ts', () => {
  beforeEach(async () => {
    // Clear all mocks between tests
    vi.clearAllMocks();

    // Reset the cookie store
    const nextCookies = await cookies();
    // @ts-expect-error - _reset is part of the mock
    nextCookies._reset();

    const nextHeaders = await headers();
    // @ts-expect-error - _reset is part of the mock
    nextHeaders._reset();
  });

  describe('getSignInUrl', () => {
    it('should return a valid URL', async () => {
      const url = await getSignInUrl();
      expect(url).toBeDefined();
      expect(() => new URL(url)).not.toThrow();
    });

    it('should use the organizationId if provided', async () => {
      const url = await getSignInUrl({ organizationId: 'org_123' });
      expect(url).toContain('organization_id=org_123');
      expect(url).toBeDefined();
      expect(() => new URL(url)).not.toThrow();
    });

    it('should include returnTo as returnPathname in the state parameter', async () => {
      const url = await getSignInUrl({ returnTo: '/dashboard' });
      const parsedUrl = new URL(url);
      const state = parsedUrl.searchParams.get('state');
      expect(state).toBeDefined();
      const decoded = await getStateFromPKCECookieValue(state!);
      expect(decoded.returnPathname).toBe('/dashboard');
    });
  });

  // Behind a TLS-terminating proxy x-url is the internal http:// origin; an explicit
  // https redirectUri is the browser-facing origin and must decide Secure.
  it('getSignInUrl sets Secure on the PKCE cookie for an https redirectUri behind a TLS-terminating proxy', async () => {
    const cookieResponse = new NextResponse();
    const spy = vi
      .spyOn(nextHeadersModule, 'cookies')
      .mockImplementation(async () => cookieResponse.cookies as unknown as Awaited<ReturnType<typeof cookies>>);
    try {
      const nextHeaders = await headers();
      nextHeaders.set('x-url', 'http://web:3000/login');

      await getSignInUrl({ redirectUri: 'https://app.example.com/callback' });

      const pkceCookie = cookieResponse.cookies.getAll().find((c) => c.name.startsWith('wos-auth-verifier-'));
      expect(pkceCookie).toMatchObject({ secure: true });
    } finally {
      spy.mockRestore();
    }
  });

  it('should not include prompt when not specified for getSignInUrl', async () => {
    const url = await getSignInUrl();
    expect(url).not.toContain('prompt=');
  });

  it('should include prompt=consent when explicitly specified for getSignInUrl', async () => {
    const url = await getSignInUrl({ prompt: 'consent' });
    expect(url).toContain('prompt=consent');
  });

  describe('getSignUpUrl', () => {
    it('should return a valid URL', async () => {
      const url = await getSignUpUrl();
      expect(url).toBeDefined();
      expect(() => new URL(url)).not.toThrow();
    });
    it('should not include prompt when not specified for getSignUpUrl', async () => {
      const url = await getSignUpUrl();
      expect(url).not.toContain('prompt=');
    });

    it('should include prompt=consent when explicitly specified for getSignUpUrl', async () => {
      const url = await getSignUpUrl({ prompt: 'consent' });
      expect(url).toContain('prompt=consent');
    });

    it('should include returnTo as returnPathname in the state parameter', async () => {
      const url = await getSignUpUrl({ returnTo: '/welcome' });
      const parsedUrl = new URL(url);
      const state = parsedUrl.searchParams.get('state');
      expect(state).toBeDefined();
      const decoded = await getStateFromPKCECookieValue(state!);
      expect(decoded.returnPathname).toBe('/welcome');
    });
  });

  describe('switchToOrganization', () => {
    it('should refresh the session with the new organizationId', async () => {
      const nextHeaders = await headers();
      nextHeaders.set('x-url', 'http://localhost/test');
      await switchToOrganization('org_123');
      expect(revalidatePath).toHaveBeenCalledWith('http://localhost/test');
    });

    it('should revalidate the path and refresh the session with the new organizationId', async () => {
      const nextHeaders = await headers();
      nextHeaders.set('x-url', 'http://localhost/test');
      await switchToOrganization('org_123', { returnTo: '/test' });
      expect(session.refreshSession).toHaveBeenCalledTimes(1);
      expect(session.refreshSession).toHaveBeenCalledWith({ organizationId: 'org_123', ensureSignedIn: true });
      expect(revalidatePath).toHaveBeenCalledWith('/test');
    });

    it('should revalidate the provided tags and refresh the session with the new organizationId', async () => {
      const nextHeaders = await headers();
      nextHeaders.set('x-url', 'http://localhost/test');
      await switchToOrganization('org_123', { revalidationStrategy: 'tag', revalidationTags: ['tag1', 'tag2'] });
      expect(revalidateTag).toHaveBeenCalledTimes(2);
    });

    describe('on error', () => {
      beforeEach(async () => {
        const nextHeaders = await headers();
        nextHeaders.set('x-url', 'http://localhost/test');
        await generateSession();

        fakeWorkosInstance.pkce.generate.mockResolvedValue({
          codeVerifier: 'test-code-verifier',
          codeChallenge: 'test-code-challenge',
          codeChallengeMethod: 'S256' as const,
        });

        // Create a WorkOS-like object that matches what our tests need
        const mockWorkOS = {
          userManagement: fakeWorkosInstance.userManagement,
          pkce: fakeWorkosInstance.pkce,
          // Add minimal properties to satisfy TypeScript
          createHttpClient: vi.fn(),
          createWebhookClient: vi.fn(),
          createActionsClient: vi.fn(),
          createIronSessionProvider: vi.fn(),
          apiKey: 'test',
          clientId: 'test',
          host: 'test',
          port: 443,
          protocol: 'https',
          headers: {},
          version: '0.0.0',
        };

        // Apply the mock for these tests only
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        vi.spyOn(workosModule, 'getWorkOS').mockImplementation(() => mockWorkOS as any);
      });

      afterEach(() => {
        // Restore all mocks after each test
        vi.restoreAllMocks();
      });

      it('should redirect to sign in when error is "sso_required"', async () => {
        authenticateWithRefreshToken.mockImplementation(() => {
          return Promise.reject({
            status: 500,
            requestID: 'sso_required',
            error: 'sso_required',
            errorDescription: 'User must authenticate using one of the matching connections.',
          });
        });

        await switchToOrganization('org_123');
        expect(getAuthorizationUrl).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org_123' }));
        expect(redirect).toHaveBeenCalledTimes(1);
      });

      it('should redirect to sign in when error is "mfa_enrollment"', async () => {
        authenticateWithRefreshToken.mockImplementation(() => {
          return Promise.reject({
            status: 500,
            requestID: 'mfa_enrollment',
            error: 'mfa_enrollment',
            errorDescription: 'User must authenticate using one of the matching connections.',
          });
        });

        await switchToOrganization('org_123');
        expect(getAuthorizationUrl).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org_123' }));
        expect(redirect).toHaveBeenCalledTimes(1);
      });

      it('should redirect to the authkit_redirect_url when provided', async () => {
        authenticateWithRefreshToken.mockImplementation(() => {
          return Promise.reject({
            rawData: {
              authkit_redirect_url: 'http://localhost/test',
            },
          });
        });
        await switchToOrganization('org_123');
        expect(redirect).toHaveBeenCalledWith('http://localhost/test');
      });

      it('throws other errors', async () => {
        authenticateWithRefreshToken.mockImplementation(() => {
          return Promise.reject(new Error('Fail'));
        });
        await expect(switchToOrganization('org_123')).rejects.toThrow('Fail');
      });
    });
  });

  describe('signOut', () => {
    it('should delete the cookie and redirect', async () => {
      const nextCookies = await cookies();
      const nextHeaders = await headers();

      nextHeaders.set('x-workos-middleware', 'true');
      nextCookies.set('wos-session', 'foo');

      await signOut();

      const sessionCookie = nextCookies.get('wos-session');

      expect(sessionCookie).toBeUndefined();
      expect(redirect).toHaveBeenCalledTimes(1);
      expect(redirect).toHaveBeenCalledWith('/');
    });

    it('should delete the cookie with a specific domain', async () => {
      const nextCookies = await cookies();
      const nextHeaders = await headers();

      nextHeaders.set('x-workos-middleware', 'true');
      nextCookies.set('wos-session', 'foo', { domain: 'example.com' });

      await signOut();

      const sessionCookie = nextCookies.get('wos-session');
      expect(sessionCookie).toBeUndefined();
    });

    it('should clear lingering PKCE verifier cookies (legacy and per-flow)', async () => {
      const nextCookies = await cookies();
      const nextHeaders = await headers();

      nextHeaders.set('x-workos-middleware', 'true');
      nextCookies.set('wos-session', 'foo');
      nextCookies.set('wos-auth-verifier', 'legacy-state');
      nextCookies.set('wos-auth-verifier-a1b2c3d4', 'flow-a-state');
      nextCookies.set('wos-auth-verifier-deadbeef', 'flow-b-state');
      nextCookies.set('unrelated-cookie', 'keep-me');

      await signOut();

      expect(nextCookies.get('wos-auth-verifier')).toBeUndefined();
      expect(nextCookies.get('wos-auth-verifier-a1b2c3d4')).toBeUndefined();
      expect(nextCookies.get('wos-auth-verifier-deadbeef')).toBeUndefined();
      expect(nextCookies.get('unrelated-cookie')?.value).toBe('keep-me');
    });

    describe('when middleware ran without setting a session header', () => {
      it('should fall back to the session cookie and redirect to the logout URL', async () => {
        const nextCookies = await cookies();
        const nextHeaders = await headers();

        // x-workos-middleware is set but x-workos-session is not, so withAuth
        // resolves { user: null } instead of throwing.
        nextHeaders.set('x-workos-middleware', 'true');

        const mockSession = {
          accessToken: await generateTestToken(),
          refreshToken: 'refresh_token',
          user: { id: 'user_123' },
        };

        const encryptedSession = await sealData(mockSession, {
          password: process.env.WORKOS_COOKIE_PASSWORD as string,
        });

        nextCookies.set('wos-session', encryptedSession);

        vi.spyOn(workos.userManagement, 'getLogoutUrl').mockReturnValue(
          'https://api.workos.com/user_management/sessions/logout?session_id=session_123',
        );

        await signOut();

        // Cookie should be deleted
        const sessionCookie = nextCookies.get('wos-session');
        expect(sessionCookie).toBeUndefined();

        // Should redirect to WorkOS logout URL with the session id from the cookie
        expect(redirect).toHaveBeenCalledTimes(1);
        expect(redirect).toHaveBeenCalledWith(
          'https://api.workos.com/user_management/sessions/logout?session_id=session_123',
        );
        expect(workos.userManagement.getLogoutUrl).toHaveBeenCalledWith(
          expect.objectContaining({
            sessionId: 'session_123',
          }),
        );
      });
    });

    // Behind a TLS-terminating proxy x-url is the internal http:// origin. The middleware's
    // browser-facing x-redirect-uri must decide Secure on the deletes, as it did on the sets.
    describe('cookie deletion Secure flag', () => {
      const originalRedirectUri = envVariables.WORKOS_REDIRECT_URI;
      let cookieResponse: NextResponse;
      let restoreCookies: () => void;

      beforeEach(async () => {
        // Pin the env redirect URI to http so it cannot decide Secure on its own.
        setEnvVar(envVariables, 'WORKOS_REDIRECT_URI', 'http://localhost:3000/callback');
        cookieResponse = new NextResponse();
        const spy = vi
          .spyOn(nextHeadersModule, 'cookies')
          .mockImplementation(async () => cookieResponse.cookies as unknown as Awaited<ReturnType<typeof cookies>>);
        restoreCookies = () => spy.mockRestore();

        const nextHeaders = await headers();
        nextHeaders.set('x-workos-middleware', 'true');
        cookieResponse.cookies.set('wos-session', 'foo');
        cookieResponse.cookies.set('wos-auth-verifier-a1b2c3d4', 'flow-state');
      });

      afterEach(() => {
        restoreCookies();
        setEnvVar(envVariables, 'WORKOS_REDIRECT_URI', originalRedirectUri);
      });

      it('deletes the session and PKCE cookies with Secure behind a TLS-terminating proxy', async () => {
        const nextHeaders = await headers();
        nextHeaders.set('x-url', 'http://internal:3000/account');
        nextHeaders.set('x-redirect-uri', 'https://app.example.com/callback');

        await signOut();

        expect(cookieResponse.cookies.get('wos-session')).toMatchObject({ value: '', secure: true });
        expect(cookieResponse.cookies.get('wos-auth-verifier-a1b2c3d4')).toMatchObject({ value: '', secure: true });
      });

      it('deletes the session and PKCE cookies without Secure when every origin signal is http on localhost', async () => {
        const nextHeaders = await headers();
        nextHeaders.set('x-url', 'http://localhost:3000/account');
        nextHeaders.set('x-redirect-uri', 'http://localhost:3000/callback');

        await signOut();

        expect(cookieResponse.cookies.get('wos-session')).toMatchObject({ value: '', secure: false });
        expect(cookieResponse.cookies.get('wos-auth-verifier-a1b2c3d4')).toMatchObject({ value: '', secure: false });
      });

      it('deletes with Secure behind a TLS-terminating proxy when the session id is recovered from the cookie', async () => {
        const nextHeaders = await headers();
        nextHeaders.set('x-url', 'http://internal:3000/account');
        nextHeaders.set('x-redirect-uri', 'https://app.example.com/callback');
        // No x-workos-session header, so withAuth resolves without a session and signOut reads the cookie.
        cookieResponse.cookies.set(
          'wos-session',
          await sealData(
            { accessToken: await generateTestToken(), refreshToken: 'refresh_token', user: { id: 'user_123' } },
            { password: process.env.WORKOS_COOKIE_PASSWORD as string },
          ),
        );
        vi.spyOn(workos.userManagement, 'getLogoutUrl').mockReturnValue(
          'https://api.workos.com/user_management/sessions/logout?session_id=session_123',
        );

        await signOut();

        expect(workos.userManagement.getLogoutUrl).toHaveBeenCalledWith(
          expect.objectContaining({ sessionId: 'session_123' }),
        );
        expect(redirect).toHaveBeenCalledWith(
          'https://api.workos.com/user_management/sessions/logout?session_id=session_123',
        );
        expect(cookieResponse.cookies.get('wos-session')).toMatchObject({ value: '', secure: true });
        expect(cookieResponse.cookies.get('wos-auth-verifier-a1b2c3d4')).toMatchObject({ value: '', secure: true });
      });
    });

    // On the sign-out request itself the middleware can refresh the session and write it as chunks
    // the request never carried, so the cookie store cannot see them.
    describe('when the middleware refreshed the session into chunks on this request', () => {
      let cookieResponse: NextResponse;
      let restoreCookies: () => void;

      beforeEach(() => {
        cookieResponse = new NextResponse();
        const spy = vi
          .spyOn(nextHeadersModule, 'cookies')
          .mockImplementation(async () => cookieResponse.cookies as unknown as Awaited<ReturnType<typeof cookies>>);
        restoreCookies = () => spy.mockRestore();
      });

      afterEach(() => {
        restoreCookies();
      });

      it('expires the chunks the refreshed session was written to', async () => {
        const refreshedSession = await sealData(
          {
            accessToken: await generateTestToken(),
            refreshToken: 'refresh_token',
            user: { id: 'user_123', firstName: 'x'.repeat(5000) },
          },
          { password: process.env.WORKOS_COOKIE_PASSWORD as string },
        );
        const nextHeaders = await headers();
        nextHeaders.set('x-workos-middleware', 'true');
        nextHeaders.set('x-workos-session', refreshedSession);
        cookieResponse.cookies.set('wos-session', 'pre-refresh-session');
        vi.spyOn(workos.userManagement, 'getLogoutUrl').mockReturnValue(
          'https://api.workos.com/user_management/sessions/logout?session_id=session_123',
        );

        await signOut();

        expect([
          cookieResponse.cookies.get('wos-session'),
          cookieResponse.cookies.get('wos-session.0'),
          cookieResponse.cookies.get('wos-session.1'),
        ]).toMatchObject([{ value: '' }, { value: '' }, { value: '' }]);
      });
    });

    describe('when given a `returnTo` parameter', () => {
      it('passes the `returnTo` through to the `getLogoutUrl` call', async () => {
        vi.spyOn(workos.userManagement, 'getLogoutUrl').mockReturnValue(
          'https://user-management-logout.com/signed-out',
        );
        const mockSession = {
          accessToken: await generateTestToken(),
          sessionId: 'session_123',
        } as const;

        const nextHeaders = await headers();
        nextHeaders.set(
          'x-workos-session',
          await sealData(mockSession, { password: process.env.WORKOS_COOKIE_PASSWORD as string }),
        );

        nextHeaders.set('x-workos-middleware', 'true');

        await signOut({ returnTo: 'https://example.com/signed-out' });

        expect(redirect).toHaveBeenCalledTimes(1);
        expect(redirect).toHaveBeenCalledWith('https://user-management-logout.com/signed-out');
        expect(workos.userManagement.getLogoutUrl).toHaveBeenCalledWith(
          expect.objectContaining({
            returnTo: 'https://example.com/signed-out',
          }),
        );
      });

      describe('when there is no session', () => {
        it('returns to the `returnTo`', async () => {
          const nextHeaders = await headers();

          nextHeaders.set('x-workos-middleware', 'true');

          await signOut({ returnTo: 'https://example.com/signed-out' });

          expect(redirect).toHaveBeenCalledTimes(1);
          expect(redirect).toHaveBeenCalledWith('https://example.com/signed-out');
        });
      });
    });

    describe('when called outside of middleware', () => {
      it('should fall back to reading session from cookie and redirect to logout URL', async () => {
        const nextCookies = await cookies();

        // Don't set x-workos-middleware header to simulate being outside middleware
        // This will cause withAuth to throw

        // Set up a session cookie with a valid access token
        const mockSession = {
          accessToken: await generateTestToken(),
          refreshToken: 'refresh_token',
          user: { id: 'user_123' },
        };

        const encryptedSession = await sealData(mockSession, {
          password: process.env.WORKOS_COOKIE_PASSWORD as string,
        });

        nextCookies.set('wos-session', encryptedSession);

        vi.spyOn(workos.userManagement, 'getLogoutUrl').mockReturnValue(
          'https://api.workos.com/user_management/sessions/logout?session_id=session_123',
        );

        await signOut();

        // Cookie should be deleted
        const sessionCookie = nextCookies.get('wos-session');
        expect(sessionCookie).toBeUndefined();

        // Should redirect to WorkOS logout URL with session ID
        expect(redirect).toHaveBeenCalledTimes(1);
        expect(redirect).toHaveBeenCalledWith(
          'https://api.workos.com/user_management/sessions/logout?session_id=session_123',
        );
        expect(workos.userManagement.getLogoutUrl).toHaveBeenCalledWith(
          expect.objectContaining({
            sessionId: expect.stringMatching(/^session_/),
          }),
        );
      });

      it('should throw the original error when no session cookie exists outside middleware', async () => {
        const nextCookies = await cookies();

        // Don't set x-workos-middleware header to simulate being outside middleware
        // Set a cookie to verify it gets deleted
        nextCookies.set('wos-session', 'dummy-value');

        // Should throw the error from withAuth since we can't recover
        await expect(signOut()).rejects.toThrow(/You are calling 'withAuth'/);

        // Cookie should still be deleted even though it throws
        const sessionCookie = nextCookies.get('wos-session');
        expect(sessionCookie).toBeUndefined();
      });
    });
  });
});
