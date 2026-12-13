import { handleAccessToken } from './access-token-route.js';
import { TokenRefreshError } from './errors.js';
import { refreshSession, withAuth } from './session.js';

vi.mock('./session.js', () => ({
  withAuth: vi.fn(),
  refreshSession: vi.fn(),
}));

describe('handleAccessToken', () => {
  const { GET, POST } = handleAccessToken();
  const endpoint = 'http://localhost:3000/api/auth/access-token';

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(refreshSession).mockResolvedValue({ user: null, accessToken: 'fake-access-token' } as never);
  });

  it('GET returns the current access token without refreshing', async () => {
    vi.mocked(withAuth).mockResolvedValue({ user: null, accessToken: 'current' } as never);

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ accessToken: 'current' });
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it('POST refreshes the session and returns the new access token', async () => {
    const request = new Request(endpoint, { method: 'POST', headers: { Origin: 'http://localhost:3000' } });

    const response = await POST(request);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ accessToken: 'fake-access-token' });
  });

  it('POST accepts a same-origin request', async () => {
    const request = new Request(endpoint, { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin' } });

    const response = await POST(request);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ accessToken: 'fake-access-token' });
    expect(refreshSession).toHaveBeenCalledOnce();
  });

  it('POST rejects a cross-site Sec-Fetch-Site with 403', async () => {
    const request = new Request(endpoint, { method: 'POST', headers: { 'Sec-Fetch-Site': 'cross-site' } });

    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Forbidden' });
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it('POST rejects a mismatched Origin with 403', async () => {
    const request = new Request(endpoint, { method: 'POST', headers: { Origin: 'https://evil.example' } });

    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Forbidden' });
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it('POST accepts a request with neither Sec-Fetch-Site nor Origin', async () => {
    const request = new Request(endpoint, { method: 'POST' });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(refreshSession).toHaveBeenCalledOnce();
  });

  it('POST accepts an Origin matching the forwarded host behind a proxy', async () => {
    const request = new Request('http://web:3000/api/auth/access-token', {
      method: 'POST',
      headers: { Origin: 'https://app.example.com', 'x-forwarded-host': 'app.example.com' },
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(refreshSession).toHaveBeenCalledOnce();
  });

  it('POST returns 401 when the refresh grant is rejected', async () => {
    vi.mocked(refreshSession).mockRejectedValue(new TokenRefreshError('invalid_grant: secret detail'));

    const response = await POST(new Request(endpoint, { method: 'POST' }));

    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Session expired' });
  });

  it('POST returns 500 when the refresh fails transiently', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(refreshSession).mockRejectedValue(
      new TokenRefreshError('outage detail', undefined, { isTransient: true }),
    );

    const response = await POST(new Request(endpoint, { method: 'POST' }));

    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Failed to refresh access token' });
  });

  it('POST does not include upstream error details in its default warning or response', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sentinel = 'upstream-sensitive-sentinel';
    vi.mocked(refreshSession).mockRejectedValue(new Error(sentinel));
    const request = new Request(endpoint, { method: 'POST', headers: { 'Sec-Fetch-Site': 'none' } });

    const response = await POST(request);

    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'Failed to refresh access token' });
    expect(warn).toHaveBeenCalledExactlyOnceWith('Failed to refresh access token');
  });

  it.each([false, true])('uses the default warning only if onRefreshError fails (%s)', async (callbackFails) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = new TokenRefreshError('upstream-sensitive-sentinel');
    const onRefreshError = vi.fn(async () => {
      if (callbackFails) throw new Error('logger-sensitive-sentinel');
    });
    const { POST } = handleAccessToken({ onRefreshError });
    vi.mocked(refreshSession).mockRejectedValue(error);

    const response = await POST(new Request(endpoint, { method: 'POST' }));

    expect(onRefreshError).toHaveBeenCalledExactlyOnceWith(error);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Session expired' });
    if (callbackFails) expect(warn).toHaveBeenCalledExactlyOnceWith('Failed to refresh access token');
    else expect(warn).not.toHaveBeenCalled();
  });
});
