import { headers } from 'next/headers';
import { NextRequest } from 'next/server';
import type { AuthkitOptions } from './interfaces.js';
import { TokenRefreshError } from './errors.js';
import { SESSION_UNAVAILABLE_HEADER } from './middleware-helpers.js';
import { refreshSession, withAuth } from './session.js';

const noStore = { 'Cache-Control': 'no-store' };

export type AccessTokenRouteOptions = Pick<AuthkitOptions, 'onSessionRefreshSuccess' | 'onSessionRefreshError'>;

async function reportRefreshError(
  callback: AccessTokenRouteOptions['onSessionRefreshError'],
  request: Request,
  error: unknown,
  isTransient: boolean,
) {
  if (callback) {
    try {
      const nextRequest = request instanceof NextRequest ? request : new NextRequest(request);
      await callback({ error, request: nextRequest, isTransient });
      return;
    } catch {
      // Fall back to safe metadata if the application's logger fails.
    }
  }
  console.warn('Failed to refresh access token', { name: error instanceof Error ? error.name : 'Error', isTransient });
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
 * Cover the route with the AuthKit proxy and pass its path to `AuthKitProvider`
 * as `accessTokenEndpoint`. Use `skipSessionRefresh` to avoid a second exchange.
 *
 * ```ts
 * // app/api/auth/access-token/route.ts
 * export const { GET, POST } = handleAccessToken();
 * ```
 */
export function handleAccessToken({ onSessionRefreshSuccess, onSessionRefreshError }: AccessTokenRouteOptions = {}): {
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
    POST: async (request) => {
      if (!isSameOrigin(request)) {
        return Response.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
      }

      let session;
      try {
        session = await refreshSession();
      } catch (error) {
        const isTransient = !(error instanceof TokenRefreshError) || error.isTransient;
        await reportRefreshError(onSessionRefreshError, request, error, isTransient);
        if (!isTransient) {
          return Response.json({ error: 'Session expired' }, { status: 401, headers: noStore });
        }

        return Response.json(
          { accessToken: undefined, error: 'Failed to refresh access token' },
          { status: 500, headers: noStore },
        );
      }

      const { accessToken, user, impersonator, organizationId } = session;
      if (user && onSessionRefreshSuccess) {
        try {
          await onSessionRefreshSuccess({ accessToken, user, impersonator, organizationId });
        } catch {
          // The cookie has already rotated. Don't report a successful refresh as a failure.
          console.warn('Failed to report session refresh success');
        }
      }
      return Response.json({ accessToken }, { headers: noStore });
    },
  };
}
