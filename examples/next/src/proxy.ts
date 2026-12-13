import { authkit, handleAuthkitProxy } from '@workos-inc/authkit-nextjs';
import type { NextRequest } from 'next/server';

export async function proxy(request: NextRequest) {
  const skipSessionRefresh = request.method === 'POST' && request.nextUrl.pathname === '/api/auth/access-token';
  const { headers } = await authkit(request, { skipSessionRefresh });
  return handleAuthkitProxy(request, headers);
}

// Match against the pages
export const config = {
  matcher: ['/', '/account/:path*', '/api/:path*', '/test-session-error/:path*'],
};
