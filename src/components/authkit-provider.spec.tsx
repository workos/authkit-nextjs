import type { User } from '@workos-inc/node';
import type { Mock } from 'vitest';
import React from 'react';
import { render, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AuthKitProvider, useAuth } from './authkit-provider.js';
import { useAccessToken } from './useAccessToken.js';
import {
  checkSessionAction,
  getAccessTokenAction,
  refreshAccessTokenAction,
  getAuthAction,
  refreshAuthAction,
  handleSignOutAction,
  switchToOrganizationAction,
} from '../actions.js';
import { tokenStore } from './tokenStore.js';
import { SessionExpiredError } from './index.js';

vi.mock('../actions', () => ({
  checkSessionAction: vi.fn(),
  getAccessTokenAction: vi.fn(),
  refreshAccessTokenAction: vi.fn(),
  getAuthAction: vi.fn(),
  refreshAuthAction: vi.fn(),
  handleSignOutAction: vi.fn(),
  switchToOrganizationAction: vi.fn(),
}));

describe('AuthKitProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should render children', async () => {
    const { getByText } = await act(async () => {
      return render(
        <AuthKitProvider>
          <div>Test Child</div>
        </AuthKitProvider>,
      );
    });

    expect(getByText('Test Child')).toBeInTheDocument();
  });

  it('passes accessTokenEndpoint to the token store', async () => {
    const spy = vi.spyOn(tokenStore, 'setAccessTokenEndpoint');
    await act(async () => {
      render(
        <AuthKitProvider accessTokenEndpoint="/api/auth/access-token">
          <div />
        </AuthKitProvider>,
      );
    });

    expect(spy).toHaveBeenCalledWith('/api/auth/access-token');
    spy.mockRestore();
  });

  it('does not reset the endpoint from a nested provider without the prop', async () => {
    const spy = vi.spyOn(tokenStore, 'setAccessTokenEndpoint');
    await act(async () => {
      render(
        <AuthKitProvider accessTokenEndpoint="/api/auth/access-token">
          <AuthKitProvider>
            <div />
          </AuthKitProvider>
        </AuthKitProvider>,
      );
    });

    expect(spy).toHaveBeenCalledWith('/api/auth/access-token');
    expect(spy).not.toHaveBeenCalledWith(undefined);
    spy.mockRestore();
  });

  it('should skip initial getAuthAction call when initialAuth is provided', async () => {
    const initialAuth = {
      user: {
        id: 'user-123',
        email: 'test@example.com',
        emailVerified: true,
        profilePictureUrl: null,
        name: null,
        firstName: 'Test',
        lastName: 'User',
        object: 'user' as const,
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
        lastSignInAt: new Date('2024-01-01T00:00:00Z'),
        externalId: null,
        locale: 'en-US',
        metadata: {},
      },
      sessionId: 'test-session',
      organizationId: 'test-org',
      role: 'admin',
      roles: ['admin'],
      permissions: ['read', 'write'],
      entitlements: ['feature1'],
      featureFlags: ['test-flag'],
      impersonator: undefined,
    };

    render(
      <AuthKitProvider initialAuth={initialAuth}>
        <div>Test Child</div>
      </AuthKitProvider>,
    );

    // Wait a bit to ensure no call is made
    await waitFor(
      () => {
        expect(getAuthAction).not.toHaveBeenCalled();
      },
      { timeout: 100 },
    );
  });

  it('should initialize state with initialAuth values', async () => {
    const initialAuth = {
      user: {
        id: 'user-123',
        email: 'test@example.com',
        emailVerified: true,
        profilePictureUrl: null,
        name: null,
        firstName: 'Test',
        lastName: 'User',
        object: 'user' as const,
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
        lastSignInAt: new Date('2024-01-01T00:00:00Z'),
        locale: 'en-US',
        externalId: null,
        metadata: {},
      },
      sessionId: 'test-session',
      organizationId: 'test-org',
      role: 'admin',
      roles: ['admin'],
      permissions: ['read', 'write'],
      entitlements: ['feature1'],
      featureFlags: ['test-flag'],
      impersonator: { email: 'admin@example.com', reason: 'Support request' },
    };

    const TestComponent = () => {
      const auth = useAuth();
      return (
        <div>
          <div data-testid="loading">{auth.loading.toString()}</div>
          <div data-testid="email">{auth.user?.email}</div>
          <div data-testid="session">{auth.sessionId}</div>
          <div data-testid="org">{auth.organizationId}</div>
          <div data-testid="role">{auth.role}</div>
          <div data-testid="impersonator">{auth.impersonator?.email}</div>
        </div>
      );
    };

    const { getByTestId } = render(
      <AuthKitProvider initialAuth={initialAuth}>
        <TestComponent />
      </AuthKitProvider>,
    );

    // Should not be loading when initialAuth is provided
    expect(getByTestId('loading')).toHaveTextContent('false');
    expect(getByTestId('email')).toHaveTextContent('test@example.com');
    expect(getByTestId('session')).toHaveTextContent('test-session');
    expect(getByTestId('org')).toHaveTextContent('test-org');
    expect(getByTestId('role')).toHaveTextContent('admin');
    expect(getByTestId('impersonator')).toHaveTextContent('admin@example.com');
  });

  it('should call getAuthAction when initialAuth is not provided', async () => {
    (getAuthAction as Mock).mockResolvedValueOnce({
      user: { email: 'test@example.com' },
      sessionId: 'test-session',
    });

    render(
      <AuthKitProvider>
        <div>Test Child</div>
      </AuthKitProvider>,
    );

    await waitFor(() => {
      expect(getAuthAction).toHaveBeenCalledTimes(1);
    });
  });

  it('should do nothing if onSessionExpired is false', async () => {
    vi.spyOn(window, 'addEventListener');

    await act(async () => {
      render(
        <AuthKitProvider onSessionExpired={false}>
          <div>Test Child</div>
        </AuthKitProvider>,
      );
    });

    // expect window to not have an event listener
    expect(window.addEventListener).not.toHaveBeenCalled();
  });

  it('should call onSessionExpired when session is expired', async () => {
    (checkSessionAction as Mock).mockRejectedValueOnce(new Error('Failed to fetch'));
    const onSessionExpired = vi.fn();

    render(
      <AuthKitProvider onSessionExpired={onSessionExpired}>
        <div>Test Child</div>
      </AuthKitProvider>,
    );

    act(() => {
      // Simulate visibility change
      window.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalled();
    });
  });

  it('should only call onSessionExpired once if multiple visibility changes occur', async () => {
    (checkSessionAction as Mock).mockRejectedValueOnce(new Error('Failed to fetch'));
    const onSessionExpired = vi.fn();

    render(
      <AuthKitProvider onSessionExpired={onSessionExpired}>
        <div>Test Child</div>
      </AuthKitProvider>,
    );

    act(() => {
      // Simulate visibility change twice
      window.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(onSessionExpired).toHaveBeenCalledTimes(1);
    });
  });

  it('should pass through if checkSessionAction does not throw "Failed to fetch"', async () => {
    (checkSessionAction as Mock).mockResolvedValueOnce(false);

    const onSessionExpired = vi.fn();

    render(
      <AuthKitProvider onSessionExpired={onSessionExpired}>
        <div>Test Child</div>
      </AuthKitProvider>,
    );

    act(() => {
      // Simulate visibility change
      window.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(onSessionExpired).not.toHaveBeenCalled();
    });
  });

  describe('window.location.reload behavior', () => {
    let originalLocationDescriptor: PropertyDescriptor | undefined;

    beforeEach(() => {
      originalLocationDescriptor = Object.getOwnPropertyDescriptor(window, 'location');
      Object.defineProperty(window, 'location', {
        writable: true,
        value: { reload: vi.fn() },
      });
    });

    afterEach(() => {
      if (originalLocationDescriptor) {
        Object.defineProperty(window, 'location', originalLocationDescriptor);
      }
    });

    it('should reload the page when session is expired and no onSessionExpired handler is provided', async () => {
      (checkSessionAction as Mock).mockRejectedValueOnce(new Error('Failed to fetch'));

      render(
        <AuthKitProvider>
          <div>Test Child</div>
        </AuthKitProvider>,
      );

      act(() => {
        // Simulate visibility change
        window.dispatchEvent(new Event('visibilitychange'));
      });

      await waitFor(() => {
        expect(window.location.reload).toHaveBeenCalled();
      });
    });

    it('should not call onSessionExpired or reload the page if session is valid', async () => {
      (checkSessionAction as Mock).mockResolvedValueOnce(true);
      const onSessionExpired = vi.fn();

      render(
        <AuthKitProvider onSessionExpired={onSessionExpired}>
          <div>Test Child</div>
        </AuthKitProvider>,
      );

      act(() => {
        // Simulate visibility change
        window.dispatchEvent(new Event('visibilitychange'));
      });

      await waitFor(() => {
        expect(onSessionExpired).not.toHaveBeenCalled();
        expect(window.location.reload).not.toHaveBeenCalled();
      });
    });
  });
});

describe('AuthKitProvider endpoint recovery', () => {
  const jwt = (sid: string | undefined, seconds: number, sub = 'fake-user', skew = 0) => {
    const now = Math.floor(Date.now() / 1000) + skew;
    return `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ sid, sub, iat: now, exp: now + seconds }))}.fake`;
  };
  const json = (status: number, accessToken?: string) => Response.json({ accessToken }, { status });
  const fetchMock = vi.fn<typeof fetch>();
  const recover = vi.fn();
  const provider = (sessionId: string, userId = 'fake-user') => (
    <AuthKitProvider
      key={sessionId}
      initialAuth={{ user: { id: userId } as User, sessionId }}
      accessTokenEndpoint="/api/auth/access-token"
      onSessionExpired={recover}
    >
      <div />
    </AuthKitProvider>
  );

  beforeEach(() => {
    tokenStore.reset();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    fetchMock.mockReset();
    recover.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    tokenStore.reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.cookie = 'test-rotation=; Max-Age=0; Path=/';
  });

  it.each(['prop removal', 'unmount'])('restores Server Actions after root endpoint %s', async (change) => {
    const { rerender, unmount } = render(provider('current'));
    if (change === 'unmount') {
      unmount();
    } else {
      rerender(
        <AuthKitProvider key="current" initialAuth={{ user: { id: 'fake-user' } as User, sessionId: 'current' }}>
          <div />
        </AuthKitProvider>,
      );
    }
    fetchMock.mockResolvedValue(json(200, 'old-endpoint-token'));
    vi.mocked(getAccessTokenAction).mockResolvedValueOnce('current-token');
    vi.mocked(refreshAccessTokenAction).mockResolvedValueOnce({ accessToken: 'fresh-token' });

    await expect(tokenStore.getAccessTokenSilently()).resolves.toBe('current-token');
    await expect(tokenStore.refreshToken()).resolves.toBe('fresh-token');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  function TokenConsumer() {
    useAccessToken();
    return null;
  }

  it.each([
    ['GET', 200],
    ['GET', 503],
    ['POST', 200],
    ['POST', 401],
  ] as const)('detaches a late %s %i when the endpoint provider unmounts', async (method, status) => {
    const delayed = Promise.withResolvers<Response>();
    const initial = method === 'POST' ? jwt('current', 3600) : undefined;
    if (initial) fetchMock.mockResolvedValueOnce(json(200, initial));
    fetchMock.mockReturnValueOnce(delayed.promise);
    const { unmount } = render(
      <AuthKitProvider
        initialAuth={{ user: { id: 'fake-user' } as User, sessionId: 'current' }}
        accessTokenEndpoint="/api/auth/access-token"
      >
        <TokenConsumer />
      </AuthKitProvider>,
    );
    if (initial) {
      await act(async () => {
        await tokenStore.getAccessTokenSilently();
      });
    }
    let pending!: Promise<string | undefined>;
    act(() => {
      pending = method === 'POST' ? tokenStore.refreshToken() : tokenStore.getAccessTokenSilently();
    });
    const request = fetchMock.mock.calls.at(-1)?.[1];
    expect(request?.method).toBe(method);
    unmount();
    expect(request?.signal?.aborted).not.toBe(true);
    delayed.resolve(json(status, jwt('current', 90)));
    await Promise.allSettled([pending]);

    await vi.advanceTimersByTimeAsync(300_000);
    expect(getAccessTokenAction).not.toHaveBeenCalled();
    expect(refreshAccessTokenAction).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(initial ? 2 : 1);
    await expect(pending).resolves.toBeUndefined();
    expect(tokenStore.getSnapshot()).toEqual({ token: initial, loading: false, error: null });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('restarts a pending read on the new transport when the consumer stays mounted', async () => {
    const delayed = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(delayed.promise);
    const initialAuth = { user: { id: 'fake-user' } as User, sessionId: 'current' };
    const { rerender } = render(
      <AuthKitProvider accessTokenEndpoint="/api/auth/access-token" initialAuth={initialAuth}>
        <TokenConsumer />
      </AuthKitProvider>,
    );
    const fresh = jwt('current', 90);
    vi.mocked(getAccessTokenAction).mockResolvedValueOnce(fresh);
    await act(async () => {
      rerender(
        <AuthKitProvider initialAuth={initialAuth}>
          <TokenConsumer />
        </AuthKitProvider>,
      );
    });
    await act(async () => delayed.resolve(json(200, jwt('current', 3600))));
    expect(getAccessTokenAction).toHaveBeenCalledOnce();
    expect(tokenStore.getSnapshot().token).toBe(fresh);
  });

  it.each([45, 120])('refreshes on an empty wake GET when the client clock is %i seconds slow', async (skew) => {
    const initialAuth = { user: { id: 'fake-user' } as User, sessionId: 'current' };
    const mint = () => jwt('current', 300, initialAuth.user.id, skew);
    fetchMock.mockResolvedValueOnce(json(200, mint()));
    render(
      <AuthKitProvider
        initialAuth={initialAuth}
        accessTokenEndpoint="/api/auth/access-token"
        onSessionExpired={recover}
      >
        <TokenConsumer />
      </AuthKitProvider>,
    );
    await act(async () => {
      await tokenStore.getAccessTokenSilently();
    });

    // The server sees an expired JWT, but the client's refresh timer hasn't fired.
    vi.setSystemTime(Date.now() + 301_000);
    const fresh = mint();
    fetchMock.mockResolvedValueOnce(json(200)).mockResolvedValueOnce(json(200, fresh));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET', 'POST']);
    expect(recover).not.toHaveBeenCalled();
    expect(tokenStore.getSnapshot().token).toBe(fresh);
  });

  it.each([200, 401, 503])('coalesces wake checks and confirms an empty GET with POST (GET %i)', async (status) => {
    const token = jwt('current', 3600);
    fetchMock.mockResolvedValueOnce(json(200, token)).mockResolvedValueOnce(json(status));
    if (status === 200) fetchMock.mockResolvedValueOnce(json(200));
    render(
      <AuthKitProvider
        initialAuth={{ user: { id: 'fake-user' } as User, sessionId: 'current' }}
        accessTokenEndpoint="/api/auth/access-token"
        onSessionExpired={recover}
      >
        <TokenConsumer />
        <TokenConsumer />
      </AuthKitProvider>,
    );
    await act(async () => {
      await tokenStore.getAccessTokenSilently();
    });
    expect(tokenStore.getSnapshot().token).toBe(token);

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(0);
    });

    const methods = status === 200 ? ['GET', 'GET', 'POST'] : ['GET', 'GET'];
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(methods);
    expect(checkSessionAction).not.toHaveBeenCalled();
    expect(recover).toHaveBeenCalledTimes(status === 503 ? 0 : 1);
    expect(tokenStore.getSnapshot().token).toBe(status === 503 ? token : undefined);
  });

  it.each(['focus', 'visibilitychange'])('lets an active token hook handle %s alone', async (event) => {
    const initialAuth = { user: { id: 'fake-user' } as User, sessionId: 'current' };
    const wake = () => {
      const target = event === 'focus' ? window : document;
      target.dispatchEvent(new Event(event, { bubbles: true }));
    };
    fetchMock
      .mockResolvedValueOnce(json(200, jwt('current', 90)))
      .mockResolvedValueOnce(json(200, jwt('current', 3600)));
    const { rerender } = render(
      <AuthKitProvider accessTokenEndpoint="/api/auth/access-token" initialAuth={initialAuth}>
        <TokenConsumer />
      </AuthKitProvider>,
    );
    await act(async () => {
      await tokenStore.getAccessTokenSilently();
    });
    vi.setSystemTime(Date.now() + 61_000);
    await act(async () => wake());
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
    expect(checkSessionAction).not.toHaveBeenCalled();

    rerender(
      <AuthKitProvider accessTokenEndpoint="/api/auth/access-token" initialAuth={initialAuth}>
        <div />
      </AuthKitProvider>,
    );
    await act(async () => wake());
    expect(checkSessionAction).toHaveBeenCalledOnce();
  });

  it('does not mistake an uncached JWT for a rotation after a manual refresh fails', async () => {
    render(provider('current'));
    const unchanged = jwt('current', 90);
    fetchMock.mockResolvedValueOnce(json(401)).mockResolvedValueOnce(json(200, unchanged));

    await expect(tokenStore.refreshToken()).rejects.toThrow('Session expired');
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['POST', 'GET']);
    expect(tokenStore.getSnapshot().token).toBeUndefined();
    await vi.advanceTimersByTimeAsync(89_999);
    expect(recover).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(recover).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(['GET', 'POST'])('never publishes a different session from a successful %s', async (method) => {
    render(provider('current'));
    const other = jwt('other', 3600);
    const published: (string | undefined)[] = [];
    const unsubscribe = tokenStore.subscribe(() => published.push(tokenStore.getSnapshot().token));
    fetchMock.mockResolvedValueOnce(json(200, other));

    const read = method === 'GET' ? tokenStore.getAccessTokenSilently() : tokenStore.refreshToken();
    await expect(read).rejects.toThrow('Session expired');
    expect(published).not.toContain(other);
    expect(tokenStore.getSnapshot().token).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(recover).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it('rejects a different user even when the returned JWT has no session id', async () => {
    render(provider('current'));
    fetchMock.mockResolvedValueOnce(json(200, jwt(undefined, 3600, 'other-user')));

    await expect(tokenStore.getAccessToken()).rejects.toThrow('Session expired');
    expect(tokenStore.getSnapshot().token).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(recover).toHaveBeenCalledOnce();
  });

  const rejectCurrentSession = async (current: string | undefined) => {
    fetchMock.mockResolvedValueOnce(json(200, jwt('previous', 29)));
    fetchMock.mockResolvedValueOnce(json(401));
    fetchMock.mockResolvedValueOnce(json(200, current));
    await expect(tokenStore.getAccessTokenSilently()).rejects.toThrow('Session expired');
  };

  it('exposes a typed expiry error and supports manual recovery when automatic recovery is disabled', async () => {
    const initialAuth = { user: { id: 'fake-user' } as User, sessionId: 'previous' };
    render(
      <AuthKitProvider initialAuth={initialAuth} accessTokenEndpoint="/api/auth/access-token" onSessionExpired={false}>
        <div />
      </AuthKitProvider>,
    );
    await rejectCurrentSession(jwt('previous', 29));
    expect(tokenStore.getSnapshot().error).toBeInstanceOf(SessionExpiredError);
    await vi.advanceTimersByTimeAsync(300_000);
    await expect(tokenStore.getAccessToken()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const fresh = jwt('previous', 3600);
    fetchMock.mockResolvedValueOnce(json(200, fresh));
    await expect(tokenStore.refreshToken()).resolves.toBe(fresh);
    expect(tokenStore.getSnapshot().error).toBeNull();
  });

  it('clears a rejected token now and recovers only at expiry in a visible tab', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    render(provider('previous'));
    await rejectCurrentSession(jwt('previous', 29));
    expect(tokenStore.getSnapshot().token).toBeUndefined();

    await vi.advanceTimersByTimeAsync(28_999);
    expect(recover).not.toHaveBeenCalled();
    visibility.mockReturnValue('hidden');
    await vi.advanceTimersByTimeAsync(1);
    expect(recover).not.toHaveBeenCalled();

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(recover).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(['missing', 'different'])('recovers immediately when the rechecked session is %s', async (session) => {
    render(provider('previous'));
    await rejectCurrentSession(session === 'missing' ? undefined : jwt('different', 3600));
    expect(tokenStore.getSnapshot().token).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(recover).toHaveBeenCalledTimes(1);
  });

  it('does not recover at JWT expiry after a transient refresh failure', async () => {
    render(provider('previous'));
    const token = jwt('previous', 29);
    fetchMock.mockResolvedValueOnce(json(200, token)).mockResolvedValueOnce(json(500));
    await expect(tokenStore.getAccessTokenSilently()).rejects.toThrow('Failed to fetch access token (500)');

    await vi.advanceTimersByTimeAsync(29_000);
    expect(recover).not.toHaveBeenCalled();
    expect(tokenStore.getSnapshot().token).toBe(token);
  });

  it.each(['503', 'network error'])('retries after a session recheck fails with a %s', async (failure) => {
    render(provider('previous'));
    const token = jwt('previous', 29);
    const fresh = jwt('previous', 3600);
    fetchMock.mockResolvedValueOnce(json(200, token)).mockResolvedValueOnce(json(401));
    if (failure === '503') fetchMock.mockResolvedValueOnce(json(503));
    else fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fetchMock.mockResolvedValueOnce(json(200, fresh));

    await expect(tokenStore.getAccessTokenSilently()).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(recover).not.toHaveBeenCalled();
    expect(tokenStore.getSnapshot().token).toBe(token);

    await vi.advanceTimersByTimeAsync(300_000 - 29_000);
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST', 'GET', 'POST']);
    expect(tokenStore.getSnapshot()).toMatchObject({ token: fresh, error: null });
    expect(recover).not.toHaveBeenCalled();
  });

  it('restores automatic reads and session checks when switching back to Server Actions after rejection', async () => {
    const { rerender } = render(provider('previous'));
    await rejectCurrentSession(jwt('previous', 29));
    expect(tokenStore.isSessionExpired()).toBe(true);

    const current = jwt('previous', 3600);
    vi.mocked(getAccessTokenAction).mockResolvedValueOnce(current);
    rerender(
      <AuthKitProvider
        key="previous"
        initialAuth={{ user: { id: 'fake-user' } as User, sessionId: 'previous' }}
        onSessionExpired={recover}
      >
        <div />
      </AuthKitProvider>,
    );

    await expect(tokenStore.getAccessTokenSilently()).resolves.toBe(current);
    await expect(tokenStore.getAccessToken()).resolves.toBe(current);
    expect(getAccessTokenAction).toHaveBeenCalledOnce();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(29_000);
    });
    expect(checkSessionAction).toHaveBeenCalledOnce();
    expect(recover).not.toHaveBeenCalled();
  });

  it('cancels pending expiry recovery when the provider binds a new session', async () => {
    const { rerender } = render(provider('previous'));
    await rejectCurrentSession(jwt('previous', 29));
    rerender(provider('current'));

    await vi.advanceTimersByTimeAsync(29_000);
    expect(recover).not.toHaveBeenCalled();
  });

  it.each(['current', 'previous'])('waits for a remount to bind the %s session before recovery', async (sessionId) => {
    const { rerender } = render(provider('previous'));
    await rejectCurrentSession(jwt('previous', 29));

    const auth = Promise.withResolvers<{ user: { id: string }; sessionId: string }>();
    (getAuthAction as Mock).mockReturnValueOnce(auth.promise);
    rerender(
      <AuthKitProvider key="loading" accessTokenEndpoint="/api/auth/access-token" onSessionExpired={recover}>
        <div />
      </AuthKitProvider>,
    );

    await vi.advanceTimersByTimeAsync(29_000);
    expect(recover).not.toHaveBeenCalled();
    await act(async () => {
      auth.resolve({ user: { id: 'fake-user' }, sessionId });
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(recover).toHaveBeenCalledTimes(sessionId === 'previous' ? 1 : 0);
  });

  it.each(['user', 'session'])('aborts a pending POST on a confirmed %s switch', async (change) => {
    const { rerender } = render(provider('previous'));
    const delayed = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(delayed.promise);
    const oldPost = tokenStore.refreshToken();
    const signal = fetchMock.mock.calls[0][1]?.signal;

    if (change === 'user') {
      rerender(<div />);
      tokenStore.bindSession(); // An intermediate unbind is not itself a confirmed switch.
      expect(signal?.aborted).not.toBe(true);
      rerender(provider('previous', 'different-user'));
    } else {
      rerender(provider('current'));
    }
    expect(signal?.aborted).toBe(true);
    delayed.reject(signal?.reason);
    await expect(oldPost).resolves.toBeUndefined();
    expect(tokenStore.getSnapshot().error).toBeNull();
    expect(recover).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('allows an organization switch redirect to resolve undefined on older Next versions', async () => {
    let switchOrg!: () => Promise<unknown>;
    function Consumer() {
      const auth = useAuth();
      useAccessToken();
      switchOrg = () => auth.switchToOrganization('new-org', { revalidationStrategy: 'path' });
      return null;
    }
    const initialAuth = { user: { id: 'fake-user' } as User, sessionId: 'current' };
    fetchMock.mockResolvedValueOnce(json(200, jwt('current', 3600)));
    (switchToOrganizationAction as Mock).mockResolvedValueOnce(undefined);
    render(
      <AuthKitProvider initialAuth={initialAuth} accessTokenEndpoint="/api/auth/access-token">
        <Consumer />
      </AuthKitProvider>,
    );

    await act(async () => {
      await tokenStore.getAccessTokenSilently();
      await expect(switchOrg()).resolves.toBeUndefined();
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  describe.each(['refreshAuth', 'switchToOrganization'])('%s with the endpoint', (method) => {
    const initialAuth = { user: { id: 'fake-user' } as User, sessionId: 'current' };
    const action = method === 'refreshAuth' ? refreshAuthAction : switchToOrganizationAction;
    let runAction: () => Promise<unknown>;

    function Consumer() {
      const auth = useAuth();
      useAccessToken();
      runAction = () => (method === 'refreshAuth' ? auth.refreshAuth() : auth.switchToOrganization('new-org'));
      return null;
    }

    beforeEach(async () => {
      fetchMock.mockResolvedValueOnce(json(200, jwt('current', 90)));
      (getAuthAction as Mock).mockResolvedValue(initialAuth);
      render(
        <AuthKitProvider initialAuth={initialAuth} accessTokenEndpoint="/api/auth/access-token">
          <Consumer />
        </AuthKitProvider>,
      );
      await act(async () => {
        await tokenStore.getAccessTokenSilently();
      });
    });

    it('waits for a scheduled POST and replaces its token with the action result', async () => {
      const post = Promise.withResolvers<Response>();
      const latest = jwt('current', 3600);
      fetchMock.mockReturnValueOnce(post.promise).mockResolvedValueOnce(json(200, latest));
      (action as Mock).mockResolvedValueOnce(initialAuth);
      let change!: Promise<unknown>;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
        change = runAction();
      });
      expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
      expect(action).not.toHaveBeenCalled();

      await act(async () => {
        post.resolve(json(200, jwt('current', 90)));
        await change;
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(action).toHaveBeenCalledOnce();
      expect(tokenStore.getSnapshot().token).toBe(latest);
      expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST', 'GET']);
    });

    it('releases a waiting refresh when the action fails', async () => {
      const pending = Promise.withResolvers<typeof initialAuth>();
      (action as Mock).mockReturnValueOnce(pending.promise);
      const fresh = jwt('current', 3600);
      fetchMock.mockResolvedValueOnce(json(200, fresh));

      await act(async () => {
        const change = runAction();
        const refresh = tokenStore.refreshToken();
        pending.reject(new Error('Action failed'));
        if (method === 'refreshAuth') await expect(change).resolves.toEqual({ error: 'Action failed' });
        else await expect(change).rejects.toThrow('Action failed');
        await expect(refresh).resolves.toBe(fresh);
      });
      expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
    });

    it('does not spend a grant while the action is running', async () => {
      const pending = Promise.withResolvers<typeof initialAuth>();
      (action as Mock).mockReturnValueOnce(pending.promise);
      const latest = jwt('current', 3600);
      fetchMock.mockResolvedValueOnce(json(200, latest));
      let change!: Promise<unknown>;
      let read!: Promise<string | undefined>;
      await act(async () => {
        change = runAction();
        await vi.advanceTimersByTimeAsync(60_000);
        read = tokenStore.getAccessToken();
      });
      expect(action).toHaveBeenCalledOnce();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        pending.resolve(initialAuth);
        await change;
        await expect(read).resolves.toBe(latest);
      });
      expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
      expect(tokenStore.getSnapshot().token).toBe(latest);
    });
  });

  it('shares an in-flight POST across a same-session remount with an expiring token', async () => {
    const { rerender } = render(provider('current'));
    const delayed = Promise.withResolvers<Response>();
    fetchMock.mockResolvedValueOnce(json(200, jwt('current', 90))).mockReturnValueOnce(delayed.promise);
    await tokenStore.getAccessTokenSilently();
    vi.setSystemTime(Date.now() + 61_000);
    const oldRead = tokenStore.getAccessTokenSilently();
    rerender(<div />);
    rerender(
      <AuthKitProvider
        initialAuth={{ user: { id: 'fake-user' } as User, sessionId: 'current' }}
        accessTokenEndpoint="/api/auth/access-token"
        onSessionExpired={recover}
      >
        <TokenConsumer />
      </AuthKitProvider>,
    );
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
    const fresh = jwt('current', 3600);
    await act(async () => {
      delayed.resolve(json(200, fresh));
      await expect(oldRead).resolves.toBeUndefined();
      await expect(tokenStore.getAccessTokenSilently()).resolves.toBe(fresh);
    });
    expect(tokenStore.getSnapshot()).toMatchObject({ token: fresh, error: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(recover).not.toHaveBeenCalled();
  });

  it.each([200, 401])('ignores a late POST %s after a same-session remount without aborting it', async (status) => {
    const { rerender } = render(provider('previous'));
    const previous = jwt('previous', 90);
    fetchMock.mockResolvedValueOnce(json(200, previous));
    await expect(tokenStore.getAccessTokenSilently()).resolves.toBe(previous);
    vi.setSystemTime(Date.now() + 61_000); // The old token has 29 seconds left when the POST starts.

    let finish!: () => void;
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((resolve) => {
          finish = () => {
            if (status === 200 && !init?.signal?.aborted) document.cookie = 'test-rotation=received; Path=/';
            resolve(json(status, jwt('previous', 29)));
          };
        }),
    );
    const oldPost = tokenStore.refreshToken();

    rerender(<div />);
    tokenStore.bindSession();
    rerender(provider('previous'));
    expect(fetchMock.mock.calls[1][1]?.signal?.aborted).toBe(false);
    const current = jwt('previous', 90);
    fetchMock.mockResolvedValueOnce(json(200, current));
    const newRead = tokenStore.getAccessTokenSilently();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await expect(newRead).resolves.toBe(current);
    finish();
    await expect(oldPost).resolves.toBeUndefined();
    if (status === 200) expect(document.cookie).toContain('test-rotation=received');

    await vi.advanceTimersByTimeAsync(29_000);
    expect(recover).not.toHaveBeenCalled();
    expect(tokenStore.getSnapshot().token).toBe(current);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const fresh = jwt('previous', 3600);
    fetchMock.mockResolvedValueOnce(json(200, fresh));
    await expect(tokenStore.refreshToken()).resolves.toBe(fresh);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/access-token', expect.objectContaining({ method: 'POST' }));
  });
});

describe('useAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should call getAuth when a user is not returned when ensureSignedIn is true', async () => {
    // First and second calls return no user, second call returns a user
    (getAuthAction as Mock)
      .mockResolvedValueOnce({ user: null, loading: true })
      .mockResolvedValueOnce({ user: { email: 'test@example.com' }, loading: false });

    const TestComponent = () => {
      const auth = useAuth({ ensureSignedIn: true });
      return <div data-testid="email">{auth.user?.email}</div>;
    };

    const { getByTestId } = render(
      <AuthKitProvider>
        <TestComponent />
      </AuthKitProvider>,
    );

    await waitFor(() => {
      expect(getAuthAction).toHaveBeenCalledTimes(2);
      expect(getAuthAction).toHaveBeenLastCalledWith({ ensureSignedIn: true });
      expect(getByTestId('email')).toHaveTextContent('test@example.com');
    });
  });

  describe('client-side redirect for ensureSignedIn', () => {
    let originalLocationDescriptor: PropertyDescriptor | undefined;

    beforeEach(() => {
      originalLocationDescriptor = Object.getOwnPropertyDescriptor(window, 'location');
      Object.defineProperty(window, 'location', {
        writable: true,
        value: { href: '' },
      });
    });

    afterEach(() => {
      if (originalLocationDescriptor) {
        Object.defineProperty(window, 'location', originalLocationDescriptor);
      }
    });

    it('should redirect via window.location.href when getAuthAction returns signInUrl', async () => {
      // First call (initial load): no user, no signInUrl
      // Second call (ensureSignedIn triggered): no user, signInUrl returned
      (getAuthAction as Mock)
        .mockResolvedValueOnce({ user: null })
        .mockResolvedValueOnce({ user: null, signInUrl: 'https://api.workos.com/authorize?client_id=test' });

      const TestComponent = () => {
        const auth = useAuth({ ensureSignedIn: true });
        return <div data-testid="loading">{auth.loading.toString()}</div>;
      };

      render(
        <AuthKitProvider>
          <TestComponent />
        </AuthKitProvider>,
      );

      await waitFor(() => {
        expect(window.location.href).toBe('https://api.workos.com/authorize?client_id=test');
      });
    });

    it('should redirect via window.location.href when refreshAuthAction returns signInUrl', async () => {
      (getAuthAction as Mock).mockResolvedValueOnce({
        user: { email: 'test@example.com' },
        sessionId: 'test-session',
      });
      (refreshAuthAction as Mock).mockResolvedValueOnce({
        user: null,
        signInUrl: 'https://api.workos.com/authorize?client_id=refresh_test',
      });

      const TestComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <button onClick={() => auth.refreshAuth({ ensureSignedIn: true })}>Refresh</button>
          </div>
        );
      };

      const { getByRole } = render(
        <AuthKitProvider>
          <TestComponent />
        </AuthKitProvider>,
      );

      await waitFor(() => {
        expect(getAuthAction).toHaveBeenCalledTimes(1);
      });

      act(() => {
        getByRole('button').click();
      });

      await waitFor(() => {
        expect(window.location.href).toBe('https://api.workos.com/authorize?client_id=refresh_test');
      });
    });
  });

  it('should throw error when used outside of AuthKitProvider', () => {
    const TestComponent = () => {
      const auth = useAuth();
      return <div>{auth.user?.email}</div>;
    };

    // Suppress console.error for this test since we expect an error
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => {
      render(<TestComponent />);
    }).toThrow('useAuth must be used within an AuthKitProvider');

    consoleSpy.mockRestore();
  });

  it('should provide auth context values when used within AuthKitProvider', async () => {
    (getAuthAction as Mock).mockResolvedValueOnce({
      user: { email: 'test@example.com' },
      sessionId: 'test-session',
      organizationId: 'test-org',
      role: 'admin',
      roles: ['admin'],
      permissions: ['read', 'write'],
      entitlements: ['feature1'],
      featureFlags: ['test-flag'],
      impersonator: { email: 'admin@example.com' },
    });

    const TestComponent = () => {
      const auth = useAuth();
      return (
        <div>
          <div data-testid="loading">{auth.loading.toString()}</div>
          <div data-testid="email">{auth.user?.email}</div>
          <div data-testid="session">{auth.sessionId}</div>
          <div data-testid="org">{auth.organizationId}</div>
        </div>
      );
    };

    const { getByTestId } = render(
      <AuthKitProvider>
        <TestComponent />
      </AuthKitProvider>,
    );

    // Initially loading
    expect(getByTestId('loading')).toHaveTextContent('true');

    // Wait for auth to load
    await waitFor(() => {
      expect(getByTestId('loading')).toHaveTextContent('false');
      expect(getByTestId('email')).toHaveTextContent('test@example.com');
      expect(getByTestId('session')).toHaveTextContent('test-session');
      expect(getByTestId('org')).toHaveTextContent('test-org');
    });
  });

  it('should handle auth methods (getAuth and refreshAuth)', async () => {
    const mockAuth = {
      user: { email: 'test@example.com' },
      sessionId: 'test-session',
    };

    (getAuthAction as Mock).mockResolvedValueOnce(mockAuth);
    (refreshAuthAction as Mock).mockResolvedValueOnce({
      ...mockAuth,
      sessionId: 'new-session',
    });

    const TestComponent = () => {
      const auth = useAuth();
      return (
        <div>
          <div data-testid="session">{auth.sessionId}</div>
          <button onClick={() => auth.refreshAuth()}>Refresh</button>
        </div>
      );
    };

    const { getByTestId, getByRole } = render(
      <AuthKitProvider>
        <TestComponent />
      </AuthKitProvider>,
    );

    await waitFor(() => {
      expect(getByTestId('session')).toHaveTextContent('test-session');
    });

    // Test refresh
    act(() => {
      getByRole('button').click();
    });

    await waitFor(() => {
      expect(getByTestId('session')).toHaveTextContent('new-session');
    });
  });

  it('should handle switching organizations', async () => {
    const mockAuth = {
      user: { email: 'test@example.com' },
      sessionId: 'test-session',
      organizationId: 'new-org',
    };

    (getAuthAction as Mock)
      .mockResolvedValue(mockAuth)
      .mockResolvedValueOnce({ ...mockAuth, organizationId: 'old-org' });
    (switchToOrganizationAction as Mock).mockResolvedValueOnce(mockAuth);

    const TestComponent = () => {
      const auth = useAuth();
      return (
        <div>
          <div data-testid="org">{auth.organizationId}</div>
          <button onClick={async () => await auth.switchToOrganization('test-org')}>Switch Organization</button>
        </div>
      );
    };

    const { getByTestId, getByRole } = render(
      <AuthKitProvider>
        <TestComponent />
      </AuthKitProvider>,
    );

    await waitFor(() => {
      expect(getByTestId('org')).toHaveTextContent('old-org');
    });

    // Test refresh
    act(() => {
      getByRole('button').click();
    });

    await waitFor(() => {
      expect(getByTestId('org')).toHaveTextContent('new-org');
    });
  });

  it('should receive an error when refreshAuth fails with an error', async () => {
    (refreshAuthAction as Mock).mockRejectedValueOnce(new Error('Refresh failed'));

    let error: string | undefined;

    const TestComponent = () => {
      const auth = useAuth();
      return (
        <div>
          <div data-testid="session">{auth.sessionId}</div>
          <button
            onClick={async () => {
              const result = await auth.refreshAuth();
              error = result?.error;
            }}
          >
            Refresh
          </button>
        </div>
      );
    };

    const { getByRole } = render(
      <AuthKitProvider>
        <TestComponent />
      </AuthKitProvider>,
    );

    act(() => {
      getByRole('button').click();
    });

    await waitFor(() => {
      expect(error).toBe('Refresh failed');
    });
  });

  it('should receive an error when refreshAuth fails with a string error', async () => {
    (refreshAuthAction as Mock).mockRejectedValueOnce('Refresh failed');

    let error: string | undefined;

    const TestComponent = () => {
      const auth = useAuth();
      return (
        <div>
          <div data-testid="session">{auth.sessionId}</div>
          <button
            onClick={async () => {
              const result = await auth.refreshAuth();
              error = result?.error;
            }}
          >
            Refresh
          </button>
        </div>
      );
    };

    const { getByRole } = render(
      <AuthKitProvider>
        <TestComponent />
      </AuthKitProvider>,
    );

    act(() => {
      getByRole('button').click();
    });

    await waitFor(() => {
      expect(error).toBe('Refresh failed');
    });
  });

  it('should call handleSignOutAction when signOut is called', async () => {
    (handleSignOutAction as Mock).mockResolvedValueOnce({});

    const TestComponent = () => {
      const auth = useAuth();
      return (
        <div>
          <div data-testid="session">{auth.sessionId}</div>
          <button onClick={() => auth.signOut()}>Sign out</button>
        </div>
      );
    };

    const { getByRole } = render(
      <AuthKitProvider>
        <TestComponent />
      </AuthKitProvider>,
    );

    await act(async () => {
      getByRole('button').click();
    });

    expect(handleSignOutAction).toHaveBeenCalled();
  });

  it('should pass returnTo parameter to handleSignOutAction', async () => {
    (handleSignOutAction as Mock).mockResolvedValueOnce({});

    const TestComponent = () => {
      const auth = useAuth();
      return (
        <div>
          <div data-testid="session">{auth.sessionId}</div>
          <button onClick={() => auth.signOut({ returnTo: '/home' })}>Sign out</button>
        </div>
      );
    };

    const { getByRole } = render(
      <AuthKitProvider>
        <TestComponent />
      </AuthKitProvider>,
    );

    await act(async () => {
      getByRole('button').click();
    });

    expect(handleSignOutAction).toHaveBeenCalledWith({ returnTo: '/home' });
  });
});
