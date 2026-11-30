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
  let rsaNoAlgKey: KeyEntry;
  let mlDsaEntry: KeyEntry | undefined;

  beforeAll(async () => {
    originalEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

    const specs: Array<{ alg: string; kid: string }> = [
      { alg: 'RS256', kid: 'kid-rs256' },
      { alg: 'ES256', kid: 'kid-es256' },
      { alg: 'ES384', kid: 'kid-es384' },
      { alg: 'ES512', kid: 'kid-es512' },
      { alg: 'EdDSA', kid: 'kid-eddsa' },
      { alg: 'Ed25519', kid: 'kid-ed25519' },
    ];

    for (const { alg, kid } of specs) {
      const { privateKey, publicKey } = await generateKeyPair(alg);
      const jwk: JWK = { ...(await exportJWK(publicKey)), kid, alg, use: 'sig' };
      entries.set(alg, { alg, kid, privateKey, jwk });
    }

    // RSA key without `alg` verifies the explicit allowlist blocks PS256 even when JWK omits alg.
    const rsaNoAlg = await generateKeyPair('PS256');
    rsaNoAlgKey = {
      alg: 'PS256',
      kid: 'kid-rsa-no-alg',
      privateKey: rsaNoAlg.privateKey,
      jwk: { ...(await exportJWK(rsaNoAlg.publicKey)), kid: 'kid-rsa-no-alg', use: 'sig' },
    };

    try {
      const mlDsa = await generateKeyPair('ML-DSA-65');
      mlDsaEntry = {
        alg: 'ML-DSA-65',
        kid: 'kid-ml-dsa-65',
        privateKey: mlDsa.privateKey,
        jwk: { ...(await exportJWK(mlDsa.publicKey)), kid: 'kid-ml-dsa-65', alg: 'ML-DSA-65', use: 'sig' },
      };
    } catch {
      // Runtime WebCrypto does not support ML-DSA-65 (e.g., Node 22); synthetic PQ key below still tests tolerance.
    }

    const rs256OnlyKeys: JWK[] = [entries.get('RS256')!.jwk];
    const jwksKeys: JWK[] = [
      ...Array.from(entries.values(), (e) => e.jwk),
      rsaNoAlgKey.jwk,
      // Include a future/unrecognized key alongside valid keys to verify JWKS parsing does not fail.
      { kty: 'AKP', alg: 'ML-DSA-87', kid: 'kid-future-pq', use: 'sig', pub: 'AAAA' } as JWK,
      ...(mlDsaEntry ? [mlDsaEntry.jwk] : []),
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
  });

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

  it('remains backwards compatible with a legacy RS256-only JWKS', async () => {
    const prevClientId = process.env.WORKOS_CLIENT_ID;
    process.env.WORKOS_CLIENT_ID = 'client_rs256_legacy';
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
    } finally {
      process.env.WORKOS_CLIENT_ID = prevClientId;
    }
  });

  it.each(['RS256', 'ES256', 'ES384', 'ES512', 'EdDSA', 'Ed25519'])(
    'accepts %s tokens against a mixed JWKS containing non-RSA and PQ keys',
    async (alg) => {
      const entry = entries.get(alg)!;
      const token = await signUserToken(entry.alg, entry.kid, entry.privateKey);
      const { session } = await requestWithAccessToken(token);

      expect(session.user?.id).toBe(TEST_USER.id);
    },
  );

  it('accepts ML-DSA-65 tokens when supported by runtime WebCrypto', async () => {
    if (!mlDsaEntry) {
      return;
    }
    const token = await signUserToken(mlDsaEntry.alg, mlDsaEntry.kid, mlDsaEntry.privateKey);
    const { session } = await requestWithAccessToken(token);

    expect(session.user?.id).toBe(TEST_USER.id);
  });

  it('rejects PS256 even when the matching RSA JWK omits alg', async () => {
    const token = await signUserToken(rsaNoAlgKey.alg, rsaNoAlgKey.kid, rsaNoAlgKey.privateKey);
    const { session } = await requestWithAccessToken(token);

    expect(session.user).toBeNull();
  });

  it('rejects alg:none and HS256 tokens', async () => {
    const now = Math.floor(Date.now() / 1000);
    const noneToken =
      Buffer.from(JSON.stringify({ alg: 'none', kid: 'kid-rs256' })).toString('base64url') +
      '.' +
      Buffer.from(JSON.stringify({ sub: TEST_USER.id, sid: 'session_123', auth_time: now, exp: now + 3600 })).toString(
        'base64url',
      ) +
      '.';
    const hsToken = await new SignJWT({ sid: 'session_123', auth_time: now })
      .setProtectedHeader({ alg: 'HS256', kid: 'kid-rs256' })
      .setSubject(TEST_USER.id)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(new TextEncoder().encode('super-secret-hmac-key-for-testing-only'));

    expect((await requestWithAccessToken(noneToken)).session.user).toBeNull();
    expect((await requestWithAccessToken(hsToken)).session.user).toBeNull();
  });
});
