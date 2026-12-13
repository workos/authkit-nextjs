import { TokenRefreshError } from './errors.js';
import { refreshSession, withAuth } from './session.js';

const noStore = { 'Cache-Control': 'no-store' };

function isSameOrigin(request: Request): boolean {
  const { headers } = request;
  const fetchSite = headers.get('Sec-Fetch-Site');
  if (fetchSite !== null) {
    const site = fetchSite.toLowerCase();
    return site === 'same-origin' || site === 'none';
  }

  const origin = headers.get('Origin');
  if (origin === null) {
    // Non-browser clients and older browsers may send neither header; cross-site browser POSTs send at least one.
    return true;
  }

  const host = (headers.get('x-forwarded-host') || headers.get('host') || new URL(request.url).host)
    .split(',')[0]
    .trim();
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Route handlers that let `useAccessToken` get and refresh the access token
 * with `fetch` instead of a Server Action. A Server Action that sets a cookie
 * makes Next.js re-render the page and clear the client router cache; a Route
 * Handler doesn't.
 *
 * Mount them in a route covered by the AuthKit proxy/middleware and pass its
 * path to `AuthKitProvider` as `accessTokenEndpoint`:
 *
 * ```ts
 * // app/api/auth/access-token/route.ts
 * export const { GET, POST } = handleAccessToken();
 * ```
 */
export function handleAccessToken(): { GET: () => Promise<Response>; POST: (request: Request) => Promise<Response> } {
  return {
    // Same as getAccessTokenAction.
    GET: async () => {
      const { accessToken } = await withAuth();
      return Response.json({ accessToken }, { headers: noStore });
    },
    // Same as refreshAccessTokenAction.
    POST: async (request) => {
      if (!isSameOrigin(request)) {
        return Response.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
      }

      try {
        const { accessToken } = await refreshSession();
        return Response.json({ accessToken }, { headers: noStore });
      } catch (error) {
        if (error instanceof TokenRefreshError && !error.isTransient) {
          return Response.json({ error: 'Session expired' }, { status: 401, headers: noStore });
        }

        console.warn('Failed to refresh access token:', error instanceof Error ? error.message : String(error));
        return Response.json(
          { accessToken: undefined, error: 'Failed to refresh access token' },
          { status: 500, headers: noStore },
        );
      }
    },
  };
}
