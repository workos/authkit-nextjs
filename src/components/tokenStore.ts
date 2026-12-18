import { getAccessTokenAction, refreshAccessTokenAction } from '../actions.js';
import type { RefreshAccessTokenActionResult } from '../actions.js';
import { decodeJwt } from '../jwt.js';

function unwrapRefreshResult(result: RefreshAccessTokenActionResult): string | undefined {
  if (result.error) {
    throw new Error(result.error);
  }
  return result.accessToken;
}

export class SessionExpiredError extends Error {
  constructor(readonly recoverAt = Date.now()) {
    super('Session expired');
  }
}

async function requestAccessTokenEndpoint(
  endpoint: string,
  method: 'GET' | 'POST',
  signal?: AbortSignal,
): Promise<string | undefined> {
  const response = await fetch(endpoint, { method, cache: 'no-store', credentials: 'same-origin', signal });
  if (response.status === 401) {
    throw new SessionExpiredError();
  }
  // Non-JSON (e.g. an HTML sign-in page after a redirect) is an error, so the stale token is kept and retried.
  const body: Partial<RefreshAccessTokenActionResult> | null = await response.json().catch(() => null);
  if (!response.ok || !body || body.error) {
    throw new Error(body?.error ?? `Failed to fetch access token (${response.status})`);
  }
  return body.accessToken;
}

interface TokenState {
  token: string | undefined;
  loading: boolean;
  error: Error | null;
}

const TOKEN_EXPIRY_BUFFER_SECONDS = 60;
const MIN_REFRESH_DELAY_SECONDS = 15;
const MAX_REFRESH_DELAY_SECONDS = 24 * 60 * 60;
const RETRY_DELAY_SECONDS = 300; // 5 minutes for retry on error
const jwtCookieName = 'workos-access-token';

export class TokenStore {
  private state: TokenState;
  private serverSnapshot: TokenState;

  constructor() {
    // Initialize state with token from cookie if available
    const initialToken = typeof window !== 'undefined' ? this.getInitialTokenFromCookie() : undefined;
    this.state = {
      token: initialToken,
      loading: false,
      error: null,
    };

    // Server snapshot should match initial state for hydration
    this.serverSnapshot = {
      token: undefined,
      loading: false,
      error: null,
    };

    if (initialToken) {
      // Mark as consumed if we found a token. Refresh scheduling is deferred
      // to the first subscriber: the store is constructed at module-evaluation
      // time, before hydration, and a refresh timer that fires before Next.js
      // initializes its router action queue makes the Server Action throw
      // inside React's startTransition without ever settling the action
      // promise — wedging refreshPromise for the rest of the page lifetime.
      this.fastCookieConsumed = true;
    }
  }

  private listeners = new Set<() => void>();
  private refreshPromise: Promise<string | undefined> | null = null;
  private authAction?: Promise<unknown>;
  private wakeCheck?: Promise<string | undefined>;
  private sessionGeneration = 0;
  private sessionBinding: { userId?: string; sessionId?: string } | undefined;
  private pendingPosts = new Set<{
    userId?: string;
    sessionId?: string;
    endpoint: string;
    controller: AbortController;
    result: Promise<string | undefined>;
  }>();
  private sessionExpired = false;
  private sessionRecoveryAt: number | undefined;
  private recoveryListeners = new Set<() => void>();
  private refreshTimeout: ReturnType<typeof setTimeout> | undefined;
  private fastCookieConsumed = false;
  private accessTokenEndpoint: string | undefined;

  setAccessTokenEndpoint(endpoint: string | undefined) {
    if (this.accessTokenEndpoint !== endpoint) this.detachEndpoint();
    this.accessTokenEndpoint = endpoint;
    // An explicit fallback to Server Actions isn't a temporary unmount.
    if (!endpoint && this.sessionExpired) this.clearToken();
  }

  detachEndpoint() {
    if (!this.accessTokenEndpoint) return;
    this.accessTokenEndpoint = undefined;
    this.detachRequests();
    if (this.state.loading) this.setState({ loading: false });
  }

  hasEndpointSubscriber() {
    return Boolean(this.accessTokenEndpoint && this.sessionBinding?.userId && this.listeners.size);
  }

  bindSession(userId?: string, sessionId?: string) {
    // Compare with the identity at POST time, even across a temporary unbind.
    // Cancelling a same-session rotation could lose its replacement cookie.
    for (const post of this.pendingPosts) {
      const differentUser = userId && post.userId && userId !== post.userId;
      const differentSession = sessionId && post.sessionId && sessionId !== post.sessionId;
      if (differentUser || differentSession) post.controller.abort();
    }

    const previous = this.sessionBinding;
    this.sessionBinding = { userId, sessionId };
    if (previous && (previous.userId !== userId || previous.sessionId !== sessionId)) this.clearToken();
  }

  isSessionExpired = () => this.sessionExpired;

  getSessionRecoveryAt = () => this.sessionRecoveryAt;

  subscribeSessionRecovery = (listener: () => void) => {
    this.recoveryListeners.add(listener);
    return () => {
      this.recoveryListeners.delete(listener);
    };
  };

  consumeSessionRecovery() {
    if (this.sessionRecoveryAt === undefined || this.sessionRecoveryAt > Date.now()) return false;
    this.setSessionRecoveryAt(undefined);
    return true;
  }

  private setSessionRecoveryAt(at: number | undefined) {
    if (at === this.sessionRecoveryAt) return;
    this.sessionRecoveryAt = at;
    this.recoveryListeners.forEach((listener) => listener());
  }

  private assertMatchingSession(token: string | undefined) {
    if (!token) return;
    let payload;
    try {
      payload = decodeJwt(token).payload;
    } catch {
      return; // Opaque tokens have no client-readable session identity.
    }

    const previous = this.parseToken(this.state.token)?.payload;
    const sessionId = this.sessionBinding?.sessionId ?? previous?.sid;
    const userId = this.sessionBinding?.userId ?? previous?.sub;
    const differentSession = sessionId && payload?.sid && payload.sid !== sessionId;
    const differentUser = userId && payload?.sub && payload.sub !== userId;
    if (differentSession || differentUser) throw new SessionExpiredError();
  }

  private async fetchAccessToken(): Promise<string | undefined> {
    if (!this.accessTokenEndpoint) return getAccessTokenAction();
    const token = await requestAccessTokenEndpoint(this.accessTokenEndpoint, 'GET');
    this.assertMatchingSession(token);
    return token;
  }

  // The endpoint and provider Server Actions exchange the same single-use grant.
  async runAuthAction<T extends { sessionId?: string } | undefined>(action: () => Promise<T>): Promise<T> {
    if (!this.accessTokenEndpoint) return action();

    this.wakeCheck = undefined;
    const generation = this.sessionGeneration;
    const previous = this.authAction ?? this.refreshPromise;
    const run = async () => {
      if (previous) await previous.catch(() => {});
      // A remount may have detached the store read while its HTTP exchange continues.
      if (this.pendingPosts.size) await Promise.allSettled([...this.pendingPosts].map((post) => post.result));
      if (generation !== this.sessionGeneration) throw new Error('Session changed before the action started');
      return action();
    };

    const pending = run();
    this.authAction = pending;
    let result: T;
    try {
      result = await pending;
    } finally {
      if (this.authAction === pending) this.authAction = undefined;
    }

    if (generation === this.sessionGeneration && !this.authAction) {
      if (!result?.sessionId || result.sessionId !== this.sessionBinding?.sessionId) {
        this.clearToken();
      } else {
        // Actions omit the token. Let waiting readers share a GET for the updated claims.
        const inUse = this.listeners.size > 0 || this.state.token !== undefined;
        this.clearRefreshTimer();
        this.clearCachedToken();
        if (inUse) await this.getAccessTokenSilently().catch(() => {}); // Token errors stay in the store.
      }
    }
    return result;
  }

  private postAccessToken(endpoint: string) {
    // Remounts detach store updates, but the browser may still be waiting for Set-Cookie.
    const { userId, sessionId } = this.sessionBinding ?? {};
    for (const post of this.pendingPosts) {
      if (
        sessionId &&
        post.sessionId === sessionId &&
        post.userId === userId &&
        post.endpoint === endpoint &&
        !post.controller.signal.aborted
      ) {
        return post.result;
      }
    }

    const controller = new AbortController();
    const result = requestAccessTokenEndpoint(endpoint, 'POST', controller.signal);
    const post = { userId, sessionId, endpoint, controller, result };
    this.pendingPosts.add(post);
    return result.finally(() => {
      this.pendingPosts.delete(post);
    });
  }

  private async fetchRefreshedAccessToken(): Promise<string | undefined> {
    const endpoint = this.accessTokenEndpoint;
    if (!endpoint) return unwrapRefreshResult(await refreshAccessTokenAction());

    const generation = this.sessionGeneration;
    const previousToken = this.state.token;
    const hadSession = Boolean(previousToken || this.sessionBinding?.userId);
    let refreshed: string | undefined;
    try {
      refreshed = await this.postAccessToken(endpoint);
    } catch (error) {
      if (!(error instanceof SessionExpiredError) || generation !== this.sessionGeneration) throw error;

      // A separate request can see a session cookie another tab rotated during the POST.
      // Let recheck failures propagate: an outage can't confirm the session expired.
      const token = await this.fetchAccessToken();
      if (!token) throw error;
      const current = this.parseToken(token);
      // A matching session alone doesn't prove that another tab rotated the token.
      if (previousToken && token !== previousToken && current && !current.isExpiring) return token;

      const rejected = previousToken ? this.parseToken(previousToken) : current;
      throw new SessionExpiredError(rejected ? rejected.expiresAt * 1000 : undefined);
    }
    this.assertMatchingSession(refreshed);
    if (!refreshed && hadSession) throw new SessionExpiredError();
    return refreshed;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);

    // Unsubscribing the last listener clears the refresh timer, so restore it
    // whenever the store goes from zero to one subscribers. Subscribers attach
    // from effects, which run after hydration, so a timer scheduled here can
    // never dispatch a Server Action before the router is ready.
    if (this.listeners.size === 1 && !this.refreshTimeout) {
      const tokenData = this.parseToken(this.state.token);
      if (tokenData) {
        // An initially expiring token must not wait for the refresh retry floor.
        this.scheduleRefresh(tokenData.timeUntilExpiry, 0);
      }
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.clearRefreshTimer();
    };
  };

  getSnapshot = () => this.state;

  getServerSnapshot = () => this.serverSnapshot;

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  private setState(updates: Partial<TokenState>) {
    this.state = { ...this.state, ...updates };
    this.notify();
  }

  private clearRefreshTimer() {
    clearTimeout(this.refreshTimeout);
    this.refreshTimeout = undefined;
  }

  private scheduleRefresh(timeUntilExpiry?: number, minimumDelaySeconds = MIN_REFRESH_DELAY_SECONDS) {
    this.clearRefreshTimer();
    if (this.sessionExpired) return;

    const delay =
      typeof timeUntilExpiry === 'undefined'
        ? RETRY_DELAY_SECONDS * 1000
        : this.getRefreshDelay(timeUntilExpiry, minimumDelaySeconds);

    this.refreshTimeout = setTimeout(
      /* istanbul ignore next */ () => {
        this.refreshTimeout = undefined;
        void this.getAccessTokenSilently().catch(/* istanbul ignore next */ () => {});
      },
      delay,
    );
  }

  private getRefreshDelay(timeUntilExpiry: number, minimumDelaySeconds: number) {
    // Match parseToken's short-token buffer; never spin on an unchanged token.
    const bufferSeconds = this.parseToken(this.state.token)?.bufferSeconds ?? TOKEN_EXPIRY_BUFFER_SECONDS;
    const idealDelay = (timeUntilExpiry - bufferSeconds) * 1000;
    return Math.min(Math.max(idealDelay, minimumDelaySeconds * 1000), MAX_REFRESH_DELAY_SECONDS * 1000);
  }

  private deleteCookie() {
    const isSecure = window.location.protocol === 'https:';

    // Build deletion string to match EXACTLY what the server sets
    // Server sets: Path=/, SameSite=Lax, and Secure (if HTTPS)
    // NO Domain attribute is set by server, so we don't set it either
    const deletionString = isSecure
      ? `${jwtCookieName}=; SameSite=Lax; Max-Age=0; Secure`
      : `${jwtCookieName}=; SameSite=Lax; Max-Age=0`;

    document.cookie = deletionString;

    // The cookie might still appear in document.cookie even after deletion
    // due to browser caching, but it should be expired and not sent to server
  }

  private getInitialTokenFromCookie(): string | undefined {
    if (typeof document === 'undefined' || typeof document.cookie === 'undefined') {
      return;
    }

    // Parse cookies without regex
    const cookies = document.cookie.split(';').reduce(
      (acc, cookie) => {
        const [name, ...valueParts] = cookie.trim().split('=');
        if (name && valueParts.length > 0) {
          const value = valueParts.join('='); // Handle values that contain '='
          acc[name.trim()] = decodeURIComponent(value);
        }
        return acc;
      },
      {} as Record<string, string>,
    );

    const token = cookies[jwtCookieName];
    if (!token) {
      return;
    }

    // Delete the cookie immediately after reading it
    this.deleteCookie();

    return token;
  }

  private consumeFastCookie(): string | undefined {
    // Only try to consume once per page load
    if (this.fastCookieConsumed) {
      return;
    }

    if (typeof document === 'undefined' || typeof document.cookie === 'undefined') {
      return;
    }

    // Parse cookies without regex
    const cookies = document.cookie.split(';').reduce(
      (acc, cookie) => {
        const [name, ...valueParts] = cookie.trim().split('=');
        if (name && valueParts.length > 0) {
          const value = valueParts.join('='); // Handle values that contain '='
          acc[name.trim()] = decodeURIComponent(value);
        }
        return acc;
      },
      {} as Record<string, string>,
    );

    const newToken = cookies[jwtCookieName];
    if (!newToken) {
      // Mark as consumed even if not found, to avoid repeated checks
      this.fastCookieConsumed = true;
      return;
    }

    // Mark as consumed BEFORE deleting to prevent race conditions
    this.fastCookieConsumed = true;

    // Delete the cookie using protocol-aware deletion
    this.deleteCookie();

    if (newToken !== this.state.token) {
      return newToken;
    }
  }

  parseToken(token: string | undefined) {
    if (!token) return null;

    try {
      const { payload } = decodeJwt(token);
      const now = Math.floor(Date.now() / 1000);

      if (typeof payload.exp !== 'number') {
        return null;
      }

      const timeUntilExpiry = payload.exp - now;

      // For short-lived tokens (< 5 minutes), use a 30-second buffer
      // This prevents constant refreshing when tokens only last 60 seconds
      let bufferSeconds = TOKEN_EXPIRY_BUFFER_SECONDS;
      const totalTokenLifetime = payload.exp - (payload.iat || now);

      if (totalTokenLifetime <= 300) {
        // Token lifetime is 5 minutes or less - use 30 second buffer
        bufferSeconds = 30;
      }

      const isExpiring = payload.exp <= now + bufferSeconds;

      return {
        payload,
        expiresAt: payload.exp,
        isExpiring,
        timeUntilExpiry,
        bufferSeconds,
      };
    } catch {
      return null;
    }
  }

  isRefreshing(): boolean {
    return this.refreshPromise !== null;
  }

  clearToken() {
    this.detachRequests();
    this.clearCachedToken();
  }

  private clearCachedToken() {
    this.sessionExpired = false;
    this.setSessionRecoveryAt(undefined);
    this.setState({ token: undefined, error: null, loading: false });
  }

  private detachRequests() {
    this.sessionGeneration++;
    this.refreshPromise = null;
    this.wakeCheck = undefined;
    this.clearRefreshTimer();
  }

  private expireSession(error: SessionExpiredError) {
    const needsRecovery = !this.sessionExpired;
    this.sessionExpired = true;
    this.clearRefreshTimer();
    this.setState({ token: undefined, loading: false, error });
    if (needsRecovery && this.sessionExpired) this.setSessionRecoveryAt(error.recoverAt);
  }

  async checkSessionOnWake() {
    if (this.sessionExpired || this.refreshPromise || this.authAction) return;
    if (!this.accessTokenEndpoint || !this.state.token || this.parseToken(this.state.token)?.isExpiring) {
      await this.getAccessTokenSilently();
      return;
    }

    // A cached token can't tell us whether another tab signed out. Don't let a
    // read-only check satisfy a concurrent manual refresh or replace its result.
    if (this.wakeCheck) return;
    const check = this.fetchAccessToken();
    this.wakeCheck = check;
    try {
      const token = await check;
      if (this.wakeCheck !== check || token === this.state.token) return;
      if (!token) {
        // The server may see an expired JWT before our clock does. Try the refresh grant first.
        await this.refreshTokenSilently();
        return;
      }
      const current = this.parseToken(token);
      if (!current || current.timeUntilExpiry <= 0) return;
      const issuedAt = current.payload.iat;
      const previousIssuedAt = this.parseToken(this.state.token)?.payload.iat;
      if (issuedAt !== undefined && previousIssuedAt !== undefined && issuedAt < previousIssuedAt) return;

      this.setState({ token, error: null });
      if (this.wakeCheck === check) this.scheduleRefresh(current.timeUntilExpiry);
    } catch (error) {
      // Transient failures leave the existing token and refresh schedule alone.
      if (this.wakeCheck === check && error instanceof SessionExpiredError) this.expireSession(error);
    } finally {
      if (this.wakeCheck === check) this.wakeCheck = undefined;
    }
  }

  async getAccessToken(): Promise<string | undefined> {
    if (this.sessionExpired) return undefined;
    const fastToken = this.consumeFastCookie();

    if (fastToken) {
      this.setState({ token: fastToken, loading: false, error: null });
      const tokenData = this.parseToken(fastToken);
      if (tokenData?.isExpiring) return this.refreshTokenSilently();
      if (tokenData) this.scheduleRefresh(tokenData.timeUntilExpiry);
      return fastToken;
    }

    const tokenData = this.parseToken(this.state.token);

    // If we have a valid JWT that's not expiring, return it
    if (tokenData && !tokenData.isExpiring) {
      return this.state.token;
    }

    // If we have an opaque token (can't parse as JWT), return it as-is
    if (this.state.token && !tokenData) {
      return this.state.token;
    }

    // Otherwise refresh (no token or expiring JWT)
    return this.refreshTokenSilently();
  }

  async getAccessTokenSilently(): Promise<string | undefined> {
    if (this.sessionExpired) return undefined;
    const fastToken = this.consumeFastCookie();

    if (fastToken) {
      this.setState({ token: fastToken, loading: false, error: null });

      // Schedule refresh based on token expiry
      const tokenData = this.parseToken(fastToken);
      if (tokenData?.isExpiring) return this.refreshTokenSilently();
      if (tokenData) {
        this.scheduleRefresh(tokenData.timeUntilExpiry);
      }

      return fastToken;
    }

    const tokenData = this.parseToken(this.state.token);

    // If we have a valid JWT that's not expiring, return it
    if (tokenData && !tokenData.isExpiring) {
      // Re-arm if an early/clamped timer checked a still-fresh token.
      if (!this.refreshTimeout) this.scheduleRefresh(tokenData.timeUntilExpiry);
      return this.state.token;
    }

    // If we have an opaque token (can't parse as JWT), return it as-is
    if (this.state.token && !tokenData) {
      // Opaque token - return cached token without server call
      return this.state.token;
    }

    // Otherwise refresh (no token or expiring JWT)
    return this.refreshTokenSilently();
  }

  async refreshToken(): Promise<string | undefined> {
    return this._refreshToken(false);
  }

  private async refreshTokenSilently(): Promise<string | undefined> {
    return this._refreshToken(true);
  }

  private async _refreshToken(silent: boolean): Promise<string | undefined> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }
    if (this.authAction) {
      const generation = this.sessionGeneration;
      await this.authAction.catch(() => {}); // The caller handles its own action error.
      if (generation !== this.sessionGeneration) return undefined;
      return this._refreshToken(silent);
    }

    this.wakeCheck = undefined;
    const previousToken = this.state.token;
    const generation = this.sessionGeneration;
    const isCurrentSession = () => generation === this.sessionGeneration;

    // Only set loading for user-initiated refreshes, not background refreshes
    if (!silent) {
      this.setState({ loading: true, error: null });
    } else {
      // Clear error for silent refreshes but don't set loading
      this.setState({ error: null });
    }

    if (!isCurrentSession()) return undefined;

    this.refreshPromise = (async () => {
      try {
        // For manual refresh, always call refreshAccessTokenAction
        // For silent refresh, try to get existing first, then refresh if needed
        let token: string | undefined;

        if (!silent) {
          // Manual refresh - always force refresh
          token = await this.fetchRefreshedAccessToken();
        } else {
          // Silent refresh - only fetch from server if we don't have a local token
          if (!previousToken) {
            // No local token, need to check server
            token = await this.fetchAccessToken();
            if (!isCurrentSession()) return undefined;
            const tokenData = this.parseToken(token);

            // Set the token even if it's expiring, to preserve it in case refresh fails
            if (token && token !== previousToken) {
              this.setState({
                token,
                loading: false,
                error: null,
              });
            }

            // If the token from server is expiring, refresh it
            if (!isCurrentSession()) return undefined;
            if (!token || (tokenData && tokenData.isExpiring)) {
              const refreshedToken = await this.fetchRefreshedAccessToken();
              if (refreshedToken) {
                token = refreshedToken;
              }
            }
          } else {
            // We have a local token that needs refreshing (already checked by getAccessTokenSilently)
            token = await this.fetchRefreshedAccessToken();
          }
        }

        if (!isCurrentSession()) return undefined;
        if (token && this.sessionExpired) {
          this.sessionExpired = false;
          this.setSessionRecoveryAt(undefined);
        }

        // Only update state if token actually changed or if loading was true
        if (token !== previousToken || !silent) {
          this.setState({
            token,
            loading: false,
            error: null,
          });
        }

        if (!isCurrentSession()) return undefined;
        const tokenData = this.parseToken(token);
        if (tokenData) {
          this.scheduleRefresh(tokenData.timeUntilExpiry);
        }
        // If token is opaque (not a JWT), we don't schedule automatic refreshes

        return token;
      } catch (error) {
        if (!isCurrentSession()) return undefined;
        if (error instanceof SessionExpiredError) {
          this.expireSession(error);
        } else {
          this.setState({ loading: false, error: error instanceof Error ? error : new Error(String(error)) });
          if (isCurrentSession()) this.scheduleRefresh();
        }

        throw error;
      } finally {
        if (isCurrentSession()) this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  reset() {
    this.listeners.clear();
    this.clearToken();
    this.fastCookieConsumed = false;
    this.accessTokenEndpoint = undefined;
    this.authAction = undefined;
    this.pendingPosts.clear();
    this.sessionBinding = undefined;
    this.recoveryListeners.clear();
  }
}

export const tokenStore = new TokenStore();
