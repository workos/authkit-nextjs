import type { Mock } from 'vitest';
import { tokenStore, TokenStore } from './tokenStore.js';
import { getAccessTokenAction, refreshAccessTokenAction } from '../actions.js';

vi.mock('../actions.js', () => ({
  getAccessTokenAction: vi.fn(),
  refreshAccessTokenAction: vi.fn(),
}));

const mockGetAccessTokenAction = getAccessTokenAction as Mock;
const mockRefreshAccessTokenAction = refreshAccessTokenAction as Mock;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const _global = global as any;

describe('tokenStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    tokenStore.reset();

    // Clean up DOM globals
    delete _global.document;
    delete _global.window;
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    tokenStore.reset();
    vi.restoreAllMocks();

    // Clean up DOM globals
    delete _global.document;
    delete _global.window;
  });

  describe('getServerSnapshot', () => {
    it('should return a static server snapshot', () => {
      const snapshot = tokenStore.getServerSnapshot();
      expect(snapshot).toEqual({
        token: undefined,
        loading: false,
        error: null,
      });
    });
  });

  describe('isRefreshing', () => {
    it('should return true when a refresh is in progress', async () => {
      const mockToken =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwic2lkIjoic2Vzc2lvbl8xMjMiLCJleHAiOjk5OTk5OTk5OTl9.mock-signature';

      let resolvePromise: (value: string) => void;
      const slowPromise = new Promise<string>((resolve) => {
        resolvePromise = resolve;
      });

      mockRefreshAccessTokenAction.mockReturnValue(slowPromise.then((t) => ({ accessToken: t })));

      expect(tokenStore.isRefreshing()).toBe(false);

      // Start a refresh
      const refreshPromise = tokenStore.refreshToken();

      expect(tokenStore.isRefreshing()).toBe(true);

      // Complete the refresh
      resolvePromise!(mockToken);
      await refreshPromise;

      expect(tokenStore.isRefreshing()).toBe(false);
    });
  });

  describe('getAccessToken', () => {
    it('should return existing valid JWT token without refreshing', async () => {
      const mockToken =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwic2lkIjoic2Vzc2lvbl8xMjMiLCJleHAiOjk5OTk5OTk5OTl9.mock-signature';

      // Set token in store first
      mockGetAccessTokenAction.mockResolvedValue(mockToken);
      await tokenStore.getAccessTokenSilently();

      // Clear mocks
      mockGetAccessTokenAction.mockClear();
      mockRefreshAccessTokenAction.mockClear();

      // Now call getAccessToken - should return cached token
      const token = await tokenStore.getAccessToken();

      expect(token).toBe(mockToken);
      expect(mockGetAccessTokenAction).not.toHaveBeenCalled();
      expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();
    });

    it('should return existing opaque token without refreshing', async () => {
      const opaqueToken = 'opaque-token-string';

      // Set opaque token in store first
      mockGetAccessTokenAction.mockResolvedValue(opaqueToken);
      await tokenStore.getAccessTokenSilently();

      // Clear mocks
      mockGetAccessTokenAction.mockClear();
      mockRefreshAccessTokenAction.mockClear();

      // Now call getAccessToken - should return cached opaque token
      const token = await tokenStore.getAccessToken();

      expect(token).toBe(opaqueToken);
      expect(mockGetAccessTokenAction).not.toHaveBeenCalled();
      expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();
    });

    it('should refresh when JWT is expiring', async () => {
      const currentTimeInSeconds = Math.floor(Date.now() / 1000);
      const expiringPayload = {
        sub: '1234567890',
        sid: 'session_123',
        exp: currentTimeInSeconds + 25, // Within 60-second buffer
        iat: currentTimeInSeconds - 35,
      };
      const expiringToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(expiringPayload))}.mock-signature`;

      const refreshedToken =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJyZWZyZXNoZWQiLCJzaWQiOiJzZXNzaW9uXzEyMyIsImV4cCI6OTk5OTk5OTk5OX0.mock-signature-2';

      // Set expiring token first — also set refresh mock since getAccessTokenSilently
      // will trigger refresh for expiring tokens
      mockGetAccessTokenAction.mockResolvedValue(expiringToken);
      mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: expiringToken });
      await tokenStore.getAccessTokenSilently();

      // Clear mocks to track subsequent calls
      mockGetAccessTokenAction.mockClear();
      mockRefreshAccessTokenAction.mockClear();

      // Setup refresh to return new token
      mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: refreshedToken });

      // Now call getAccessToken - should trigger refresh due to expiring token
      const token = await tokenStore.getAccessToken();

      // Should have called refresh since existing token was expiring
      expect(mockRefreshAccessTokenAction).toHaveBeenCalled();
      expect(token).toBe(refreshedToken);
    });

    it('should refresh when no token exists', async () => {
      const mockToken =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwic2lkIjoic2Vzc2lvbl8xMjMiLCJleHAiOjk5OTk5OTk5OTl9.mock-signature';

      mockGetAccessTokenAction.mockResolvedValue(mockToken);

      const token = await tokenStore.getAccessToken();

      expect(token).toBe(mockToken);
      expect(mockGetAccessTokenAction).toHaveBeenCalled();
    });
  });

  describe('parseToken behavior', () => {
    it('should handle token with no exp field', () => {
      const tokenWithoutExp = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify({ sub: '123' }))}.mock-signature`;

      const result = tokenStore.parseToken(tokenWithoutExp);

      // Token without exp field should return null (treated as opaque)
      expect(result).toBeNull();
    });

    it('should identify expired tokens', () => {
      const currentTimeInSeconds = Math.floor(Date.now() / 1000);
      const expiredPayload = {
        sub: '1234567890',
        sid: 'session_123',
        exp: currentTimeInSeconds - 10, // Already expired
        iat: currentTimeInSeconds - 70,
      };
      const expiredToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(expiredPayload))}.mock-signature`;

      const result = tokenStore.parseToken(expiredToken);

      expect(result).not.toBeNull();
      expect(result?.isExpiring).toBe(true);
      expect(result?.expiresAt).toBe(expiredPayload.exp);
    });

    it('should trigger refresh for expired tokens during silent fetch', async () => {
      const currentTimeInSeconds = Math.floor(Date.now() / 1000);
      const expiredPayload = {
        sub: '1234567890',
        sid: 'session_123',
        exp: currentTimeInSeconds - 10, // Already expired
        iat: currentTimeInSeconds - 70,
      };
      const expiredToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(expiredPayload))}.mock-signature`;

      const refreshedToken =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJyZWZyZXNoZWQiLCJzaWQiOiJzZXNzaW9uXzEyMyIsImV4cCI6OTk5OTk5OTk5OX0.mock-signature-2';

      mockGetAccessTokenAction.mockResolvedValue(expiredToken);
      mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: refreshedToken });

      const token = await tokenStore.getAccessTokenSilently();

      // Should have triggered refresh due to expired token
      expect(mockRefreshAccessTokenAction).toHaveBeenCalled();
      expect(token).toBe(refreshedToken);
    });
  });

  describe('refresh scheduling', () => {
    it('should schedule background refresh for valid tokens', async () => {
      const currentTimeInSeconds = Math.floor(Date.now() / 1000);
      const validPayload = {
        sub: '1234567890',
        sid: 'session_123',
        exp: currentTimeInSeconds + 3600, // 1 hour from now
        iat: currentTimeInSeconds - 40,
      };
      const validToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(validPayload))}.mock-signature`;

      const setTimeoutSpy = vi.spyOn(global, 'setTimeout');
      mockGetAccessTokenAction.mockResolvedValue(validToken);

      await tokenStore.getAccessTokenSilently();

      // Should have scheduled background refresh
      expect(setTimeoutSpy).toHaveBeenCalled();

      setTimeoutSpy.mockRestore();
    });
  });

  describe('subscriber management', () => {
    it('should notify subscribers when state changes', () => {
      const listener = vi.fn();
      const unsubscribe = tokenStore.subscribe(listener);

      // Trigger a state change
      tokenStore.clearToken();

      expect(listener).toHaveBeenCalled();

      // Test unsubscribe prevents future notifications
      unsubscribe();
      listener.mockClear();

      tokenStore.clearToken();
      expect(listener).not.toHaveBeenCalled();
    });

    it('should clear refresh timeout when last subscriber unsubscribes', async () => {
      const currentTimeInSeconds = Math.floor(Date.now() / 1000);
      const validPayload = {
        sub: '1234567890',
        sid: 'session_123',
        exp: currentTimeInSeconds + 3600, // 1 hour from now
        iat: currentTimeInSeconds - 40,
      };
      const validToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(validPayload))}.mock-signature`;

      mockGetAccessTokenAction.mockResolvedValue(validToken);

      // Subscribe to create a listener
      const listener = vi.fn();
      const unsubscribe = tokenStore.subscribe(listener);

      // Get token to schedule a refresh
      await tokenStore.getAccessTokenSilently();

      // Spy on clearTimeout
      const clearTimeoutSpy = vi.spyOn(global, 'clearTimeout');

      // Unsubscribe the last (only) subscriber - should clear timeout
      unsubscribe();

      expect(clearTimeoutSpy).toHaveBeenCalled();
      clearTimeoutSpy.mockRestore();
    });
  });

  describe('token refresh behavior', () => {
    it('should refresh expiring token during subsequent access', async () => {
      const currentTimeInSeconds = Math.floor(Date.now() / 1000);
      const expiringPayload = {
        sub: '1234567890',
        sid: 'session_123',
        exp: currentTimeInSeconds + 25, // Within 60-second buffer
        iat: currentTimeInSeconds - 35,
      };
      const expiringToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(expiringPayload))}.mock-signature`;

      const refreshedToken =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJyZWZyZXNoZWQiLCJzaWQiOiJzZXNzaW9uXzEyMyIsImV4cCI6OTk5OTk5OTk5OX0.mock-signature-2';

      // First set an expiring token — also set refresh mock since getAccessTokenSilently
      // will trigger refresh for expiring tokens
      mockGetAccessTokenAction.mockResolvedValue(expiringToken);
      mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: expiringToken });
      await tokenStore.getAccessTokenSilently();

      // Clear mocks
      mockGetAccessTokenAction.mockClear();
      mockRefreshAccessTokenAction.mockClear();

      // Setup refresh to return new token
      mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: refreshedToken });

      // Call getAccessToken again - should trigger refresh due to expiring token
      const token = await tokenStore.getAccessToken();

      // Should have called refresh since existing token was expiring
      expect(mockRefreshAccessTokenAction).toHaveBeenCalled();
      expect(token).toBe(refreshedToken);
    });
  });

  describe('accessTokenEndpoint', () => {
    const now = () => Math.floor(Date.now() / 1000);
    const jwt = (exp: number) =>
      `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify({ sub: 'u', sid: 's', exp, iat: now() }))}.sig`;
    const respond = (status: number, body: unknown) =>
      ({ ok: status < 400, status, json: async () => body }) as Response;
    let fetchMock: Mock;

    beforeEach(() => {
      fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      tokenStore.setAccessTokenEndpoint('/api/auth/access-token');
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('gets the token with GET and never calls the Server Actions', async () => {
      const token = jwt(now() + 3600);
      fetchMock.mockResolvedValue(respond(200, { accessToken: token }));

      await expect(tokenStore.getAccessTokenSilently()).resolves.toBe(token);

      expect(fetchMock).toHaveBeenCalledWith('/api/auth/access-token', expect.objectContaining({ method: 'GET' }));
      expect(mockGetAccessTokenAction).not.toHaveBeenCalled();
      expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();
    });

    it('refreshes with POST for an already expiring token and on manual refresh', async () => {
      const expiring = jwt(now() + 20);
      const fresh = jwt(now() + 3600);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: expiring }))
        .mockResolvedValue(respond(200, { accessToken: fresh }));

      await expect(tokenStore.getAccessTokenSilently()).resolves.toBe(fresh);
      expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'POST']);

      await expect(tokenStore.refreshToken()).resolves.toBe(fresh);
      expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/access-token', expect.objectContaining({ method: 'POST' }));
      expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();
    });

    it('refreshes through the endpoint when the scheduled timer fires', async () => {
      const initial = jwt(now() + 90);
      const fresh = jwt(now() + 3600);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: initial }))
        .mockResolvedValueOnce(respond(200, { accessToken: fresh }));

      await expect(tokenStore.getAccessTokenSilently()).resolves.toBe(initial);
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
        '/api/auth/access-token',
        expect.objectContaining({ method: 'GET' }),
      );

      // The 90-second lifetime minus the 30-second buffer gives a 60-second delay.
      await vi.advanceTimersByTimeAsync(60_000);

      expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/access-token', expect.objectContaining({ method: 'POST' }));
      expect(tokenStore.getSnapshot().token).toBe(fresh);
      expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();
      expect(mockGetAccessTokenAction).not.toHaveBeenCalled();
    });

    it.each(['endpoint', 'Server Action'])('drops an in-flight %s read when the session changes', async (transport) => {
      let resolveOld!: (token: string) => void;
      const oldToken = new Promise<string>((resolve) => {
        resolveOld = resolve;
      });
      const newToken = 'new-session-token';
      const read = transport === 'endpoint' ? fetchMock : mockGetAccessTokenAction;
      if (transport === 'endpoint') {
        read.mockReturnValueOnce(oldToken.then((accessToken) => respond(200, { accessToken })));
        read.mockResolvedValueOnce(respond(200, { accessToken: newToken }));
      } else {
        tokenStore.setAccessTokenEndpoint(undefined);
        read.mockReturnValueOnce(oldToken).mockResolvedValueOnce(newToken);
      }

      const oldRead = tokenStore.getAccessTokenSilently();
      tokenStore.clearToken();
      const newRead = tokenStore.getAccessTokenSilently();

      expect(read).toHaveBeenCalledTimes(2);
      await expect(newRead).resolves.toBe(newToken);
      resolveOld('previous-session-token');
      await expect(oldRead).resolves.toBeUndefined();
      expect(tokenStore.getSnapshot().token).toBe(newToken);
    });

    it('adopts a rotated token on wake and replaces the old refresh timer', async () => {
      tokenStore.bindSession('u', 's');
      fetchMock.mockResolvedValueOnce(respond(200, { accessToken: jwt(now() + 90) }));
      await tokenStore.getAccessTokenSilently();
      await vi.advanceTimersByTimeAsync(10_000);
      const rotated = jwt(now() + 360);
      fetchMock.mockResolvedValueOnce(respond(200, { accessToken: rotated }));

      await tokenStore.checkSessionOnWake();
      await expect(tokenStore.getAccessToken()).resolves.toBe(rotated);
      expect(tokenStore.getSnapshot().token).toBe(rotated);
      await vi.advanceTimersByTimeAsync(299_999); // The longer token now uses the 60-second buffer.
      expect(fetchMock).toHaveBeenCalledTimes(2);
      fetchMock.mockResolvedValueOnce(respond(200, { accessToken: jwt(now() + 3600) }));
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'GET', 'POST']);
    });

    it('ignores an older same-session token on wake', async () => {
      const older = jwt(now() + 3600);
      await vi.advanceTimersByTimeAsync(1000);
      const current = jwt(now() + 90);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: current }))
        .mockResolvedValueOnce(respond(200, { accessToken: older }));

      await tokenStore.getAccessTokenSilently();
      await tokenStore.checkSessionOnWake();
      expect(tokenStore.getSnapshot().token).toBe(current);
    });

    it('does not let a slow wake GET overwrite a newer manual refresh', async () => {
      tokenStore.bindSession('u', 's');
      const delayed = Promise.withResolvers<Response>();
      const latest = jwt(now() + 3600);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: jwt(now() + 90) }))
        .mockReturnValueOnce(delayed.promise)
        .mockResolvedValueOnce(respond(200, { accessToken: latest }));
      await tokenStore.getAccessTokenSilently();
      const wake = tokenStore.checkSessionOnWake();
      await expect(tokenStore.refreshToken()).resolves.toBe(latest);
      delayed.resolve(respond(200, { accessToken: jwt(now() + 120) }));
      await wake;

      expect(tokenStore.getSnapshot().token).toBe(latest);
      await vi.advanceTimersByTimeAsync(90_000);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('stops automatic retries after a rejected grant and an unchanged session', async () => {
      const stale = jwt(now() + 90);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: stale }))
        .mockResolvedValueOnce(respond(401, { error: 'Session expired' }))
        .mockResolvedValueOnce(respond(200, { accessToken: stale }));

      await expect(tokenStore.getAccessTokenSilently()).resolves.toBe(stale);
      await expect(tokenStore.refreshToken()).rejects.toThrow('Session expired');
      expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'POST', 'GET']);
      expect(tokenStore.getSnapshot().token).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);

      await vi.advanceTimersByTimeAsync(360_000);
      await expect(tokenStore.getAccessTokenSilently()).resolves.toBeUndefined();
      await expect(tokenStore.getAccessToken()).resolves.toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(tokenStore.getSnapshot().error?.message).toBe('Session expired');

      const fresh = jwt(now() + 3600);
      fetchMock.mockResolvedValueOnce(respond(200, { accessToken: fresh }));
      await expect(tokenStore.refreshToken()).resolves.toBe(fresh);
      expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/access-token', expect.objectContaining({ method: 'POST' }));
      expect(vi.getTimerCount()).toBe(1);
    });

    it('recovers the current session after another tab rotates the cookie', async () => {
      const initial = jwt(now() + 90);
      const rotated = jwt(now() + 3600);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: initial }))
        .mockResolvedValueOnce(respond(401, { error: 'Session expired' }))
        .mockResolvedValueOnce(respond(200, { accessToken: rotated }));

      await expect(tokenStore.getAccessTokenSilently()).resolves.toBe(initial);
      await vi.advanceTimersByTimeAsync(60_000);

      expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'POST', 'GET']);
      expect(tokenStore.getSnapshot()).toMatchObject({ token: rotated, error: null });
      expect(vi.getTimerCount()).toBe(1);
    });

    it('continues to retry POST after a transient endpoint error', async () => {
      const initial = jwt(now() + 90);
      const fresh = jwt(now() + 3600);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: initial }))
        .mockResolvedValueOnce(respond(500, { error: 'Failed to refresh access token' }))
        .mockResolvedValueOnce(respond(200, { accessToken: fresh }));

      await tokenStore.getAccessTokenSilently();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(tokenStore.getSnapshot().token).toBe(initial);

      await vi.advanceTimersByTimeAsync(300_000);
      expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'POST', 'POST']);
      expect(tokenStore.getSnapshot()).toMatchObject({ token: fresh, error: null });
    });

    it('surfaces endpoint errors and keeps the stale token', async () => {
      const token = jwt(now() + 3600);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: token }))
        .mockResolvedValueOnce(respond(500, { error: 'Failed to refresh access token' }))
        .mockResolvedValueOnce({ ok: false, status: 404, json: async () => Promise.reject(new Error('html')) });
      await tokenStore.getAccessTokenSilently();

      await expect(tokenStore.refreshToken()).rejects.toThrow('Failed to refresh access token');
      await expect(tokenStore.refreshToken()).rejects.toThrow('Failed to fetch access token (404)');
      expect(tokenStore.getSnapshot().token).toBe(token);
    });

    it('treats a 200 response that is not JSON as an error', async () => {
      const token = jwt(now() + 3600);
      fetchMock
        .mockResolvedValueOnce(respond(200, { accessToken: token }))
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => Promise.reject(new Error('html')) });
      await tokenStore.getAccessTokenSilently();

      await expect(tokenStore.refreshToken()).rejects.toThrow('Failed to fetch access token (200)');
      expect(tokenStore.getSnapshot().token).toBe(token);
    });

    it('falls back to the Server Actions when unset', async () => {
      tokenStore.setAccessTokenEndpoint(undefined);
      mockGetAccessTokenAction.mockResolvedValue(jwt(now() + 3600));

      await tokenStore.getAccessTokenSilently();

      expect(mockGetAccessTokenAction).toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('getAccessTokenSilently caching behavior', () => {
    it('should return cached opaque token without making server call', async () => {
      const opaqueToken = 'opaque-token-value';

      // Set opaque token first
      mockGetAccessTokenAction.mockResolvedValue(opaqueToken);
      await tokenStore.getAccessTokenSilently();

      // Clear mocks to verify no additional calls
      mockGetAccessTokenAction.mockClear();
      mockRefreshAccessTokenAction.mockClear();

      // Call again - should return cached opaque token
      const token = await tokenStore.getAccessTokenSilently();

      expect(token).toBe(opaqueToken);
      expect(mockGetAccessTokenAction).not.toHaveBeenCalled();
      expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();
    });

    it('should return cached valid JWT token without making server call', async () => {
      const validToken =
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwic2lkIjoic2Vzc2lvbl8xMjMiLCJleHAiOjk5OTk5OTk5OTl9.mock-signature';

      // Set valid token first
      mockGetAccessTokenAction.mockResolvedValue(validToken);
      await tokenStore.getAccessTokenSilently();

      // Clear mocks to verify no additional calls
      mockGetAccessTokenAction.mockClear();
      mockRefreshAccessTokenAction.mockClear();

      // Call again - should return cached valid token
      const token = await tokenStore.getAccessTokenSilently();

      expect(token).toBe(validToken);
      expect(mockGetAccessTokenAction).not.toHaveBeenCalled();
      expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();
    });
  });

  describe('eager auth cookie handling', () => {
    beforeEach(() => {
      tokenStore.reset();
    });

    it('should consume eager auth cookie on first getAccessToken call', async () => {
      const eagerToken = 'eager-auth-token';
      const mockCookieSetter = vi.fn();

      // Mock document.cookie with both getter and setter
      let cookieValue = `workos-access-token=${eagerToken};`;

      Object.defineProperty(global, 'document', {
        value: global.document || {},
        writable: true,
        configurable: true,
      });

      Object.defineProperty(document, 'cookie', {
        get: () => cookieValue,
        set: (value: string) => {
          mockCookieSetter(value);
          cookieValue = value;
        },
        configurable: true,
      });

      Object.defineProperty(global, 'window', {
        value: {
          location: {
            protocol: 'https:',
          },
        },
        writable: true,
        configurable: true,
      });

      const token = await tokenStore.getAccessToken();

      expect(token).toBe(eagerToken);
      // Verify cookie was deleted after consumption
      expect(mockCookieSetter).toHaveBeenCalledWith('workos-access-token=; SameSite=Lax; Max-Age=0; Secure');

      // Verify token is now in state
      const state = tokenStore.getSnapshot();
      expect(state.token).toBe(eagerToken);
    });

    it('should schedule refresh for fast cookie with expiry', async () => {
      const now = Math.floor(Date.now() / 1000);
      const fastPayload = {
        sub: 'user_456',
        sid: 'session_456',
        exp: now + 7200, // 2 hours from now
        iat: now - 40,
      };
      const fastToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(fastPayload))}.mock-signature`;
      const mockCookieSetter = vi.fn();

      let cookieValue = `workos-access-token=${fastToken};`;

      Object.defineProperty(_global, 'document', {
        value: _global.document || {},
        writable: true,
        configurable: true,
      });

      Object.defineProperty(document, 'cookie', {
        get: () => cookieValue,
        set: (value: string) => {
          mockCookieSetter(value);
          cookieValue = value;
        },
        configurable: true,
      });

      Object.defineProperty(_global, 'window', {
        value: {
          location: {
            protocol: 'https:',
          },
        },
        writable: true,
        configurable: true,
      });

      const setTimeoutSpy = vi.spyOn(global, 'setTimeout');

      // Call getAccessTokenSilently to trigger fast cookie consumption and refresh scheduling
      const token = await tokenStore.getAccessTokenSilently();

      expect(token).toBe(fastToken);
      expect(setTimeoutSpy).toHaveBeenCalled();

      const state = tokenStore.getSnapshot();
      expect(state.token).toBe(fastToken);
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();

      setTimeoutSpy.mockRestore();
    });

    it('should handle server-side environment without document', async () => {
      // Ensure document is undefined to simulate server environment
      delete _global.document;

      mockGetAccessTokenAction.mockResolvedValue('server-token');

      const token = await tokenStore.getAccessToken();

      expect(token).toBe('server-token');
      expect(mockGetAccessTokenAction).toHaveBeenCalled();
    });

    it('should handle environment without cookie when consuming fast cookie', async () => {
      Object.defineProperty(_global, 'document', {
        value: {
          cookie: '', // Empty cookie string
        },
        writable: true,
        configurable: true,
      });

      mockGetAccessTokenAction.mockResolvedValue('fallback-token');

      const token = await tokenStore.getAccessToken();

      expect(token).toBe('fallback-token');
      expect(mockGetAccessTokenAction).toHaveBeenCalled();
    });

    it('should handle HTTP protocol for cookie deletion', async () => {
      const eagerToken = 'http-token';
      const mockCookieSetter = vi.fn();

      let cookieValue = `workos-access-token=${eagerToken};`;

      Object.defineProperty(_global, 'document', {
        value: _global.document || {},
        writable: true,
        configurable: true,
      });

      Object.defineProperty(document, 'cookie', {
        get: () => cookieValue,
        set: (value: string) => {
          mockCookieSetter(value);
          cookieValue = value;
        },
        configurable: true,
      });

      Object.defineProperty(_global, 'window', {
        value: {
          location: {
            protocol: 'http:', // HTTP instead of HTTPS
          },
        },
        writable: true,
        configurable: true,
      });

      const token = await tokenStore.getAccessToken();

      expect(token).toBe(eagerToken);
      // Verify cookie was deleted without Secure flag for HTTP
      expect(mockCookieSetter).toHaveBeenCalledWith('workos-access-token=; SameSite=Lax; Max-Age=0');
    });
  });

  describe('error recovery', () => {
    it('should preserve existing token when refresh fails', async () => {
      const existingToken = 'existing-valid-token';

      // Set up existing token
      mockGetAccessTokenAction.mockResolvedValue(existingToken);
      await tokenStore.getAccessTokenSilently();

      // Now simulate network error during refresh
      mockRefreshAccessTokenAction.mockResolvedValue({
        accessToken: undefined,
        error: 'Failed to refresh access token',
      });

      try {
        await tokenStore.refreshToken();
      } catch {
        // Expected to throw
      }

      const state = tokenStore.getSnapshot();
      expect(state.token).toBe(existingToken); // Token preserved for retry
      expect(state.error).toBeTruthy();
      expect(state.loading).toBe(false);
    });

    it('should convert non-Error objects to Error instances', async () => {
      const errorString = 'network timeout';

      mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: undefined, error: errorString });

      try {
        await tokenStore.refreshToken();
      } catch {
        // Expected to throw
      }

      const state = tokenStore.getSnapshot();
      expect(state.error).toBeInstanceOf(Error);
      expect(state.error?.message).toBe(errorString);
    });
  });

  describe('short-lived token handling', () => {
    it('should use appropriate buffer for short-lived tokens', () => {
      const now = Math.floor(Date.now() / 1000);
      const shortLivedPayload = {
        sub: 'user_123',
        sid: 'session_123',
        iat: now,
        exp: now + 60, // 60 seconds - typical WorkOS token
      };

      const tokenString = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(
        JSON.stringify(shortLivedPayload),
      )}.mock-signature`;

      const result = tokenStore.parseToken(tokenString);

      expect(result).toBeTruthy();
      // With 30-second buffer for short tokens, 60-second token should not be expiring immediately
      expect(result?.isExpiring).toBe(false);

      // But should be expiring when only 25 seconds left
      const nearExpiryPayload = {
        ...shortLivedPayload,
        exp: now + 25,
      };
      const nearExpiryToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(
        JSON.stringify(nearExpiryPayload),
      )}.mock-signature`;

      const nearExpiryResult = tokenStore.parseToken(nearExpiryToken);
      expect(nearExpiryResult?.isExpiring).toBe(true);
    });
  });

  describe('clearToken', () => {
    it('should clear token and reset state', () => {
      // First set a token
      mockGetAccessTokenAction.mockResolvedValue('test-token');

      // Call clearToken
      tokenStore.clearToken();

      const state = tokenStore.getSnapshot();
      expect(state.token).toBeUndefined();
      expect(state.error).toBeNull();
      expect(state.loading).toBe(false);
    });

    it('should clear refresh timeout when token is cleared', async () => {
      const currentTimeInSeconds = Math.floor(Date.now() / 1000);
      const validPayload = {
        sub: '1234567890',
        sid: 'session_123',
        exp: currentTimeInSeconds + 3600, // 1 hour from now
        iat: currentTimeInSeconds - 40,
      };
      const validToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(validPayload))}.mock-signature`;

      mockGetAccessTokenAction.mockResolvedValue(validToken);

      // Subscribe to prevent timeout from being cleared automatically
      const unsubscribe = tokenStore.subscribe(() => {});

      // Get token to schedule a refresh
      await tokenStore.getAccessTokenSilently();

      // Spy on clearTimeout
      const clearTimeoutSpy = vi.spyOn(global, 'clearTimeout');

      // Clear token should clear the refresh timeout
      tokenStore.clearToken();

      expect(clearTimeoutSpy).toHaveBeenCalled();

      unsubscribe();
      clearTimeoutSpy.mockRestore();
    });
  });

  describe('concurrent refresh prevention', () => {
    it('should reuse existing refresh promise to prevent concurrent requests', async () => {
      const mockToken = 'refresh-token';
      let callCount = 0;

      // Mock the action to track calls and be slow
      let resolvePromise: (value: string) => void;
      const slowPromise = new Promise<string>((resolve) => {
        resolvePromise = resolve;
      });

      mockRefreshAccessTokenAction.mockImplementation(() => {
        callCount++;
        return slowPromise.then((t) => ({ accessToken: t }));
      });

      // Clear any existing refresh promise
      tokenStore.reset();

      // Start first refresh
      const promise1 = tokenStore.refreshToken();

      // Start second refresh immediately while first is still pending
      const promise2 = tokenStore.refreshToken();

      // Verify both calls eventually get the same result
      resolvePromise!(mockToken);

      const [result1, result2] = await Promise.all([promise1, promise2]);

      // Both should get the token
      expect(result1).toBe(mockToken);
      expect(result2).toBe(mockToken);

      // The key test: only one actual refresh should have been called
      expect(callCount).toBe(1);
    });
  });

  describe('compatibility and state management', () => {
    it('should reset to clean state', () => {
      // Set some state first
      tokenStore.clearToken();

      // Reset completely
      tokenStore.reset();

      const state = tokenStore.getSnapshot();
      expect(state.token).toBeUndefined();
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
    });
  });

  describe('refresh state management', () => {
    it('should create Error from server action error string', async () => {
      const errorMessage = 'actual error instance';

      // Mock refresh to return an error result (as server actions do)
      mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: undefined, error: errorMessage });

      try {
        await tokenStore.refreshToken();
      } catch {
        // Expected to throw
      }

      // Verify an Error was created from the error string
      const state = tokenStore.getSnapshot();
      expect(state.error).toBeInstanceOf(Error);
      expect(state.error?.message).toBe(errorMessage);
    });

    it('should update state for manual refresh', async () => {
      const oldToken = 'old-token';
      const newToken = 'new-token';

      // Set up old token
      mockGetAccessTokenAction.mockResolvedValue(oldToken);
      await tokenStore.getAccessTokenSilently();

      // Mock refresh to return new token
      mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: newToken });

      // Call manual refresh which should update state
      const result = await tokenStore.refreshToken();

      expect(result).toBe(newToken);
      const state = tokenStore.getSnapshot();
      expect(state.token).toBe(newToken);
    });

    it('should skip state update for silent refresh when token unchanged', async () => {
      const existingToken = 'unchanged-token';

      // Set up existing token
      mockGetAccessTokenAction.mockResolvedValue(existingToken);
      await tokenStore.getAccessTokenSilently();

      // Clear mocks and set up spy on setState
      mockGetAccessTokenAction.mockClear();
      mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: existingToken }); // Same token

      const listener = vi.fn();
      tokenStore.subscribe(listener);

      // Force a silent refresh that returns the same token
      await tokenStore.refreshToken();

      // Verify state was updated despite same token (manual refresh always updates)
      expect(listener).toHaveBeenCalled();
      expect(tokenStore.getSnapshot().loading).toBe(false);
    });
  });

  describe('TokenStore constructor', () => {
    const setupMockEnv = (cookieValue = '', protocol = 'https:') => {
      const mockCookieSetter = vi.fn();

      Object.defineProperty(_global, 'document', {
        value: { cookie: cookieValue },
        writable: true,
        configurable: true,
      });

      Object.defineProperty(document, 'cookie', {
        get: () => cookieValue,
        set: mockCookieSetter,
        configurable: true,
      });

      Object.defineProperty(_global, 'window', {
        value: { location: { protocol } },
        writable: true,
        configurable: true,
      });

      return mockCookieSetter;
    };

    it('should initialize with cookie when present', () => {
      const token = 'constructor-token';
      const mockSetter = setupMockEnv(`workos-access-token=${token};`);

      const store = new TokenStore();

      expect(mockSetter).toHaveBeenCalledWith('workos-access-token=; SameSite=Lax; Max-Age=0; Secure');
      expect(store.getSnapshot().token).toBe(token);
    });

    it('should initialize without cookie when document is undefined', () => {
      delete _global.document;

      const store = new TokenStore();

      expect(store.getSnapshot().token).toBeUndefined();
    });

    it('should initialize without cookie when no matching cookie found', () => {
      setupMockEnv('other-cookie=value; different-cookie=another-value');

      const store = new TokenStore();

      expect(store.getSnapshot().token).toBeUndefined();
    });

    it('should prevent duplicate cookie consumption', async () => {
      const token = 'already-consumed-token';
      setupMockEnv(`workos-access-token=${token};`);

      const store = new TokenStore();

      // Cookie consumed during construction, getAccessToken should return cached token
      const result = await store.getAccessToken();

      expect(result).toBe(token);
    });

    describe('deferred initial refresh scheduling', () => {
      const makeJwt = (payload: Record<string, unknown>) =>
        `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${btoa(JSON.stringify(payload))}.mock-signature`;

      const expiringJwt = () => {
        const now = Math.floor(Date.now() / 1000);
        return makeJwt({ sub: 'user_123', sid: 'session_123', iat: now - 3600, exp: now + 30 });
      };

      it('should not schedule a refresh timer during construction, even for an expiring token', () => {
        setupMockEnv(`workos-access-token=${expiringJwt()};`);

        new TokenStore();

        expect(vi.getTimerCount()).toBe(0);
        expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();
      });

      it('should schedule the refresh when the first subscriber attaches', async () => {
        const now = Math.floor(Date.now() / 1000);
        const freshToken = makeJwt({ sub: 'user_123', sid: 'session_123', iat: now, exp: now + 3600 });
        mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: freshToken });

        setupMockEnv(`workos-access-token=${expiringJwt()};`);
        const store = new TokenStore();

        store.subscribe(() => {});
        expect(vi.getTimerCount()).toBe(1);

        // An initially expiring token refreshes immediately after subscription.
        await vi.advanceTimersByTimeAsync(0);

        expect(mockRefreshAccessTokenAction).toHaveBeenCalledTimes(1);
        expect(store.getSnapshot().token).toBe(freshToken);
      });

      it('should not schedule again while other subscribers remain', () => {
        setupMockEnv(`workos-access-token=${expiringJwt()};`);
        const store = new TokenStore();

        store.subscribe(() => {});
        expect(vi.getTimerCount()).toBe(1);

        store.subscribe(() => {});
        expect(vi.getTimerCount()).toBe(1);
      });

      it('should restore the refresh timer when a subscriber attaches after all unsubscribed', () => {
        setupMockEnv(`workos-access-token=${expiringJwt()};`);
        const store = new TokenStore();

        const unsubscribe = store.subscribe(() => {});
        expect(vi.getTimerCount()).toBe(1);

        // Last unsubscribe clears the timer
        unsubscribe();
        expect(vi.getTimerCount()).toBe(0);

        // A later subscriber restores background refresh for the cached token
        store.subscribe(() => {});
        expect(vi.getTimerCount()).toBe(1);
      });

      it('should not schedule on subscribe when the initial token is opaque', () => {
        setupMockEnv('workos-access-token=opaque-token;');
        const store = new TokenStore();

        store.subscribe(() => {});

        expect(vi.getTimerCount()).toBe(0);
      });
    });
  });
});
