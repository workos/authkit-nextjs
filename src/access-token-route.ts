import { headers } from 'next/headers';
import { TokenRefreshError } from './errors.js';
import { SESSION_UNAVAILABLE_HEADER } from './middleware-helpers.js';
import { refreshSession, withAuth } from './session.js';

const noStore = { 'Cache-Control': 'no-store' };

type AccessTokenRouteOptions = {
  onRefreshError?: (error: unknown) => void | Promise<void>;
};

async function reportRefreshError(error: unknown, onRefreshError: AccessTokenRouteOptions['onRefreshError']) {
  if (onRefreshError) {
    try {
      await onRefreshError(error);
      return;
    } catch {
      // A logger failure must not change or disclose details in the response.
    }
  }
  console.warn('Failed to refresh access token');
}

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
 * Cover the route with `authkit(request, { skipSessionRefresh: true })` for
 * both methods and pass its path to `AuthKitProvider` as `accessTokenEndpoint`:
 *
 * ```ts
 * // app/api/auth/access-token/route.ts
 * export const { GET, POST } = handleAccessToken();
 * ```
 */
export function handleAccessToken({ onRefreshError }: AccessTokenRouteOptions = {}): {
  GET: () => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
} {
  return {
    GET: async () => {
      if ((await headers()).get(SESSION_UNAVAILABLE_HEADER) === 'true') {
        return Response.json({ error: 'Session verification unavailable' }, { status: 503, headers: noStore });
      }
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
        await reportRefreshError(error, onRefreshError);
        if (error instanceof TokenRefreshError && !error.isTransient) {
          return Response.json({ error: 'Session expired' }, { status: 401, headers: noStore });
        }

        return Response.json(
          { accessToken: undefined, error: 'Failed to refresh access token' },
          { status: 500, headers: noStore },
        );
      }
    },
  };
}
