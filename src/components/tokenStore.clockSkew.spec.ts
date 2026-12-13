import type { Mock } from 'vitest';
import { TokenStore } from './tokenStore.js';
import { getAccessTokenAction, refreshAccessTokenAction } from '../actions.js';

vi.mock('../actions.js', () => ({
  getAccessTokenAction: vi.fn(),
  refreshAccessTokenAction: vi.fn(),
}));

const mockGetAccessTokenAction = getAccessTokenAction as Mock;
const mockRefreshAccessTokenAction = refreshAccessTokenAction as Mock;

function b64url(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function jwt(claims: Record<string, unknown>) {
  return `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ sub: 'user_123', sid: 'session_123', ...claims })}.sig`;
}

// Real time is CLIENT_NOW + skew; the browser clock reads CLIENT_NOW.
const CLIENT_NOW = 1_700_000_000;
const TOKEN_LIFETIME = 300; // default AuthKit access tokens are ~5 minutes

describe('tokenStore clock skew (#470)', () => {
  let store: TokenStore;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(CLIENT_NOW * 1000);
    vi.resetAllMocks();
    store = new TokenStore();
  });

  afterEach(() => {
    store.reset();
    vi.clearAllTimers();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('client clock behind the server', () => {
    const SKEW = 600; // 10 minutes behind
    const serverNow = CLIENT_NOW + SKEW;

    it('treats a freshly minted token as expiring by server time, not by the skewed local clock', async () => {
      const first = jwt({ iat: serverNow, exp: serverNow + TOKEN_LIFETIME });
      const second = jwt({
        iat: serverNow + 280,
        exp: serverNow + 280 + TOKEN_LIFETIME,
      });
      mockRefreshAccessTokenAction.mockResolvedValueOnce({
        accessToken: first,
      });
      await store.refreshToken();
      // Isolate the expiry check in getAccessToken() from the proactive refresh timer.
      vi.clearAllTimers();

      // 280s later the token is within the 30s buffer of its real expiry.
      // The local clock thinks it still has 620s left.
      await vi.advanceTimersByTimeAsync(280 * 1000);
      mockRefreshAccessTokenAction.mockResolvedValueOnce({
        accessToken: second,
      });

      await expect(store.getAccessToken()).resolves.toBe(second);
      expect(mockRefreshAccessTokenAction).toHaveBeenCalledTimes(2);
    });

    it('schedules the proactive refresh from server time', async () => {
      const first = jwt({ iat: serverNow, exp: serverNow + TOKEN_LIFETIME });
      mockRefreshAccessTokenAction.mockResolvedValue({ accessToken: first });
      await store.refreshToken();
      expect(mockRefreshAccessTokenAction).toHaveBeenCalledTimes(1);

      // Refresh should fire TOKEN_LIFETIME - 30s after mint (real time), not SKEW seconds late.
      await vi.advanceTimersByTimeAsync((TOKEN_LIFETIME - 30) * 1000 + 1);
      expect(mockRefreshAccessTokenAction).toHaveBeenCalledTimes(2);
    });

    it('catches a behind clock from any token, even one it did not just mint (iat in the local future)', async () => {
      const existing = jwt({ iat: serverNow, exp: serverNow + TOKEN_LIFETIME });
      const refreshed = jwt({
        iat: serverNow + 280,
        exp: serverNow + 280 + TOKEN_LIFETIME,
      });
      mockGetAccessTokenAction.mockResolvedValueOnce(existing);
      await store.getAccessTokenSilently();
      expect(mockRefreshAccessTokenAction).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(280 * 1000);
      mockRefreshAccessTokenAction.mockResolvedValueOnce({
        accessToken: refreshed,
      });
      await expect(store.getAccessToken()).resolves.toBe(refreshed);
    });
  });

  it('never reads an old token as "the client clock is ahead" (estimate only moves forward)', async () => {
    const old = jwt({ iat: CLIENT_NOW - 200, exp: CLIENT_NOW + 100 });
    mockGetAccessTokenAction.mockResolvedValueOnce(old);
    await expect(store.getAccessTokenSilently()).resolves.toBe(old);
    expect(store.parseToken(old)?.timeUntilExpiry).toBe(100);
  });

  it('learns the skew from the page-load cookie token', () => {
    const SKEW = 600;
    const cookieToken = jwt({
      iat: CLIENT_NOW + SKEW,
      exp: CLIENT_NOW + SKEW + TOKEN_LIFETIME,
    });
    vi.stubGlobal('window', { location: { protocol: 'https:' } });
    vi.stubGlobal('document', { cookie: `workos-access-token=${cookieToken}` });
    try {
      const fromCookie = new TokenStore();
      expect(fromCookie.parseToken(cookieToken)?.timeUntilExpiry).toBe(TOKEN_LIFETIME);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('drops the correction once the device clock is fixed (no refresh storm after an NTP sync)', async () => {
    const SKEW = 600;
    const first = jwt({ iat: CLIENT_NOW + SKEW, exp: CLIENT_NOW + SKEW + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: first });
    await store.refreshToken();

    // The OS fixes the wall clock: it jumps forward by SKEW while no real time passes.
    vi.setSystemTime((CLIENT_NOW + SKEW) * 1000);
    const fresh = jwt({ iat: CLIENT_NOW + SKEW + 1, exp: CLIENT_NOW + SKEW + 1 + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: fresh });
    await store.refreshToken();

    expect(store.parseToken(fresh)?.timeUntilExpiry).toBe(TOKEN_LIFETIME);
    await expect(store.getAccessToken()).resolves.toBe(fresh);
    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(mockRefreshAccessTokenAction).toHaveBeenCalledTimes(2);
  });

  it('keeps the correction across device sleep, when the monotonic clock pauses', async () => {
    // performance.now() pauses while the device sleeps.
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const SKEW = 600;
    const first = jwt({ iat: CLIENT_NOW + SKEW, exp: CLIENT_NOW + SKEW + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: first });
    await store.refreshToken();
    vi.clearAllTimers();

    // Sleep for 6 minutes: the wall clock advances, performance.now() does not.
    vi.setSystemTime((CLIENT_NOW + 360) * 1000);

    // By server time the token expired 60s ago; it must not be served.
    expect(store.parseToken(first)?.isExpiring).toBe(true);
    const second = jwt({ iat: CLIENT_NOW + SKEW + 360, exp: CLIENT_NOW + SKEW + 360 + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: second });
    await expect(store.getAccessToken()).resolves.toBe(second);
  });

  it('keeps the correction when the wall clock moves backward', async () => {
    let mono = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => mono * 1000);
    const SKEW = 600;
    const first = jwt({ iat: CLIENT_NOW + SKEW, exp: CLIENT_NOW + SKEW + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: first });
    await store.refreshToken();
    vi.clearAllTimers();

    // 400s pass, then the wall clock is set back 600s. Server time is now CLIENT_NOW + 1000.
    mono = 400;
    vi.setSystemTime((CLIENT_NOW - 200) * 1000);

    expect(store.parseToken(first)?.isExpiring).toBe(true);
  });

  it('keeps an accurate correction when a later token arrives late', async () => {
    let mono = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => mono * 1000);
    const SKEW = 600;
    const first = jwt({ iat: CLIENT_NOW + SKEW, exp: CLIENT_NOW + SKEW + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: first });
    await store.refreshToken();

    // 200s later a token minted 120s ago arrives (server time is CLIENT_NOW + 800).
    mono = 200;
    vi.setSystemTime((CLIENT_NOW + 200) * 1000);
    const late = jwt({ iat: CLIENT_NOW + 680, exp: CLIENT_NOW + 680 + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: late });
    await store.refreshToken();
    vi.clearAllTimers();

    // 150s on, server time is CLIENT_NOW + 950: within 30s of the late token's expiry.
    mono = 350;
    vi.setSystemTime((CLIENT_NOW + 350) * 1000);
    expect(store.parseToken(late)?.isExpiring).toBe(true);
  });

  it('keeps a learned correction when an older token is seen later', async () => {
    const SKEW = 600;
    const fresh = jwt({ iat: CLIENT_NOW + SKEW, exp: CLIENT_NOW + SKEW + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: fresh });
    await store.refreshToken();

    const older = jwt({ iat: CLIENT_NOW - 200, exp: CLIENT_NOW + 100 });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: older });
    await store.refreshToken();

    expect(store.parseToken(fresh)?.timeUntilExpiry).toBe(TOKEN_LIFETIME);
  });

  it('behaves exactly as before for tokens without iat', async () => {
    const noIat = jwt({ exp: CLIENT_NOW + TOKEN_LIFETIME });
    mockRefreshAccessTokenAction.mockResolvedValueOnce({ accessToken: noIat });
    await store.refreshToken();
    expect(store.parseToken(noIat)?.timeUntilExpiry).toBe(TOKEN_LIFETIME);
  });
});
