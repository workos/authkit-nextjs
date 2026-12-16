import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { sealData } from 'iron-session';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { NextRequest } from 'next/server';
import type { User } from '@workos-inc/node';

const TEST_USER: User = {
  object: 'user',
  id: 'user_alg_test',
  email: 'test@example.com',
  emailVerified: true,
  profilePictureUrl: null,
  name: null,
  firstName: null,
  lastName: null,
  lastSignInAt: new Date('2024-01-01T00:00:00Z'),
  locale: null,
  createdAt: new Date('2024-01-01T00:00:00Z'),
  updatedAt: new Date('2024-01-01T00:00:00Z'),
  externalId: null,
  metadata: {},
};

const ENV_KEYS = ['WORKOS_API_HOSTNAME', 'WORKOS_API_HTTPS', 'WORKOS_API_PORT'] as const;

const RSA_KEY_SIZES = [2048, 3072, 4096] as const;

type KeyEntry = {
  alg: string;
  kid: string;
  privateKey: CryptoKey;
  jwk: JWK;
};

describe('JWT algorithm verification against mixed JWKS', () => {
  let server: http.Server;
  let updateSession: typeof import('./session.js').updateSession;
  let originalEnv: Record<string, string | undefined>;
  const entries = new Map<string, KeyEntry>();
  const rsaSizeKeys = new Map<number, KeyEntry>();
  let rsaNoAlgKey: KeyEntry;
  let mlDsaKey: KeyEntry | undefined;

  // The timeout gives time to make the 3072-bit and 4096-bit RSA keys on a slow machine.
  beforeAll(async () => {
    originalEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

    // RS256 keys of 2048, 3072 and 4096 bits. The JWKS has all of them at the same time, as it has the old key and
    // the new key when an environment moves to a larger RSA key.
    for (const bits of RSA_KEY_SIZES) {
      const kid = `kid-rs256-${bits}`;
      const { privateKey, publicKey } = await generateKeyPair('RS256', { modulusLength: bits });
      const jwk: JWK = { ...(await exportJWK(publicKey)), kid, alg: 'RS256', use: 'sig' };
      rsaSizeKeys.set(bits, { alg: 'RS256', kid, privateKey, jwk });
    }

    const specs: Array<{ alg: string; kid: string }> = [
      { alg: 'RS256', kid: 'kid-rs256' },
      { alg: 'ES256', kid: 'kid-es256' },
      { alg: 'ES384', kid: 'kid-es384' },
      { alg: 'ES512', kid: 'kid-es512' },
      { alg: 'EdDSA', kid: 'kid-eddsa' },
    ];

    for (const { alg, kid } of specs) {
      const { privateKey, publicKey } = await generateKeyPair(alg);
      const jwk: JWK = { ...(await exportJWK(publicKey)), kid, alg, use: 'sig' };
      entries.set(alg, { alg, kid, privateKey, jwk });
    }

    // RSA key without `alg`: the SDK has no algorithm allowlist, so a PS256 token from this key verifies.
    const rsaNoAlg = await generateKeyPair('PS256');
    rsaNoAlgKey = {
      alg: 'PS256',
      kid: 'kid-rsa-no-alg',
      privateKey: rsaNoAlg.privateKey,
      jwk: { ...(await exportJWK(rsaNoAlg.publicKey)), kid: 'kid-rsa-no-alg', use: 'sig' },
    };

    // WebCrypto has ML-DSA from Node 24.7.0. Gate on the version rather than catching, so a setup failure on a
    // runtime that should support ML-DSA fails the suite instead of silently skipping the test.
    const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
    if (nodeMajor > 24 || (nodeMajor === 24 && nodeMinor >= 7)) {
      const mlDsa = await generateKeyPair('ML-DSA-65');
      const jwk: JWK = { ...(await exportJWK(mlDsa.publicKey)), kid: 'kid-ml-dsa-65', alg: 'ML-DSA-65', use: 'sig' };
      mlDsaKey = { alg: 'ML-DSA-65', kid: 'kid-ml-dsa-65', privateKey: mlDsa.privateKey, jwk };
    }

    const rs256OnlyKeys: JWK[] = [entries.get('RS256')!.jwk];
    const jwksKeys: JWK[] = [
      ...Array.from(entries.values(), (e) => e.jwk),
      ...Array.from(rsaSizeKeys.values(), (e) => e.jwk),
      rsaNoAlgKey.jwk,
      // The same RSA key pinned to RS256 by its JWK `alg`, so jose won't use it for a PS256 token.
      { ...rsaNoAlgKey.jwk, kid: 'kid-rsa-pinned-rs256', alg: 'RS256' },
      ...(mlDsaKey ? [mlDsaKey.jwk] : []),
      // Include a future/unrecognized PQ key alongside valid keys to verify JWKS parsing does not fail.
      { kty: 'AKP', alg: 'ML-DSA-87', kid: 'kid-future-pq', use: 'sig', pub: 'AAAA' } as JWK,
    ];

    server = http.createServer((req, res) => {
      if (req.url === '/sso/jwks/client_rs256_legacy') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ keys: rs256OnlyKeys }));
        return;
      }
      if (req.url === `/sso/jwks/${process.env.WORKOS_CLIENT_ID}`) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ keys: jwksKeys }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const port = await new Promise<number>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    });

    process.env.WORKOS_API_HOSTNAME = '127.0.0.1';
    process.env.WORKOS_API_HTTPS = 'false';
    process.env.WORKOS_API_PORT = String(port);

    vi.resetModules();
    ({ updateSession } = await import('./session.js'));
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const key of ENV_KEYS) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
  });

  async function requestWithAccessToken(accessToken: string) {
    const sealed = await sealData(
      {
        accessToken,
        refreshToken: 'refresh_token_test',
        user: TEST_USER,
      },
      { password: process.env.WORKOS_COOKIE_PASSWORD as string },
    );
    const request = new NextRequest(new URL('http://example.com/dashboard'));
    request.cookies.set('wos-session', sealed);
    return updateSession(request);
  }

  async function signUserToken(alg: string, kid: string, privateKey: CryptoKey) {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ sid: 'session_123', auth_time: now })
      .setProtectedHeader({ alg, kid })
      .setSubject(TEST_USER.id)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
  }

  it('remains backwards compatible with a legacy RS256-only JWKS, downloaded uncached', async () => {
    const prevClientId = process.env.WORKOS_CLIENT_ID;
    process.env.WORKOS_CLIENT_ID = 'client_rs256_legacy';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      vi.resetModules();
      const { updateSession: legacyUpdateSession } = await import('./session.js');
      const rs256 = entries.get('RS256')!;
      const token = await signUserToken(rs256.alg, rs256.kid, rs256.privateKey);
      const sealed = await sealData(
        { accessToken: token, refreshToken: 'refresh_token_test', user: TEST_USER },
        { password: process.env.WORKOS_COOKIE_PASSWORD as string },
      );
      const request = new NextRequest(new URL('http://example.com/dashboard'));
      request.cookies.set('wos-session', sealed);
      const { session } = await legacyUpdateSession(request);

      expect(session.user?.id).toBe(TEST_USER.id);
      // Next 13/14 cache fetch by default; `revalidate: 0` keeps a rotated JWKS from being served stale.
      const jwksCall = fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/sso/jwks/client_rs256_legacy'));
      expect(jwksCall?.[1]).toMatchObject({ next: { revalidate: 0 } });
    } finally {
      fetchSpy.mockRestore();
      process.env.WORKOS_CLIENT_ID = prevClientId;
    }
  });

  it.each(['RS256', 'ES256', 'ES384', 'ES512', 'EdDSA'])(
    'accepts %s tokens against a mixed JWKS containing non-RSA and PQ keys',
    async (alg) => {
      const entry = entries.get(alg)!;
      const token = await signUserToken(entry.alg, entry.kid, entry.privateKey);
      const { session } = await requestWithAccessToken(token);

      expect(session.user?.id).toBe(TEST_USER.id);
    },
  );

  it.each(RSA_KEY_SIZES)('accepts an RS256 token signed by a %i-bit RSA key', async (bits) => {
    const entry = rsaSizeKeys.get(bits)!;
    // The modulus in the JWKS has the size under test, not the 2048-bit default of jose.
    expect(Buffer.from(entry.jwk.n!, 'base64url').length * 8).toBe(bits);

    const token = await signUserToken(entry.alg, entry.kid, entry.privateKey);
    const { session } = await requestWithAccessToken(token);

    expect(session.user?.id).toBe(TEST_USER.id);
  });

  it.each(RSA_KEY_SIZES)('rejects an RS256 token of a %i-bit RSA key when the signature changes', async (bits) => {
    const entry = rsaSizeKeys.get(bits)!;
    const token = await signUserToken(entry.alg, entry.kid, entry.privateKey);
    const [header, payload, signature] = token.split('.');
    const changedToken = `${header}.${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    const { session, headers } = await requestWithAccessToken(changedToken);

    expect(session.user).toBeNull();
    expect(headers.getSetCookie().some((c) => c.startsWith('wos-session=;'))).toBe(true);
  });

  it('accepts PS256 tokens signed by an RSA JWK without alg', async () => {
    const token = await signUserToken(rsaNoAlgKey.alg, rsaNoAlgKey.kid, rsaNoAlgKey.privateKey);
    const { session } = await requestWithAccessToken(token);

    expect(session.user?.id).toBe(TEST_USER.id);
  });

  it('rejects a PS256 token when the matching RSA JWK pins alg to RS256', async () => {
    // A JWK's `alg` pins the key to one algorithm, which lets WorkOS restrict algorithms per key without an SDK allowlist.
    const token = await signUserToken('PS256', 'kid-rsa-pinned-rs256', rsaNoAlgKey.privateKey);
    const { session, headers } = await requestWithAccessToken(token);

    expect(session.user).toBeNull();
    expect(headers.getSetCookie().some((c) => c.startsWith('wos-session=;'))).toBe(true);
  });

  it('verifies ML-DSA-65 tokens when the runtime supports ML-DSA', async (ctx) => {
    if (!mlDsaKey) {
      ctx.skip();
      return;
    }
    // Verification only: a sealed ML-DSA session is too large for the single wos-session cookie in a real browser.
    const token = await signUserToken(mlDsaKey.alg, mlDsaKey.kid, mlDsaKey.privateKey);
    const { session } = await requestWithAccessToken(token);

    expect(session.user?.id).toBe(TEST_USER.id);
  });

  it('rejects none and HS256 tokens as invalid tokens rather than JWKS outages', async () => {
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({ sub: TEST_USER.id, sid: 'session_123', auth_time: now, exp: now + 3600 }),
    ).toString('base64url');
    const noneToken = `${Buffer.from(JSON.stringify({ alg: 'none', kid: 'kid-rs256' })).toString('base64url')}.${payload}.`;
    const hsToken = await new SignJWT({ sid: 'session_123', auth_time: now })
      .setProtectedHeader({ alg: 'HS256', kid: 'kid-rs256' })
      .setSubject(TEST_USER.id)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(new TextEncoder().encode('super-secret-hmac-key-for-testing-only'));

    for (const token of [noneToken, hsToken]) {
      const { session, headers } = await requestWithAccessToken(token);
      expect(session.user).toBeNull();
      // Clearing wos-session proves the token was classified as invalid, not JWKS unavailable.
      expect(headers.getSetCookie().some((c) => c.startsWith('wos-session=;'))).toBe(true);
    }
  });
});
