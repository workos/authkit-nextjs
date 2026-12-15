# AuthKit Next.js Library

The AuthKit library for Next.js provides convenient helpers for authentication and session management using WorkOS & AuthKit with Next.js.

> Note: This library is intended for use with the Next.js App Router.

## Installation

Install the package alongside the WorkOS Node SDK (a peer dependency):

```
pnpm i @workos-inc/authkit-nextjs @workos-inc/node
```

or

```
yarn add @workos-inc/authkit-nextjs @workos-inc/node
```

## Video tutorial

<a href="https://youtu.be/W8TmptLkEvA?feature=shared" target="_blank">
  <img src="https://github.com/user-attachments/assets/08c77835-1140-412a-baa9-a587ab27fc5e" alt="YouTube tutorial: Next.js App Router Authentication with AuthKit" style="display: block; width: 100%; max-width: 720px; height: auto; aspect-ratio: 16/9; object-fit: cover; object-position: center; margin: 1em auto;" onerror="this.onerror=null; this.src='https://i3.ytimg.com/vi/W8TmptLkEvA/maxresdefault.jpg'" />
</a>

## Pre-flight

Make sure the following values are present in your `.env.local` environment variables file. The client ID and API key can be found in the [WorkOS dashboard](https://dashboard.workos.com), and the redirect URI can also be configured there.

```sh
WORKOS_CLIENT_ID="client_..." # retrieved from the WorkOS dashboard
WORKOS_COOKIE_PASSWORD="<your password>" # generate a secure password here
NEXT_PUBLIC_WORKOS_REDIRECT_URI="http://localhost:3000/callback" # configured in the WorkOS dashboard
WORKOS_API_KEY="sk_test_..." # optional: retrieved from the WorkOS dashboard; needed for feature flags, validateApiKey and WorkOS management APIs
```

Without `WORKOS_API_KEY`, AuthKit runs as a PKCE public client. See [Public client (keyless) mode](#public-client-keyless-mode).

`WORKOS_COOKIE_PASSWORD` is the private key used to encrypt the session cookie. It has to be at least 32 characters long. You can use the [1Password generator](https://1password.com/password-generator/) or the `openssl` library to generate a strong password via the command line:

```
openssl rand -base64 24
```

To use the `signOut` method, you'll need to set a default Sign-out URI in your WorkOS dashboard under your application's "Redirects" tab.

### Public client (keyless) mode

If your app only signs users in and shouldn't hold a WorkOS secret key, leave `WORKOS_API_KEY` unset. AuthKit then runs as an OAuth public client and needs only three variables:

```sh
WORKOS_CLIENT_ID="client_..."
WORKOS_COOKIE_PASSWORD="<your password>"
NEXT_PUBLIC_WORKOS_REDIRECT_URI="http://localhost:3000/callback"
```

Every sign-in already uses [PKCE](#pkce-and-csrf-protection): the code verifier stays in an HttpOnly cookie on the browser that started the flow, so only that browser can exchange the authorization code, without a client secret. Session refresh sends the refresh token with your client ID and no secret.

What works without a key: sign-in and sign-up URLs, the callback route (`handleAuth`), the proxy/middleware (including automatic session refresh), `withAuth`, `refreshSession`, `switchToOrganization`, `signOut`, `useAuth` and `useAccessToken`.

What needs a key. These throw `<name> requires a WorkOS API key; set WORKOS_API_KEY. Public-client (keyless) mode supports sign-in only.` before making any request:

- `getFeatureFlagsRuntimeClient()` (the `feature_flags` access token claim still works).
- `validateApiKey()`.
- `getOrganizationAction`, which the `Impersonation` component uses to show the organization name. Without a key the banner still renders, without the organization name, and logs the error to the browser console.

Direct WorkOS management calls through `getWorkOS()`, such as `organizations.*` or `userManagement.getUser`, also need a key. The WorkOS SDK rejects them with an `ApiKeyRequiredException`.

An empty `WORKOS_API_KEY` counts as unset. The WorkOS SDK also reads `process.env.WORKOS_API_KEY` itself, so a non-empty key in the server's environment always wins: to run keyless, make sure the variable is absent from every env source Next.js loads (`.env*` files and the host environment).

Keyless mode works with every `@workos-inc/node` version this package supports as a peer dependency (v9 through v12).

### Optional configuration

Certain environment variables are optional and can be used to debug or configure cookie settings.

| Environment Variable     | Default Value         | Description                                                                                                                         |
| ------------------------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `WORKOS_COOKIE_MAX_AGE`  | `34560000` (400 days) | Maximum age of the cookie in seconds                                                                                                |
| `WORKOS_COOKIE_DOMAIN`   | None                  | Domain for the cookie. When empty, the cookie is only valid for the current domain                                                  |
| `WORKOS_COOKIE_NAME`     | `'wos-session'`       | Name of the session cookie                                                                                                          |
| `WORKOS_API_HOSTNAME`    | `'api.workos.com'`    | Base WorkOS API URL                                                                                                                 |
| `WORKOS_API_HTTPS`       | `true`                | Whether to use HTTPS in API calls                                                                                                   |
| `WORKOS_API_PORT`        | None                  | Port to use for API calls. When not set, uses standard ports (443 for HTTPS, 80 for HTTP)                                           |
| `WORKOS_COOKIE_SAMESITE` | `'lax'`               | SameSite attribute for cookies. Options: `'lax'`, `'strict'`, or `'none'`                                                           |
| `WORKOS_ISSUER`          | None                  | Expected `iss` claim of access tokens (comma-separated to accept multiple issuers). When not set, the issuer claim is not validated |

> [!WARNING]
> `WORKOS_ISSUER` must equal the `iss` claim of your session access tokens: `https://api.workos.com/user_management/<WORKOS_CLIENT_ID>`, or `https://<your-auth-domain>/user_management/<WORKOS_CLIENT_ID>` with a custom authentication domain. The `issuer` field of `https://api.workos.com/user_management/<WORKOS_CLIENT_ID>/.well-known/openid-configuration` shows the value. It is **not** the AuthKit OAuth issuer (`https://<subdomain>.authkit.app`). If it does not match, every session is rejected: users are signed out, sign-in fails, and the server logs a warning naming both issuers.

Example usage:

```sh
WORKOS_COOKIE_MAX_AGE='600'
WORKOS_COOKIE_DOMAIN='example.com'
WORKOS_COOKIE_NAME='my-auth-cookie'
```

> [!WARNING]
> Setting `WORKOS_COOKIE_SAMESITE='none'` allows cookies to be sent in cross-origin contexts (like iframes), but reduces protection against CSRF attacks. This setting forces cookies to be secure (HTTPS only) and should only be used when absolutely necessary for your application architecture.

> [!TIP] >`WORKOS_COOKIE_DOMAIN` can be used to share WorkOS sessions between apps/domains. Note: The `WORKOS_COOKIE_PASSWORD` would need to be the same across apps/domains. Not needed for most use cases.

#### The `Secure` cookie attribute

The session cookie gets the `Secure` attribute when any of these is HTTPS: the request URL, the first value of the request's `x-forwarded-proto` header, the callback's `baseURL`, or the redirect URI in use (the proxy/middleware `redirectUri` option, the one the sign-in flow started with, or `NEXT_PUBLIC_WORKOS_REDIRECT_URI`). It's always set with `WORKOS_COOKIE_SAMESITE='none'`. This keeps the cookie `Secure` behind a load balancer or reverse proxy that terminates HTTPS and forwards plain HTTP to your app. `x-forwarded-proto` can only turn `Secure` on, never off. Local development on `http://localhost` with an `http://` redirect URI is unaffected.

## Setup

### Callback route

WorkOS requires that you have a callback URL to redirect users back to after they've authenticated. In your Next.js app, [expose an API route](https://nextjs.org/docs/app/building-your-application/routing/route-handlers) and add the following.

```ts
import { handleAuth } from '@workos-inc/authkit-nextjs';

export const GET = handleAuth();
```

Make sure this route matches the `WORKOS_REDIRECT_URI` variable and the configured redirect URI in your WorkOS dashboard. For instance if your redirect URI is `http://localhost:3000/auth/callback` then you'd put the above code in `/app/auth/callback/route.ts`.

You can also control the pathname the user will be sent to after signing-in by passing a `returnPathname` option to `handleAuth` like so:

```ts
export const GET = handleAuth({ returnPathname: '/dashboard' });
```

If your application needs to persist data upon a successful authentication, like the `oauthTokens` from an upstream provider, you can pass in a `onSuccess` function that will get called after the user has successfully authenticated:

```ts
export const GET = handleAuth({
  onSuccess: async ({ user, oauthTokens, authenticationMethod, organizationId, state }) => {
    await saveTokens(oauthTokens);
    if (authenticationMethod) {
      await saveAuthMethod(user.id, authenticationMethod);
    }
    // Access custom state data passed through the auth flow
    const customData = state ? JSON.parse(state) : null;
    if (customData?.teamId) {
      await addUserToTeam(user.id, customData.teamId);
    }
  },
});
```

When running in environments like Docker, set the `baseURL` explicitly to ensure the redirects point to the correct location.

```ts
export const GET = handleAuth({
  baseURL: 'http://localhost:3000',
});
```

`handleAuth` can be used with the following options.

| Option           | Default     | Description                                                                                                                                                                                                 |
| ---------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `returnPathname` | `/`         | The pathname to redirect the user to after signing in                                                                                                                                                       |
| `baseURL`        | `undefined` | The base URL to use for the redirect URI instead of the one in the request. **Required** if the app is being run in a container like docker where the hostname can be different from the one in the request |
| `onSuccess`      | `undefined` | A function that receives successful authentication data and can be used for side-effects like persisting tokens                                                                                             |
| `onError`        | `undefined` | A function that can receive the error and the request and handle the error in its own way.                                                                                                                  |

#### onSuccess callback data

The `onSuccess` callback receives the following data:

| Property               | Type                        | Description                                                                                        |
| ---------------------- | --------------------------- | -------------------------------------------------------------------------------------------------- |
| `user`                 | `User`                      | The authenticated user object                                                                      |
| `accessToken`          | `string`                    | JWT access token                                                                                   |
| `refreshToken`         | `string`                    | Refresh token for session renewal                                                                  |
| `impersonator`         | `Impersonator \| undefined` | Present if user is being impersonated                                                              |
| `oauthTokens`          | `OauthTokens \| undefined`  | OAuth tokens from upstream provider                                                                |
| `authenticationMethod` | `string \| undefined`       | How the user authenticated (e.g., 'password', 'google-oauth'). Only available during initial login |
| `organizationId`       | `string \| undefined`       | Organization context of authentication                                                             |
| `state`                | `string \| undefined`       | Custom state string passed through the authentication flow (parse with JSON.parse if needed)       |

**Note**: `authenticationMethod` is only provided during the initial authentication callback. It will not be available in subsequent requests or session refreshes.

### Initiate login URI

Create a route that initiates the AuthKit sign-in flow. This route is used as the **[Initiate login URI](https://workos.com/docs/authkit/nextjs#configure-initiate-login-uri)** (`initiate_login_uri`) for your application in the WorkOS dashboard.

```ts
// app/sign-in/route.ts (or app/login/route.ts)
import { getSignInUrl } from '@workos-inc/authkit-nextjs';
import { redirect } from 'next/navigation';

export const GET = async () => {
  const signInUrl = await getSignInUrl();
  return redirect(signInUrl);
};
```

In the [WorkOS dashboard](https://dashboard.workos.com), open **Applications**, select your application, go to the **Redirects** tab, and set the **Initiate login URI** to match this route (e.g., `http://localhost:3000/sign-in`). Use a normal `<a>` link to this route so navigation, not prefetching, starts sign-in.

> [!IMPORTANT]
> The Initiate login URI is required for features like [impersonation](https://workos.com/docs/user-management/impersonation) to work correctly. Without it, WorkOS-initiated flows (such as impersonating a user from the dashboard) will fail because they cannot complete the PKCE/CSRF verification that this library enforces on every callback.

### Proxy / Middleware

This library relies on Next.js proxy (called "middleware" in Next.js ≤15) to provide session management for routes.

**For Next.js 16+:** Create a `proxy.ts` file in the root of your project.
**For Next.js ≤15:** Create a `middleware.ts` file in the root of your project.

```ts
// proxy.ts (Next.js 16+)
import { authkitProxy } from '@workos-inc/authkit-nextjs';

export default authkitProxy();

// Match against pages that require auth
export const config = { matcher: ['/', '/admin'] };
```

```ts
// middleware.ts (Next.js ≤15)
import { authkitMiddleware } from '@workos-inc/authkit-nextjs';

export default authkitMiddleware();

// Match against pages that require auth
export const config = { matcher: ['/', '/admin'] };
```

> [!WARNING]
> Using a catch-all matcher pattern can intercept static assets (CSS, images, fonts), causing styles to break—particularly with Tailwind CSS v4. If you need a broad matcher, exclude Next.js static paths:
>
> ```ts
> export const config = {
>   matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
> };
> ```

The proxy/middleware can be configured with several options.

| Option                 | Default                                                     | Description                                                                                                                                                     |
| ---------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `redirectUri`          | `undefined`                                                 | Used in cases where you need your redirect URI to be set dynamically (e.g. Vercel preview deployments)                                                          |
| `middlewareAuth`       | `undefined`                                                 | Used to configure proxy/middleware auth options. See [middleware auth](#middleware-auth) for more details.                                                      |
| `debug`                | `false`                                                     | Enables debug logs.                                                                                                                                             |
| `signUpPaths`          | `[]`                                                        | Used to specify paths that should use the 'sign-up' screen hint when redirecting to AuthKit.                                                                    |
| `eagerAuth`            | `false`                                                     | Enables synchronous access token availability for third-party services. See [eager auth](#eager-auth) for more details.                                         |
| `refreshBufferSeconds` | `60` (`30` for tokens with a lifetime of 5 minutes or less) | Seconds before access token expiry at which the session is proactively refreshed. See [proactive session refresh](#proactive-session-refresh) for more details. |

#### Custom redirect URI

In cases where you need your redirect URI to be set dynamically (e.g. Vercel preview deployments), use the `redirectUri` option in `authkitMiddleware`:

```ts
import { authkitMiddleware } from '@workos-inc/authkit-nextjs';

export default authkitMiddleware({
  redirectUri: 'https://foo.example.com/callback',
});

// Match against pages that require auth
export const config = { matcher: ['/', '/admin'] };
```

Custom redirect URIs will be used over a redirect URI configured in the environment variables.

#### Composable proxy/middleware

If you need to combine AuthKit with other proxy logic (rate limiting, redirects, etc.), use the `authkit()` function with `handleAuthkitHeaders()` helper:

```ts
// proxy.ts (Next.js 16+) or middleware.ts (Next.js ≤15)
import { NextRequest } from 'next/server';
import { authkit, handleAuthkitHeaders } from '@workos-inc/authkit-nextjs';

export default async function proxy(request: NextRequest) {
  // For Next.js ≤15, use: export default async function middleware(request: NextRequest) {
  // Get session, headers, and the WorkOS authorization URL for sign-in redirects
  const { session, headers, authorizationUrl } = await authkit(request);

  const { pathname } = request.nextUrl;

  // Redirect unauthenticated users on protected routes
  if (pathname.startsWith('/app') && !session.user && authorizationUrl) {
    return handleAuthkitHeaders(request, headers, { redirect: authorizationUrl });
  }

  // Custom redirects (relative URLs supported)
  if (pathname === '/old-path') {
    return handleAuthkitHeaders(request, headers, { redirect: '/new-path' });
  }

  // Continue request with properly merged headers
  return handleAuthkitHeaders(request, headers);
}

export const config = { matcher: ['/', '/app/:path*'] };
```

> [!IMPORTANT]
> Always use `handleAuthkitHeaders()` when returning a response. This helper ensures:
>
> - AuthKit headers are properly passed to your pages (so `withAuth()` works)
> - Internal headers (session data, URLs) are never leaked to the browser
> - Only safe response headers (`Set-Cookie`, `Cache-Control`, `Vary`) are forwarded
> - `Cache-Control: no-store` is automatically set when cookies are present
> - `Vary` headers are properly merged when multiple values exist
> - Relative redirect URLs are automatically normalized to absolute URLs
> - POST/PUT redirects use 303 status to prevent form resubmission

> [!NOTE]
> The `redirect` option should only be used with trusted values (e.g., `authorizationUrl` from `authkit()` or hardcoded paths). Never pass user-controlled input directly to `redirect` without validation, as this could enable open redirect attacks.

##### Redirect options

```ts
handleAuthkitHeaders(request, headers, {
  redirect: '/login', // URL to redirect to (string or URL object)
  redirectStatus: 307, // 302 | 303 | 307 | 308 (default: 307 for GET, 303 for POST)
});
```

##### Advanced: Composing with rewrites

For advanced use cases like rewrites, use the lower-level `partitionAuthkitHeaders()` and `applyResponseHeaders()`:

```ts
// proxy.ts (Next.js 16+) or middleware.ts (Next.js ≤15)
import { NextRequest, NextResponse } from 'next/server';
import { authkit, partitionAuthkitHeaders, applyResponseHeaders } from '@workos-inc/authkit-nextjs';

export default async function proxy(request: NextRequest) {
  // For Next.js ≤15, use: export default async function middleware(request: NextRequest) {
  const { headers } = await authkit(request);
  const { requestHeaders, responseHeaders } = partitionAuthkitHeaders(request, headers);

  // Create your own response (rewrite, etc.)
  const response = NextResponse.rewrite(new URL('/app/dashboard', request.url), {
    request: { headers: requestHeaders },
  });

  // Apply AuthKit response headers (Set-Cookie, etc.)
  applyResponseHeaders(response, responseHeaders);

  return response;
}
```

##### Internal headers reference

AuthKit uses internal headers to pass data between proxy/middleware and server components. These are automatically handled by the helpers above, but understanding them helps with debugging.

**Request headers** (passed to server components, never sent to browser):

| Header                         | Purpose                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| `x-workos-middleware`          | Flag indicating AuthKit proxy/middleware is active. Required for `withAuth()` to function. |
| `x-workos-session`             | Encrypted session data. Contains user info, access token, and refresh token.               |
| `x-workos-session-unavailable` | Tells the token route that session verification is temporarily unavailable.                |
| `x-url`                        | Current request URL. Used for redirect-after-login and generating sign-in URLs.            |
| `x-redirect-uri`               | OAuth callback URI. Used by `getAuthorizationUrl()` for the OAuth flow.                    |
| `x-sign-up-paths`              | Paths configured to trigger sign-up instead of sign-in flow.                               |

> **Security:** These headers contain sensitive session data. The `handleAuthkitHeaders()` helper ensures they're forwarded to your pages (so `withAuth()` works) but never leaked to the browser. Client-injected `x-workos-*` headers are stripped and replaced with trusted values.

**Response headers** (safe to send to browser):

| Header               | Purpose                                                                                |
| -------------------- | -------------------------------------------------------------------------------------- |
| `Set-Cookie`         | Session cookies (e.g., `wos-session`). Multiple cookies are properly appended.         |
| `Cache-Control`      | Caching directives. Auto-set to `no-store` when cookies are present.                   |
| `Vary`               | Cache variation keys. Values are deduplicated when merging.                            |
| `WWW-Authenticate`   | Authentication challenge for 401 responses (API auth flows).                           |
| `Proxy-Authenticate` | Authentication challenge for proxy auth.                                               |
| `Link`               | Pagination, preload hints, etc.                                                        |
| `x-middleware-cache` | Next.js proxy/middleware result caching. Set to `no-cache` to prevent stale responses. |

Only these allowlisted headers are forwarded to the browser. Any other headers from `authkit()` (including future `x-workos-*` headers) are filtered out for security.

## Usage

### Wrap your app in `AuthKitProvider`

Use `AuthKitProvider` to wrap your app layout, which provides client side auth methods adds protections for auth edge cases.

```jsx
import { AuthKitProvider } from '@workos-inc/authkit-nextjs/components';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthKitProvider>{children}</AuthKitProvider>
      </body>
    </html>
  );
}
```

#### Optimizing with Server-Side Auth Data

To avoid a server action call on mount, you can pass the initial auth data from the server to the `AuthKitProvider`.

```jsx
import { AuthKitProvider } from '@workos-inc/authkit-nextjs/components';
import { withAuth } from '@workos-inc/authkit-nextjs';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Fetch auth data on the server
  const auth = await withAuth();

  // Remove the accessToken from the auth object as it is not needed on the client side
  const { accessToken, ...initialAuth } = auth;

  return (
    <html lang="en">
      <body>
        <AuthKitProvider initialAuth={initialAuth}>{children}</AuthKitProvider>
      </body>
    </html>
  );
}
```

### Get the current user in a server component

For pages where you want to display a signed-in and signed-out view, use `withAuth` to retrieve the user session from WorkOS.

```jsx
import { withAuth, signOut } from '@workos-inc/authkit-nextjs';

export default async function HomePage() {
  // Retrieves the user from the session or returns `null` if no user is signed in
  const { user } = await withAuth();

  if (!user) {
    return (
      <>
        <a href="/sign-in">Log in</a>
        <a href="/sign-up">Sign up</a>
      </>
    );
  }

  return (
    <form
      action={async () => {
        'use server';
        await signOut();
      }}
    >
      <p>Welcome back {user?.firstName && `, ${user?.firstName}`}</p>
      <button type="submit">Sign out</button>
    </form>
  );
}
```

`getSignInUrl()` and `getSignUpUrl()` set a PKCE cookie, so call them in a Route Handler or Server Action, not while rendering a Server Component. Use the [sign-in route](#initiate-login-uri) above and an equivalent sign-up route:

```ts
// app/sign-up/route.ts
import { getSignUpUrl } from '@workos-inc/authkit-nextjs';
import { redirect } from 'next/navigation';

export async function GET() {
  redirect(await getSignUpUrl());
}
```

### Get the current user in a client component

For client components, use the `useAuth` hook to get the current user session.

```jsx
'use client';
// Note the updated import path
import { useAuth } from '@workos-inc/authkit-nextjs/components';

export default function MyComponent() {
  // Retrieves the user from the session or returns `null` if no user is signed in
  const { user, loading } = useAuth();

  if (loading) {
    return <div>Loading...</div>;
  }

  return <div>{user?.firstName}</div>;
}
```

### Evaluate feature flags

There are two ways to evaluate feature flags with AuthKit Next.js:

- Use the `feature_flags` access token claim when you want a simple session-scoped list of enabled flags for the signed-in user.
- Use the Feature Flags runtime client when you want server-side evaluation without storing every active flag in the user's session cookie.

#### Option 1: Use the `feature_flags` claim

For situations where you need access to the authenticated user's currently active feature flags and your environment includes the `feature_flags` access token claim, use `withAuth` to retrieve the flags from the WorkOS session.

```jsx
const { featureFlags } = await withAuth();
```

This is convenient for small flag sets because the flags are available with the user's session. Flag changes appear the next time the user logs in or the session is refreshed.

#### Option 2: Use the runtime client

> [!NOTE]
> The runtime client requires `WORKOS_API_KEY`. It isn't available in [public client mode](#public-client-keyless-mode).

Use the runtime client when your application has many feature flags, when the `feature_flags` claim makes the access token too large, or when you need server-side flag evaluation that stays in sync independently of the user's session. The runtime client keeps flag configuration in memory and syncs changes in the background, so create one shared instance per server process rather than one client per request.

```tsx
import { getFeatureFlagsRuntimeClient, withAuth } from '@workos-inc/authkit-nextjs';

const featureFlags = getFeatureFlagsRuntimeClient();

featureFlags.on('error', (error) => {
  console.error('Feature flag sync failed:', error.message);
});

export default async function DashboardPage() {
  const { user, organizationId } = await withAuth({ ensureSignedIn: true });

  try {
    await featureFlags.waitUntilReady({ timeoutMs: 5000 });
  } catch (error) {
    console.error('Feature flags client failed to initialize:', error);
  }

  const enabled = featureFlags.isEnabled('advanced-analytics', {
    userId: user.id,
    organizationId,
  });

  return enabled ? <AdvancedAnalytics /> : <BasicAnalytics />;
}
```

The `getFeatureFlagsRuntimeClient` helper returns the same runtime client for every call in the current server process. Options passed to `getFeatureFlagsRuntimeClient(options)` are only used when the client is created for the first time.

Register an `error` listener on the client so failed syncs reach your logs. With `@workos-inc/node` v9 through v11, a failed sync with no `error` listener stops all further syncs and can crash the process.

The runtime client evaluates flags with the `@workos-inc/node` version you install. Versions before v12 ignore targeting rules that serve `false`, so they can return `true` where the access token claim returns `false`. See the [Node runtime client guide](https://workos.com/docs/feature-flags/node-runtime-client).

### Requiring auth

For pages where a signed-in user is mandatory, you can use the `ensureSignedIn` option:

```jsx
// Server component
const { user } = await withAuth({ ensureSignedIn: true });

// Client component
const { user, loading } = useAuth({ ensureSignedIn: true });
```

Enabling `ensureSignedIn` will redirect users to AuthKit if they attempt to access the page without being authenticated. The Server Component guard first visits your existing `handleAuth()` callback route to set up PKCE; no additional route or configuration is needed. Rendering or prefetching the page does not set a verifier cookie. The cookie is created when the browser navigates to start authentication.

### Re-authentication

For sensitive actions you may want to require that the user authenticated _recently_, not just that they have a session. Use `checkRecentAuth` to read the access token's `auth_time` claim and decide whether to force a re-authentication.

`checkRecentAuth` returns data only and never redirects, so it's safe to call as the enforcement step inside a server action or server component. It **fails closed**: a session with no usable `auth_time` (or no signed-in user) is reported as `isStale: true`.

```ts
'use server';

import { checkRecentAuth, getSignInUrl } from '@workos-inc/authkit-nextjs';
import { redirect } from 'next/navigation';

export async function deleteAccount() {
  // Require that the user authenticated within the last 5 minutes
  const { isStale } = await checkRecentAuth({ maxAge: 300 });

  if (isStale) {
    // Send the user through re-authentication. Passing `maxAge` forwards the OIDC
    // `max_age` parameter, so AuthKit forces a fresh login when the most recent
    // authentication is older than `maxAge` seconds.
    redirect(await getSignInUrl({ maxAge: 300 }));
  }

  // ...perform the sensitive action
}
```

For client components, use the `useRecentAuth` hook to reflect recency in the UI. This is **presentation only** — always enforce recency on the server with `checkRecentAuth`.

```tsx
'use client';

import { useRecentAuth } from '@workos-inc/authkit-nextjs/components';

function SensitiveActionButton() {
  const { loading, isStale } = useRecentAuth({ maxAge: 300 });

  if (loading) {
    return <button disabled>Loading…</button>;
  }

  return <button>{isStale ? 'Re-authenticate to continue' : 'Delete account'}</button>;
}
```

### Refreshing the session

Use the `refreshSession` method in a server action or route handler to fetch the latest session details, including any changes to the user's roles or permissions.

The `organizationId` parameter can be passed to `refreshSession` in order to switch the session to a different organization. If the current session is not authorized for the next organization, an appropriate [authentication error](https://workos.com/docs/reference/user-management/authentication-errors) will be returned.

In client components, you can refresh the session with the `refreshAuth` hook.

```tsx
'use client';

import { useAuth } from '@workos-inc/authkit-nextjs/components';
import React, { useEffect } from 'react';

export function SwitchOrganizationButton() {
  const { user, organizationId, loading, refreshAuth } = useAuth();

  useEffect(() => {
    // This will log out the new organizationId after refreshing the session
    console.log('organizationId', organizationId);
  }, [organizationId]);

  if (loading) {
    return <div>Loading...</div>;
  }

  const handleRefreshSession = async () => {
    const result = await refreshAuth({
      // Provide the organizationId to switch to
      organizationId: 'org_123',
    });
    if (result?.error) {
      console.log('Error refreshing session:', result.error);
    }
  };

  if (user) {
    return <button onClick={handleRefreshSession}>Refresh session</button>;
  } else {
    return <div>Not signed in</div>;
  }
}
```

### Access Token Management

#### useAccessToken Hook

This library provides a `useAccessToken` hook for client-side access token management with automatic refresh functionality.

##### Features

- Automatic token refresh before expiration
- Manual refresh capability
- Loading and error states
- Synchronized with the main authentication session
- Race condition prevention

##### When to Use

Use this hook when you need direct access to the JWT token for:

- Making authenticated API calls
- Setting up external auth-dependent libraries
- Implementing custom authentication logic

##### Basic Usage

```jsx
function ApiClient() {
  const { accessToken, loading, error, refresh } = useAccessToken();

  if (loading) return <div>Loading...</div>;
  if (error) return <div>Error: {error.message}</div>;
  if (!accessToken) return <div>Not authenticated</div>;

  return (
    <div>
      <p>Token available: {accessToken.substring(0, 10)}...</p>
      <button onClick={refresh}>Refresh token</button>
    </div>
  );
}
```

##### API Reference

| Property      | Type                                 | Description                                   |
| ------------- | ------------------------------------ | --------------------------------------------- |
| `accessToken` | `string \| undefined`                | The current access token                      |
| `loading`     | `boolean`                            | True when token is being fetched or refreshed |
| `error`       | `Error \| null`                      | Error during token fetch/refresh, or null     |
| `refresh`     | `() => Promise<string \| undefined>` | Manually refresh the token                    |

##### Integration with useAuth

The `useAccessToken` hook automatically synchronizes with the main authentication session. When you call `refreshAuth()` from `useAuth`, the access token will update accordingly. Similarly, using the `refresh()` method from `useAccessToken` will update the entire authentication session.

##### Refreshing tokens through a route handler

By default, `useAccessToken` gets and refreshes tokens with Server Actions. A refresh writes the session cookie, and when a Server Action sets a cookie, Next.js re-renders the current page and clears the client router cache, so prefetched `<Link>`s are fetched again each time the token refreshes.

To avoid that, mount `handleAccessToken` in a route covered by the proxy/middleware and pass its path to `AuthKitProvider`:

```ts
// app/api/auth/access-token/route.ts
import { handleAccessToken } from '@workos-inc/authkit-nextjs';

export const { GET, POST } = handleAccessToken();
```

```tsx
<AuthKitProvider accessTokenEndpoint="/api/auth/access-token">{children}</AuthKitProvider>
```

`useAccessToken` then uses `fetch` against that route, which updates the session cookie without touching the router cache.
POST accepts only same-origin requests: cross-site requests get a 403 based on `Sec-Fetch-Site` or `Origin`, so call the endpoint from your own app's pages.
A rejected refresh grant returns a 401. If a recheck finds no fresh token for the same session, AuthKit clears the cached token and stops automatic retries. Once the old token expires and the tab is visible, the provider calls `onSessionExpired` or reloads the page by default. A missing or different session needs no expiry wait.

With `onSessionExpired={false}`, the provider won't reload or run a recovery callback. Import `SessionExpiredError` from `@workos-inc/authkit-nextjs/components` and check whether the `error` from `useAccessToken()` is an `instanceof SessionExpiredError`. Until recovery, `getAccessToken()` returns `undefined`. Offer sign-in if the session ended. If the cookie has since been renewed, call `refresh()` from `useAccessToken()` or `refreshAuth()` from `useAuth()` to resume without reloading.

Keep the endpoint in your proxy matcher. It works with `authkitProxy()` (or `authkitMiddleware()`). **If you enable `middlewareAuth`, include the endpoint in `middlewareAuth.unauthenticatedPaths`** so signed-out requests reach the route instead of redirecting to sign-in. For example:

```ts
import { authkitProxy } from '@workos-inc/authkit-nextjs';

export default authkitProxy({
  middlewareAuth: { enabled: true, unauthenticatedPaths: ['/api/auth/access-token'] },
});
```

The proxy and route can both exchange a refresh token on the same request. [Replaying the grant during the grace period](https://workos.com/docs/authkit/session-resilience) is safe but costs another API call. To avoid that call, use `authkit()` with `skipSessionRefresh` for both GET and POST on this path. Then only POST rotates the session, GET is read-only, and a temporary verification outage returns 503. If a wake check returns no access token, the hook tries POST before treating the session as signed out because the server may have seen the JWT expire first.

```ts
// proxy.ts (middleware.ts on older Next.js versions)
import { authkit, handleAuthkitProxy } from '@workos-inc/authkit-nextjs';
import type { NextRequest } from 'next/server';

export default async function proxy(request: NextRequest) {
  const skipSessionRefresh = request.nextUrl.pathname.replace(/\/$/, '') === '/api/auth/access-token';
  const { headers } = await authkit(request, { skipSessionRefresh });
  return handleAuthkitProxy(request, headers);
}
```

With `trailingSlash: true`, use the trailing slash in the endpoint URL and allowlist. The match above handles either form. With `basePath: '/app'`, set `accessTokenEndpoint="/app/api/auth/access-token"`. Next.js removes the base path from `request.nextUrl.pathname`, so keep the proxy match unprefixed.

When the provider detects a different user or session, it cancels pending refresh POSTs from the previous session. This cannot undo a cookie the browser has already accepted or prevent a late response from overwriting a sign-in in another tab before this tab detects the switch.

Pass `onSessionRefreshSuccess` and `onSessionRefreshError` to `handleAccessToken()` to observe refreshes performed by the route. These callbacks take the same arguments as the [proxy callbacks](#session-refresh-callbacks). Import the `AccessTokenRouteOptions` type from `@workos-inc/authkit-nextjs`. Without an error callback, or if it fails, AuthKit logs the error name and `isTransient`, not the upstream message. The client receives a generic error either way.

##### Security Considerations

JWT tokens are sensitive credentials and should be handled carefully:

- Only use the token where necessary
- Don't store tokens in localStorage or sessionStorage
- Be cautious about exposing tokens in your application state

### Passing Custom State Through Authentication

You can pass custom state data through the authentication flow using the `state` parameter. The state parameter is a string value that gets passed through OAuth and returned in the callback. Generate the URL in a Route Handler or Server Action, serializing complex data as JSON:

```ts
// app/sign-in/route.ts
import { getSignInUrl } from '@workos-inc/authkit-nextjs';
import { redirect } from 'next/navigation';

export async function GET() {
  const signInUrl = await getSignInUrl({
    state: JSON.stringify({
      teamId: 'team_123',
      feature: 'billing',
      referrer: 'pricing-page',
      timestamp: Date.now(),
    }),
  });
  redirect(signInUrl);
}
```

The state data is available in the callback handler:

```ts
// app/callback/route.ts
import { handleAuth } from '@workos-inc/authkit-nextjs';

export const GET = handleAuth({
  onSuccess: async ({ user, state }) => {
    // Parse the state string back to an object
    const customData = state ? JSON.parse(state) : null;

    // Access your custom state data
    if (customData?.teamId) {
      await addUserToTeam(user.id, customData.teamId);
    }

    if (customData?.feature) {
      await trackFeatureActivation(user.id, customData.feature);
    }

    // Track where the user came from
    await analytics.track('sign_in_completed', {
      userId: user.id,
      referrer: customData?.referrer,
      timestamp: customData?.timestamp,
    });
  },
});
```

> **Note**: The `state` parameter is an opaque string as defined by OAuth 2.0 (RFC 6749). If you need to pass structured data, you must serialize it yourself using `JSON.stringify()` and parse it with `JSON.parse()` in the callback.

This is useful for:

- Tracking user journey and referral sources
- Maintaining context about what the user was trying to do before authentication
- Implementing custom onboarding flows
- Analytics and attribution tracking

### Session Refresh Callbacks

When using the `authkit` function directly, you can provide callbacks to be notified when a session is refreshed:

```typescript
const { session, headers } = await authkit(request, {
  onSessionRefreshSuccess: async ({ accessToken, user, impersonator }) => {
    // Log successful refresh
    console.log(`Session refreshed for ${user.email}.`);
  },
  onSessionRefreshError: async ({ error, request }) => {
    // Log refresh failure
    console.error('Session refresh failed:', error);
    // Notify monitoring system
    await notifyMonitoring('session_refresh_failed', {
      url: request.url,
      error: error.message,
    });
  },
});
```

These callbacks provide a way to perform side effects when sessions are refreshed in the proxy/middleware. Common use cases include:

- Logging authentication events
- Updating last activity timestamps
- Triggering organization-specific data prefetching
- Recording failed refresh attempts

### Proxy / Middleware auth

The default behavior of this library is to request authentication via the `withAuth` method on a per-page basis. There are some use cases where you don't want to call `withAuth` (e.g. you don't need user data for your page) or if you'd prefer a "secure by default" approach where every route defined in your proxy/middleware matcher is protected unless specified otherwise. In those cases you can opt-in to use `middlewareAuth` instead:

```ts
import { authkitMiddleware } from '@workos-inc/authkit-nextjs';

export default authkitMiddleware({
  middlewareAuth: {
    enabled: true,
    unauthenticatedPaths: ['/', '/about'],
  },
});

// Match against pages that require auth
// Leave this out if you want auth on every resource (including images, css etc.)
export const config = { matcher: ['/', '/admin/:path*', '/about'] };
```

In the above example the `/admin` page will require a user to be signed in, whereas `/` and `/about` can be accessed without signing in.

`unauthenticatedPaths` uses the same glob logic as the [Next.js matcher](https://nextjs.org/docs/pages/building-your-application/routing/middleware#matcher).

### Eager auth

The `eagerAuth` option enables synchronous access to authentication tokens on initial page load, which is required by some third-party services that validate tokens directly with WorkOS. When enabled, tokens are available immediately without requiring an asynchronous fetch.

#### How it works

When `eagerAuth: true` is set, the proxy/middleware temporarily stores the access token in a short-lived cookie (30 seconds) that is:

- Only set on initial page loads (not API or prefetch requests)
- Immediately consumed and deleted by the client
- Available synchronously on the first render

#### Usage

Enable eager auth in your proxy/middleware configuration:

```ts
import { authkitMiddleware } from '@workos-inc/authkit-nextjs';

export default authkitMiddleware({
  eagerAuth: true,
});
```

Then access the token synchronously in your client components:

```tsx
'use client';

import { useAccessToken } from '@workos-inc/authkit-nextjs/components';

function MyComponent() {
  const { getAccessToken } = useAccessToken();

  async function handleClick() {
    // Token is available immediately on initial page load
    const token = await getAccessToken();

    // Use with third-party services that need immediate token access
    if (token) {
      // Initialize your third-party client with the token
      thirdPartyClient.authenticate(token);
    }
  }

  return <button onClick={handleClick}>Authenticate</button>;
}
```

#### Security considerations

Eager auth makes tokens briefly accessible via JavaScript (30-second window) to enable synchronous access. This is a common pattern used by many authentication libraries and is generally safe with standard XSS protections.

**Best practices:**

- Implement a Content Security Policy (CSP) if handling sensitive data
- Review third-party scripts on authenticated pages
- Use the standard `getAccessToken()` method when synchronous access isn't required

**When to use:**

- Third-party services that require synchronous token access
- Real-time features that need immediate authentication
- When you want to avoid loading states on initial render

**When to use standard async tokens:**

- Most API calls where a brief loading state is acceptable
- When you don't need immediate token access on page load

### Proactive session refresh

The proxy/middleware proactively refreshes the session when the access token is within a buffer of its expiry, mirroring the buffer the client token store already uses: 60 seconds, or 30 seconds for tokens with a total lifetime of 5 minutes or less. This ensures a token handed to `withAuth()` and then to a server-side consumer (a Server Component fetch, an API call to a service that validates the token) cannot expire mid-request due to render latency, network round trips, or clock skew.

Use the `refreshBufferSeconds` option to tune the buffer, or set it to `0` to disable proactive refresh and only refresh once the token has expired:

```ts
export default authkitProxy({
  refreshBufferSeconds: 120,
});
```

If a proactive refresh fails (for example, a concurrent request already rotated the single-use refresh token), the request is served with the current access token, provided it is still valid at that point; the session is never destroyed while the access token remains valid. If the token expired during the failed refresh attempt, the session is cleared and the request is redirected to sign in, as with any expired session.

Note that when several requests land inside the buffer window at the same time, only one wins the refresh; each of the others may pay a failed-refresh round trip to WorkOS before being served with the current token. This costs some added latency on those requests during the buffer window, but no user-visible failure.

### Signing out

Use the `signOut` method to sign out the current logged in user and redirect to your app's default Sign-out URI. Sign-out URIs are set in your WorkOS dashboard under your application's "Redirects" tab.

To use a non-default Sign-out URI, you can use the `returnTo` parameter.

```tsx
await signOut({ returnTo: 'https://your-app.com/signed-out' });
```

### Visualizing an impersonation

Render the `Impersonation` component in your app so that it is clear when someone is [impersonating a user](https://workos.com/docs/user-management/impersonation).
The component will display a frame with some information about the impersonated user, as well as a button to stop impersonating.

> [!IMPORTANT]
> Impersonation requires a configured **Initiate login URI** in your WorkOS dashboard. See the [Initiate login URI](#initiate-login-uri) setup instructions. Without it, impersonation from the WorkOS dashboard will fail with a `Missing required auth parameter` error.

```jsx
import { Impersonation, AuthKitProvider } from '@workos-inc/authkit-nextjs/components';

export default function App() {
  return (
    <div>
      <AuthKitProvider>
        <Impersonation />
        {/* Your app content */}
      </AuthKitProvider>
    </div>
  );
}
```

### Get the access token

Sometimes it is useful to obtain the access token directly, for instance to make API requests to another service.

```jsx
import { withAuth } from '@workos-inc/authkit-nextjs';

export default async function HomePage() {
  const { accessToken } = await withAuth();

  if (!accessToken) {
    return <div>Not signed in</div>;
  }

  const serviceData = await fetch('/api/path', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  return <div>{serviceData}</div>;
}
```

### Sign up paths

The `signUpPaths` option can be passed to `authkitMiddleware` to specify paths that should use the 'sign-up' screen hint when redirecting to AuthKit. This is useful for cases where you want a path that mandates authentication to be treated as a sign up page.

```ts
import { authkitMiddleware } from '@workos-inc/authkit-nextjs';

export default authkitMiddleware({
  signUpPaths: ['/account/sign-up', '/dashboard/:path*'],
});
```

### Validate an API key

Use the `validateApiKey` function in your application's public API endpoints to parse a [Bearer Authentication](https://swagger.io/docs/specification/v3_0/authentication/bearer-authentication/) header and validate the [API key](https://workos.com/docs/authkit/api-keys) with WorkOS. It requires `WORKOS_API_KEY` and isn't available in [public client mode](#public-client-keyless-mode).

```ts
import { NextResponse } from 'next/server';
import { validateApiKey } from '@workos-inc/authkit-nextjs';

export async function GET() {
  const { apiKey } = await validateApiKey();

  if (!apiKey) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return NextResponse.json({ success: true });
}
```

### Advanced: Direct access to the WorkOS client

For advanced use cases or functionality not covered by the helper methods, you can access the underlying WorkOS client directly. WorkOS management APIs need an API key; in [public client mode](#public-client-keyless-mode) they throw an `ApiKeyRequiredException`.

```typescript
import { getWorkOS } from '@workos-inc/authkit-nextjs';

// Get the configured WorkOS client instance
const workos = getWorkOS();

// Use any WorkOS SDK method
const organizations = await workos.organizations.listOrganizations({
  limit: 10,
});
```

### Advanced: Custom authentication flows

While the standard authentication flow handles session management automatically, some use cases require manually creating and storing a session. This is useful for custom authentication flows like email verification or token exchange.

For these scenarios, you can use the `saveSession` function:

```typescript
import { saveSession } from '@workos-inc/authkit-nextjs';
import { getWorkOS } from '@workos-inc/authkit-nextjs';

// Example: Email verification flow
async function handleEmailVerification(req) {
  const { code } = await req.json();

  // Authenticate with the WorkOS API directly
  const authResponse = await getWorkOS().userManagement.authenticateWithEmailVerification({
    clientId: process.env.WORKOS_CLIENT_ID,
    code,
  });

  // Save the session data to a cookie
  await saveSession(
    {
      accessToken: authResponse.accessToken,
      refreshToken: authResponse.refreshToken,
      user: authResponse.user,
      impersonator: authResponse.impersonator,
    },
    req,
  );

  return Response.redirect('/dashboard');
}
```

> [!NOTE]
> This is an advanced API intended for specific integration scenarios, such as those users using self-hosted AuthKit. If you're using hosted AuthKit you should not need this.

The `saveSession` function accepts either a `NextRequest` object or a URL string as its second parameter.

```typescript
// With NextRequest
await saveSession(session, req);

// With URL string
await saveSession(session, 'https://example.com/callback');
```

### CDN Deployments and Caching

AuthKit automatically implements cache security measures to protect against session leakage in CDN environments. This is particularly important when deploying to AWS with SST/OpenNext, Cloudflare, or other CDN configurations.

#### How It Works

The library automatically sets appropriate cache headers on all authenticated requests:

- `Cache-Control: private, no-cache, no-store, must-revalidate, max-age=0` - Aggressive cache prevention with multiple directives
- `Pragma: no-cache` - HTTP/1.0 compatibility
- `Expires: 0` - HTTP/1.0 cache expiration
- `Vary: Cookie` - Ensures CDNs differentiate between different users (defense-in-depth)
- `x-middleware-cache: no-cache` - Prevents Next.js proxy/middleware result caching

These headers are applied automatically when:

- A session cookie is present in the request
- An Authorization header is detected
- An active authenticated session exists

#### Performance Considerations

**Authenticated pages:** Will not be cached at the CDN level and will always hit your origin server. This is the correct and secure behavior for session-based authentication.

**Public pages:** Unaffected by these security measures. Public routes without authentication context can still be cached normally.

### Debugging

To enable debug logs, initialize the proxy/middleware with the debug flag enabled.

```js
import { authkitMiddleware } from '@workos-inc/authkit-nextjs';

export default authkitMiddleware({ debug: true });
```

### Security

#### PKCE and CSRF protection

This library uses [PKCE](https://datatracker.ietf.org/doc/html/rfc7636) (Proof Key for Code Exchange) and a sealed (encrypted) OAuth state parameter on every authorization request. The state contains a cryptographic nonce for CSRF protection per [RFC 9700](https://datatracker.ietf.org/doc/rfc9700/) and a code verifier for protection against authorization code interception. During sign-in, a short-lived `wos-auth-verifier` cookie is set containing the sealed state. This cookie is automatically cleaned up after the callback completes.

> [!NOTE]
> **Upgrading to v3:** PKCE is now always enabled. The `WORKOS_ENABLE_PKCE` environment variable is no longer needed and can be removed from your configuration.

#### Cookie requirements

The `wos-auth-verifier` cookie must survive the round-trip from sign-in initiation to the callback. On callback, the library verifies that the cookie is present and matches the URL `state` parameter — this two-channel check is what prevents CSRF attacks.

If the cookie is missing or doesn't match, authentication will fail with one of:

- `Sign-in session could not be verified` — the cookie was not sent back with the callback request. This typically happens when the session has expired or a reverse proxy or CDN strips `Set-Cookie` headers on redirects.
- `OAuth state mismatch` — the cookie and URL `state` parameter don't match, indicating a possible CSRF attack or cookie corruption.

> [!IMPORTANT]
> **Upgrading to v3:** Previous versions would silently fall back to verifying only the URL `state` parameter when the cookie was missing. This fallback has been removed because it disabled CSRF protection. If you see `Sign-in session could not be verified` errors after upgrading, ensure that `Set-Cookie` headers are propagated on redirects between your application and the user's browser.

### Troubleshooting

#### `Missing required auth parameter` when impersonating from the WorkOS dashboard

This error occurs when WorkOS-initiated flows (like dashboard impersonation) redirect directly to your callback URL without going through your application's sign-in flow. Because this library enforces PKCE/CSRF verification on every callback, the request is rejected when the required `state` parameter is missing.

**Fix:** Configure an [Initiate login URI](#initiate-login-uri) in your WorkOS dashboard so that impersonation flows route through your app first, allowing PKCE/state to be set up before redirecting to WorkOS.

#### NEXT_REDIRECT error when using try/catch blocks

Wrapping a `withAuth({ ensureSignedIn: true })` call in a try/catch block will cause a `NEXT_REDIRECT` error. This is because `withAuth` will attempt to redirect the user to AuthKit if no session is detected and redirects in Next must be [called outside a try/catch](https://nextjs.org/docs/app/building-your-application/data-fetching/server-actions-and-mutations#redirecting).

#### Module build failed: UnhandledSchemeError: Reading from "node:crypto" is not handled by plugins (Unhandled scheme)

You may encounter this error if you attempt to import server side code from authkit-nextjs into a client component. Likely you are using `withAuth` in a client component instead of the `useAuth` hook. Either move the code to a server component or use the `useAuth` hook.
