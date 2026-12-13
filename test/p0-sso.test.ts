import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { buildAllowedOrigins, loadConfig, validateReturnTo } from '../server/config.ts';
import { signEcoSession, verifyEcoSession, type EcoSessionClaims } from '../server/jwt.ts';
import { createShellApp } from '../server/app.ts';

// Shared test vectors from docs/ECOSYSTEM_CONTRACTS.md §2.4 (TEST ONLY)
const TEST_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAeRm4I60kQEodPckYnYyuYEvXFcsdf5yJKgXZoCPuR+Q=
-----END PUBLIC KEY-----`;

const TEST_PRIVATE_KEY = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIBdtT+EITJxGS55G32wMxxEn4UMmb4nV1xgmyfuzsoCH
-----END PRIVATE KEY-----`;

const VECTOR_VALID =
  'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCIsImtpZCI6ImVjby10ZXN0LTEifQ.eyJpc3MiOiJlY29zeXN0ZW0tc2hlbGwiLCJhdWQiOlsidGVybWluYWwiLCJzdHJhdGxhYiJdLCJzdWIiOiJvd25lciIsIm5hbWUiOiJPd25lciIsInJvbGVzIjpbIm93bmVyIl0sInNpZCI6InRlc3Qtc2Vzc2lvbi0xIiwiaWF0IjoxNzY1MDAwMDAwLCJleHAiOjQxMDI0NDQ4MDB9.8da-mniwLNELlU3hNU6llkvxn0k8s6i8Fi50ggkOPNy6A36BJUzvVpZuW6CzHcUNQlexZiJXKvWi6wjtMCMFAQ';

const VECTOR_EXPIRED =
  'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCIsImtpZCI6ImVjby10ZXN0LTEifQ.eyJpc3MiOiJlY29zeXN0ZW0tc2hlbGwiLCJhdWQiOlsidGVybWluYWwiLCJzdHJhdGxhYiJdLCJzdWIiOiJvd25lciIsIm5hbWUiOiJPd25lciIsInJvbGVzIjpbIm93bmVyIl0sInNpZCI6InRlc3Qtc2Vzc2lvbi0xIiwiaWF0IjoxNzY1MDAwMDAwLCJleHAiOjE3NjUwMDM2MDB9.L90TrpVVYTdmsfy15oKdPtXPXkVqtr7e7mTWQdMQcMlaaIe_etbDMw1TNF624bbb-UMuo9RtKWYWNyVDqNv6DA';

const VECTOR_WRONGAUD =
  'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCIsImtpZCI6ImVjby10ZXN0LTEifQ.eyJpc3MiOiJlY29zeXN0ZW0tc2hlbGwiLCJhdWQiOlsib3RoZXIiXSwic3ViIjoib3duZXIiLCJuYW1lIjoiT3duZXIiLCJyb2xlcyI6WyJvd25lciJdLCJzaWQiOiJ0ZXN0LXNlc3Npb24tMSIsImlhdCI6MTc2NTAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.dTcd839T1ip1J3rHxbyck45hkAaEO-Z7d0guz6Jka5IDnMDpKJlpYgAD_djTUnup525RAhvQa5ZeV8k42pwHDA';

describe('Phase P0: Ed25519 JWT contract vectors (§2.4)', () => {
  it('verifies the VALID vector and extracts sub=owner', () => {
    const res = verifyEcoSession(VECTOR_VALID, {
      publicKeys: [TEST_PUBLIC_KEY],
      expectedAud: 'terminal',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.claims.sub, 'owner');
      assert.equal(res.claims.iss, 'ecosystem-shell');
      assert.deepEqual(res.claims.aud, ['terminal', 'stratlab']);
      assert.equal(res.header.kid, 'eco-test-1');
    }
  });

  it('signs the §2.4 VALID claims with the test private key and verifies with the test public key', () => {
    const claims: EcoSessionClaims = {
      iss: 'ecosystem-shell',
      aud: ['terminal', 'stratlab'],
      sub: 'owner',
      name: 'Owner',
      roles: ['owner'],
      sid: 'test-session-1',
      iat: 1765000000,
      exp: 4102444800,
    };

    const signed = signEcoSession(claims, TEST_PRIVATE_KEY, 'eco-test-1');
    assert.equal(signed, VECTOR_VALID);

    const verifiedTerminal = verifyEcoSession(signed, {
      publicKeys: [TEST_PUBLIC_KEY],
      expectedAud: 'terminal',
    });
    assert.equal(verifiedTerminal.ok, true);

    const verifiedStratlab = verifyEcoSession(signed, {
      publicKeys: [TEST_PUBLIC_KEY],
      expectedAud: 'stratlab',
    });
    assert.equal(verifiedStratlab.ok, true);
  });

  it('rejects EXPIRED vector', () => {
    const res = verifyEcoSession(VECTOR_EXPIRED, {
      publicKeys: [TEST_PUBLIC_KEY],
      expectedAud: 'terminal',
      nowSec: 1765003700,
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'token_expired');
  });

  it('rejects WRONGAUD vector', () => {
    const res = verifyEcoSession(VECTOR_WRONGAUD, {
      publicKeys: [TEST_PUBLIC_KEY],
      expectedAud: 'terminal',
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'wrong_audience');
  });

  it('rejects VALID token with last signature character tampered', () => {
    const lastChar = VECTOR_VALID.slice(-1);
    const replacement = lastChar === 'Q' ? 'R' : 'Q';
    const tampered = VECTOR_VALID.slice(0, -1) + replacement;

    const res = verifyEcoSession(tampered, {
      publicKeys: [TEST_PUBLIC_KEY],
      expectedAud: 'terminal',
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'invalid_signature');
  });
});

describe('Phase P0: returnTo exact origin allowlist (§2.2)', () => {
  const allowed = buildAllowedOrigins({
    shellUrl: 'http://localhost:8088',
    terminalPublicUrl: 'http://localhost:5173',
    stratlabPublicUrl: 'https://lab.example.com',
  });

  it('accepts approved origins and preserves paths/queries', () => {
    assert.equal(
      validateReturnTo('http://localhost:5173/workspace?instrumentId=equity:xnas:AAPL', allowed),
      'http://localhost:5173/workspace?instrumentId=equity:xnas:AAPL',
    );
    assert.equal(
      validateReturnTo('https://lab.example.com/research/strategies', allowed),
      'https://lab.example.com/research/strategies',
    );
  });

  it('rejects unapproved origins, scheme smuggling, and prefix spoofing', () => {
    assert.equal(validateReturnTo('https://evil.example.com/', allowed), null);
    assert.equal(validateReturnTo('http://localhost:5173.evil.com/', allowed), null);
    assert.equal(validateReturnTo('https://lab.example.com.attacker.test/', allowed), null);
    assert.equal(validateReturnTo('javascript:alert(1)', allowed), null);
    assert.equal(validateReturnTo('data:text/html,<script>alert(1)</script>', allowed), null);
    assert.equal(validateReturnTo('//evil.example.com', allowed), null);
  });
});

describe('Phase P0: Shell HTTP endpoints & SQLite WAL auth store', () => {
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;
  let closeApp: () => void;
  let journalMode: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-shell-p0-'));
    const dbPath = path.join(tmpDir, 'shell.sqlite');
    const config = loadConfig({
      PORT: '0',
      ECOSYSTEM_SHELL_URL: 'http://localhost:8088',
      TERMINAL_PUBLIC_URL: 'http://localhost:5173',
      STRATLAB_PUBLIC_URL: 'http://localhost:3000',
      ECOSYSTEM_JWT_PRIVATE_KEY: TEST_PRIVATE_KEY,
      ECOSYSTEM_JWT_PUBLIC_KEY: TEST_PUBLIC_KEY,
      ECOSYSTEM_JWT_KID: 'eco-test-1',
      ECOSYSTEM_OWNER_SUB: 'owner',
      ECOSYSTEM_OWNER_NAME: 'Owner',
      SHELL_DB_PATH: dbPath,
      SHELL_RATE_LIMIT_MAX: '5',
      SHELL_RATE_LIMIT_WINDOW_MS: '60000',
    });

    const handle = createShellApp(config);
    closeApp = handle.close;
    journalMode = handle.store.getJournalMode();

    await new Promise<void>((resolve) => {
      server = handle.app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeApp();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('uses SQLite WAL mode and serves /healthz with contractVersion 1.0.0', async () => {
    assert.equal(journalMode.toLowerCase(), 'wal');

    const res = await fetch(`${baseUrl}/healthz`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { service: 'shell', contractVersion: '1.0.0' });

    const apiHealth = await fetch(`${baseUrl}/api/health`);
    assert.equal(apiHealth.status, 200);
    const apiBody = await apiHealth.json();
    assert.equal(apiBody.contractVersion, '1.0.0');
  });

  it('bootstraps owner once, issues valid eco_session cookie, verifies /auth/me CORS, and revokes on logout', async () => {
    // 1. Before bootstrap, config indicates bootstrapRequired = true
    const cfg1 = await (await fetch(`${baseUrl}/api/portal/config`)).json();
    assert.equal(cfg1.bootstrapRequired, true);

    // 2. Unauthenticated /auth/me returns 401 with §4 error envelope
    const unauth = await fetch(`${baseUrl}/auth/me`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.equal(unauth.headers.get('access-control-allow-credentials'), 'true');
    const unauthBody = await unauth.json();
    assert.equal(unauthBody.error.code, 'unauthorized');
    assert.ok(typeof unauthBody.error.request_id === 'string');

    // 3. Disallowed origin gets no Access-Control-Allow-Origin header
    const badCors = await fetch(`${baseUrl}/auth/me`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(badCors.headers.get('access-control-allow-origin'), null);

    // 4. First-run bootstrap
    const bootRes = await fetch(`${baseUrl}/auth/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Primary Operator',
        password: 'StrongPassword!2026',
        returnTo: 'http://localhost:5173/workspace',
      }),
    });
    assert.equal(bootRes.status, 201);
    const setCookie = bootRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /^eco_session=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const bootJson = await bootRes.json();
    assert.equal(bootJson.redirectTo, 'http://localhost:5173/workspace');

    // Second bootstrap must fail with 409
    const boot2 = await fetch(`${baseUrl}/auth/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'AnotherPassword!2026' }),
    });
    assert.equal(boot2.status, 409);

    // 5. Extract cookie and verify with test public key directly
    const cookiePair = setCookie.split(';')[0];
    const token = decodeURIComponent(cookiePair.slice('eco_session='.length));
    const verified = verifyEcoSession(token, {
      publicKeys: [TEST_PUBLIC_KEY],
      expectedAud: 'terminal',
    });
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.claims.sub, 'owner');
      assert.equal(verified.claims.name, 'Primary Operator');
    }

    // 6. GET /auth/me with cookie succeeds
    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: cookiePair, Origin: 'http://localhost:3000' },
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    const meJson = await meRes.json();
    assert.deepEqual(meJson, {
      sub: 'owner',
      name: 'Primary Operator',
      roles: ['owner'],
    });

    // 7. POST /auth/logout clears cookie, revokes session, and ignores unapproved returnTo
    const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ returnTo: 'https://evil.example.com/steal' }),
    });
    assert.equal(logoutRes.status, 200);
    const logoutJson = await logoutRes.json();
    assert.equal(logoutJson.redirectTo, '/');
    assert.match(logoutRes.headers.get('set-cookie') || '', /Max-Age=0/);

    // Reusing revoked cookie must be rejected
    const meAfterLogout = await fetch(`${baseUrl}/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meAfterLogout.status, 401);
  });

  it('enforces login credentials and rate limiting', async () => {
    // Valid login succeeds
    const okLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'owner',
        password: 'StrongPassword!2026',
        returnTo: 'https://unapproved.invalid/x',
      }),
    });
    assert.equal(okLogin.status, 200);
    const okBody = await okLogin.json();
    assert.equal(okBody.redirectTo, '/');

    // Trigger rate limit with failed attempts (rateLimitMax=5, 1 already used)
    for (let i = 0; i < 4; i++) {
      const bad = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'wrong-password' }),
      });
      assert.equal(bad.status, 401);
    }

    const throttled = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'wrong-password' }),
    });
    assert.equal(throttled.status, 429);
    assert.ok(Number(throttled.headers.get('retry-after')) >= 1);
    const throttledBody = await throttled.json();
    assert.equal(throttledBody.error.code, 'rate_limited');
  });
});
