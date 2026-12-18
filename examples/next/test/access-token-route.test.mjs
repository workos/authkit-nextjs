import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { sealData } from 'iron-session';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const root = resolve(appDir, '../..');
const clientId = 'client_example_test';
const password = 'example-test-cookie-password-0123456789';
const user = {
  object: 'user',
  id: 'user_example_test',
  email: 'test@example.com',
  email_verified: true,
  first_name: 'Example',
  last_name: 'Test',
  profile_picture_url: null,
  created_at: '2024-01-01T00:00:00.000Z',
  updated_at: '2024-01-01T00:00:00.000Z',
  metadata: {},
};
let next;
let nextLog = '';
let api;
let origin;
let privateKey;
let exchanges = 0;
let expectedRefreshToken;

async function token(seconds) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sid: 'session_example_test', auth_time: now - 60 })
    .setProtectedHeader({ alg: 'ES256', kid: 'example-test' })
    .setSubject(user.id)
    .setIssuedAt(now)
    .setExpirationTime(now + seconds)
    .sign(privateKey);
}

async function sessionCookie(seconds) {
  expectedRefreshToken = 'fake-refresh-token';
  const value = await sealData(
    { accessToken: await token(seconds), refreshToken: expectedRefreshToken, user },
    { password },
  );
  return `wos-session=${value}`;
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

function close(server) {
  return new Promise((done) => server.close(done));
}

function stopNext() {
  if (!next?.pid || next.exitCode !== null || next.signalCode !== null) return;
  try {
    process.kill(-next.pid, 'SIGTERM'); // Next starts its server in a child process.
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

for (const [signal, exitCode] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
]) {
  process.once(signal, () => {
    stopNext();
    process.exit(exitCode);
  });
}
process.once('exit', stopNext);

after(async () => {
  const stopped = next && next.exitCode === null && next.signalCode === null ? once(next, 'exit') : undefined;
  stopNext();
  if (api?.listening) await close(api);
  await stopped;
});

before(async () => {
  // Match the package's prebuild clean so emitted declarations aren't compiler inputs.
  rmSync(resolve(root, 'dist'), { force: true, recursive: true });
  const build = spawnSync(resolve(root, 'node_modules/.bin/tsc'), ['--project', 'tsconfig.app.json'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
  });
  if (build.error) throw build.error;
  assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`);

  const keys = await generateKeyPair('ES256');
  privateKey = keys.privateKey;
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'example-test', alg: 'ES256' };
  api = createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json');
    if (request.method === 'GET' && request.url === `/sso/jwks/${clientId}`) {
      response.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (request.method === 'POST' && request.url === '/user_management/authenticate') {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      if (body.grant_type === 'refresh_token' && body.client_id === clientId) {
        exchanges++;
        if (body.refresh_token !== expectedRefreshToken) {
          response.writeHead(400).end(JSON.stringify({ error: 'invalid_grant' }));
          return;
        }
        expectedRefreshToken = `fake-rotated-refresh-token-${exchanges}`;
        response.end(JSON.stringify({ user, access_token: await token(3600), refresh_token: expectedRefreshToken }));
        return;
      }
    }
    response.writeHead(404).end(JSON.stringify({ error: 'Unexpected WorkOS request' }));
  });
  const apiPort = await listen(api);
  const reservation = createServer();
  const port = await listen(reservation);
  await close(reservation);
  origin = `http://127.0.0.1:${port}`;
  next = spawn(resolve(appDir, 'node_modules/.bin/next'), ['dev', '--webpack', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: appDir,
    detached: true,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_WORKOS_REDIRECT_URI: `${origin}/callback`,
      WORKOS_API_HOSTNAME: '127.0.0.1',
      WORKOS_API_PORT: String(apiPort),
      WORKOS_API_HTTPS: 'false',
      WORKOS_CLIENT_ID: clientId,
      WORKOS_API_KEY: 'sk_test_example_not_a_real_key',
      WORKOS_COOKIE_PASSWORD: password,
      WORKOS_COOKIE_NAME: 'wos-session',
      WORKOS_COOKIE_DOMAIN: '',
      WORKOS_ISSUER: '',
    },
  });
  for (const stream of [next.stdout, next.stderr]) {
    stream.on('data', (chunk) => {
      nextLog = (nextLog + chunk).slice(-6000);
    });
  }
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline && next.exitCode === null) {
    const result = await fetch(`${origin}/api/auth/access-token`, { signal: AbortSignal.timeout(2000) }).catch(
      () => undefined,
    );
    if (result?.ok) return;
    await sleep(250);
  }
  assert.fail(`Next.js did not serve the access-token route:\n${nextLog}`);
});

async function post(headers = {}) {
  return fetch(`${origin}/api/auth/access-token`, {
    method: 'POST',
    headers: { 'Sec-Fetch-Site': 'same-origin', Origin: origin, ...headers },
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
}

async function assertEmptyPost(response) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.deepEqual(await response.json(), {});
}

test('cross-site POST is forbidden before any exchange or cookie write', async () => {
  const before = exchanges;
  const response = await post({
    'Sec-Fetch-Site': 'cross-site',
    Origin: 'https://other.example',
    Cookie: await sessionCookie(20),
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'Forbidden' });
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.equal(exchanges - before, 0);
});

test('malformed session cookie returns an empty no-store response without changing cookies', async () => {
  const before = exchanges;
  await assertEmptyPost(await post({ Cookie: 'wos-session=malformed-seal' }));
  assert.equal(exchanges - before, 0);
});

test('same-origin signed-out POST returns an empty no-store response', async () => {
  const before = exchanges;
  await assertEmptyPost(await post());
  assert.equal(exchanges - before, 0);
});

test('proxy and route together exchange exactly once with 20 seconds left', async (t) => {
  const before = exchanges;
  const response = await post({ Cookie: await sessionCookie(20) });
  assert.equal(response.status, 200, nextLog);
  assert.ok((await response.json()).accessToken);
  assert.equal(exchanges - before, 1);
  assert.equal(response.headers.getSetCookie().filter((cookie) => cookie.startsWith('wos-session=')).length, 1);
  t.diagnostic(`refresh exchanges: ${exchanges - before}`);
});

for (const seconds of [20, -1]) {
  test(`a GET recheck with ${seconds} seconds left does not exchange or change cookies`, async () => {
    const before = exchanges;
    const cookie = await sessionCookie(seconds);
    expectedRefreshToken = undefined; // Simulate a rejected grant.
    const rejected = await post({ Cookie: cookie });
    assert.equal(rejected.status, 401);
    assert.equal(exchanges - before, 1);

    const recheck = await fetch(`${origin}/api/auth/access-token`, {
      headers: { Cookie: cookie },
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(recheck.status, 200);
    assert.equal(exchanges - before, 1);
    assert.equal(recheck.headers.getSetCookie().length, 0);
    const body = await recheck.json();
    if (seconds > 0) assert.ok(body.accessToken);
    else assert.deepEqual(body, {});
  });
}

test('the next POST uses the rotated session cookie', async () => {
  const before = exchanges;
  const first = await post({ Cookie: await sessionCookie(20) });
  assert.equal(first.status, 200);
  const setCookie = first.headers.getSetCookie().find((cookie) => cookie.startsWith('wos-session='));
  assert.ok(setCookie);

  const second = await post({ Cookie: setCookie.split(';')[0] });
  assert.equal(second.status, 200, 'the stub rejected the refresh token in the replacement cookie');
  assert.ok((await second.json()).accessToken);
  assert.equal(exchanges - before, 2);
});
