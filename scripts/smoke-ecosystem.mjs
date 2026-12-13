#!/usr/bin/env node
/**
 * Ecosystem End-to-End Smoke Verification (v1.0.0)
 *
 * Modes:
 *   node scripts/smoke-ecosystem.mjs --mock   # Runs against local fixture-backed mock servers
 *   node scripts/smoke-ecosystem.mjs          # Runs against live services configured via env vars
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FIXTURES_DIR = path.join(ROOT, 'test/fixtures/ecosystem');

const CONTRACT_VERSION = '1.0.0';

/**
 * Canonical JSON serialization per ECOSYSTEM_CONTRACTS.md §7 E1:
 * Object keys sorted lexicographically at every level, no whitespace.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
  return `{${entries.join(',')}}`;
}

export function computeBarsContentDigest(bars) {
  const hash = crypto.createHash('sha256').update(canonicalJson(bars), 'utf8').digest('hex');
  return `sha256:${hash}`;
}

function loadFixture(name) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function createEd25519TestPair() {
  const pair = crypto.generateKeyPairSync('ed25519');
  return {
    privateKeyPem: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKeyPem: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
}

function signSimpleEdJwt(claims, privateKeyPem, kid = 'eco-smoke-1') {
  const h = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid })).toString('base64url');
  const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const input = `${h}.${p}`;
  const sig = crypto
    .sign(null, Buffer.from(input, 'utf8'), crypto.createPrivateKey(privateKeyPem))
    .toString('base64url');
  return `${input}.${sig}`;
}

function verifySimpleEdJwt(token, publicKeyPem, expectedAud) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  const sig = Buffer.from(s, 'base64url');
  if (sig.length !== 64 || sig.toString('base64url') !== s) return null;
  const ok = crypto.verify(
    null,
    Buffer.from(`${h}.${p}`, 'utf8'),
    crypto.createPublicKey(publicKeyPem),
    sig,
  );
  if (!ok) return null;
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  if (claims.iss !== 'ecosystem-shell') return null;
  if (expectedAud && (!Array.isArray(claims.aud) || !claims.aud.includes(expectedAud))) return null;
  return claims;
}

function extractCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

async function listenRandom(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return `http://127.0.0.1:${addr.port}`;
}

async function startMockEcosystem() {
  const barsFixture = loadFixture('bars-export.json');
  const signalsFixture = loadFixture('signals-overlay.json');
  const terminalSummaryFixture = loadFixture('terminal-summary.json');
  const stratlabSummaryFixture = loadFixture('stratlab-summary.json');

  const keys = createEd25519TestPair();
  const ownerSub = 'owner';
  const ownerPassword = 'SmokeTestPassword!2026';
  const terminalToken = 'mock-terminal-service-token';
  const stratlabKey = 'mock-stratlab-service-key';
  const literouteTerminalKey = 'lgw_mock_terminal_key';
  const literouteStratlabKey = 'lgw_mock_stratlab_key';

  const seenFills = new Set();

  // Mock Shell
  const shellServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ service: 'shell', contractVersion: CONTRACT_VERSION }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/eco/app-switcher.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end("customElements.define('eco-app-switcher', class extends HTMLElement {});");
      return;
    }
    if (req.method === 'POST' && url.pathname === '/auth/login') {
      const body = await readJsonBody(req);
      if (body.password !== ownerPassword) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Bad credentials', request_id: crypto.randomUUID() } }));
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const token = signSimpleEdJwt(
        {
          iss: 'ecosystem-shell',
          aud: ['terminal', 'stratlab'],
          sub: ownerSub,
          name: 'Owner',
          roles: ['owner'],
          sid: crypto.randomUUID(),
          iat: now,
          exp: now + 3600,
        },
        keys.privateKeyPem,
      );
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': `eco_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax`,
      });
      res.end(JSON.stringify({ ok: true, user: { sub: ownerSub, name: 'Owner', roles: ['owner'] }, redirectTo: '/' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/auth/me') {
      const token = extractCookie(req.headers.cookie, 'eco_session');
      const claims = verifySimpleEdJwt(token, keys.publicKeyPem);
      if (!claims) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Invalid cookie', request_id: crypto.randomUUID() } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ sub: claims.sub, name: claims.name, roles: claims.roles }));
      return;
    }
    res.writeHead(404).end();
  });

  // Mock Terminal
  const terminalServer = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ service: 'terminal', version: '1.0.0', contractVersion: CONTRACT_VERSION }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/eco/summary') {
      const token = extractCookie(req.headers.cookie, 'eco_session');
      if (!verifySimpleEdJwt(token, keys.publicKeyPem, 'terminal')) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'No session', request_id: crypto.randomUUID() } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(terminalSummaryFixture));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/export/bars') {
      if (req.headers.authorization !== `Bearer ${terminalToken}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Invalid token', request_id: crypto.randomUUID() } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(barsFixture));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/modules/smart-money/snapshots') {
      if (req.headers.authorization !== `Bearer ${terminalToken}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Invalid token', request_id: crypto.randomUUID() } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          snapshots: [
            {
              id: 'snap-1',
              instrumentId: 'equity:xnas:AAPL',
              available_at: '2026-12-12T00:00:00Z',
              score: 0.71,
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  // Mock StratLab-Pro
  const stratlabServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ service: 'stratlab', version: '1.0.0', contractVersion: CONTRACT_VERSION }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/eco/summary') {
      const token = extractCookie(req.headers.cookie, 'eco_session');
      if (!verifySimpleEdJwt(token, keys.publicKeyPem, 'stratlab')) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'No session', request_id: crypto.randomUUID() } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(stratlabSummaryFixture));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/signals/overlay') {
      if (req.headers.authorization !== `Bearer ${stratlabKey}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Invalid key', request_id: crypto.randomUUID() } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(signalsFixture));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/journal/fills') {
      if (req.headers.authorization !== `Bearer ${stratlabKey}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Invalid key', request_id: crypto.randomUUID() } }));
        return;
      }
      const body = await readJsonBody(req);
      let accepted = 0;
      let duplicates = 0;
      const rejected = [];
      for (const fill of body.fills || []) {
        if (fill.source === 'live') {
          rejected.push({
            fillId: fill.fillId,
            code: 'live_not_enabled',
            message: 'Live fills are disabled in contract v1.0.0',
          });
          continue;
        }
        if (seenFills.has(fill.fillId)) {
          duplicates += 1;
        } else {
          seenFills.add(fill.fillId);
          accepted += 1;
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ accepted, duplicates, rejected }));
      return;
    }
    res.writeHead(404).end();
  });

  // Mock Literouter
  const literouterServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && (url.pathname === '/health/live' || url.pathname === '/health/ready')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    const auth = req.headers.authorization;
    const isTerminalKey = auth === `Bearer ${literouteTerminalKey}`;
    const isStratlabKey = auth === `Bearer ${literouteStratlabKey}`;
    if (!isTerminalKey && !isStratlabKey) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'invalid_api_key', type: 'authentication_error', message: 'Bad key', request_id: crypto.randomUUID() } }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/models') {
      const models = isTerminalKey
        ? ['terminal-assistant', 'terminal-fast', 'terminal-deep']
        : ['research-assistant', 'strategy-drafter', 'fast-research'];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: models.map((id) => ({ id, object: 'model' })) }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      const body = await readJsonBody(req);
      const allowed = isTerminalKey
        ? ['terminal-assistant', 'terminal-fast', 'terminal-deep']
        : ['research-assistant', 'strategy-drafter', 'fast-research'];
      if (!allowed.includes(body.model)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'alias_not_allowed', type: 'permission_error', message: 'Alias denied', request_id: crypto.randomUUID() } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: `chatcmpl-${crypto.randomUUID()}`,
          object: 'chat.completion',
          model: body.model,
          choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  const [shellUrl, terminalBaseUrl, stratlabBaseUrl, literouteBaseUrl] = await Promise.all([
    listenRandom(shellServer),
    listenRandom(terminalServer),
    listenRandom(stratlabServer),
    listenRandom(literouterServer),
  ]);

  return {
    env: {
      shellUrl,
      terminalBaseUrl,
      stratlabBaseUrl,
      literouteBaseUrl,
      ownerSub,
      ownerPassword,
      terminalToken,
      stratlabKey,
      literouteTerminalKey,
      literouteStratlabKey,
    },
    close: async () => {
      await Promise.all([
        new Promise((r) => shellServer.close(r)),
        new Promise((r) => terminalServer.close(r)),
        new Promise((r) => stratlabServer.close(r)),
        new Promise((r) => literouterServer.close(r)),
      ]);
    },
  };
}

export async function runSmokeChecks(cfg) {
  const reqId = crypto.randomUUID();
  const serviceHeaders = (token) => ({
    Authorization: `Bearer ${token}`,
    'X-Request-Id': reqId,
    'X-App-User-Id': cfg.ownerSub,
    Accept: 'application/json',
  });

  const results = [];
  const step = async (name, fn) => {
    await fn();
    results.push({ name, status: 'pass' });
    console.log(`[PASS] ${name}`);
  };

  // 1. Health & contractVersion checks
  await step('E7 Health endpoints report contractVersion 1.0.0', async () => {
    const shellHealth = await (await fetch(`${cfg.shellUrl}/healthz`)).json();
    assert.equal(shellHealth.service, 'shell');
    assert.equal(shellHealth.contractVersion, CONTRACT_VERSION);

    const termHealth = await (await fetch(`${cfg.terminalBaseUrl}/api/health`)).json();
    assert.equal(termHealth.contractVersion, CONTRACT_VERSION);

    const labHealth = await (await fetch(`${cfg.stratlabBaseUrl}/api/health`)).json();
    assert.equal(labHealth.contractVersion, CONTRACT_VERSION);

    const lrLive = await fetch(`${cfg.literouteBaseUrl}/health/live`);
    const lrReady = await fetch(`${cfg.literouteBaseUrl}/health/ready`);
    assert.equal(lrLive.status, 200);
    assert.equal(lrReady.status, 200);
  });

  // 2. App Switcher asset check
  await step('§7A /eco/app-switcher.js served under 15 KB', async () => {
    const res = await fetch(`${cfg.shellUrl}/eco/app-switcher.js`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(Buffer.byteLength(text, 'utf8') < 15 * 1024);
    assert.ok(text.includes('eco-app-switcher'));
  });

  // 3. SSO eco_session across Shell, Terminal, and StratLab-Pro
  let ecoCookie = '';
  await step('§2 & E5 eco_session SSO login works across Shell, Terminal, and StratLab-Pro', async () => {
    const loginRes = await fetch(`${cfg.shellUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Request-Id': reqId },
      body: JSON.stringify({ username: cfg.ownerSub, password: cfg.ownerPassword }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') || '';
    ecoCookie = setCookie.split(';')[0];
    assert.ok(ecoCookie.startsWith('eco_session='));

    const meRes = await fetch(`${cfg.shellUrl}/auth/me`, { headers: { Cookie: ecoCookie } });
    assert.equal(meRes.status, 200);
    const me = await meRes.json();
    assert.equal(me.sub, cfg.ownerSub);

    const termSum = await fetch(`${cfg.terminalBaseUrl}/api/eco/summary`, {
      headers: { Cookie: ecoCookie },
    });
    assert.equal(termSum.status, 200);
    assert.equal((await termSum.json()).service, 'terminal');

    const labSum = await fetch(`${cfg.stratlabBaseUrl}/api/eco/summary`, {
      headers: { Cookie: ecoCookie },
    });
    assert.equal(labSum.status, 200);
    assert.equal((await labSum.json()).service, 'stratlab');
  });

  // 4. Literouter alias routing & allowlist enforcement
  await step('§5 Literouter alias routing & allowlist checks', async () => {
    const termModels = await fetch(`${cfg.literouteBaseUrl}/v1/models`, {
      headers: serviceHeaders(cfg.literouteTerminalKey),
    });
    assert.equal(termModels.status, 200);

    const termChat = await fetch(`${cfg.literouteBaseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { ...serviceHeaders(cfg.literouteTerminalKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'terminal-assistant',
        messages: [{ role: 'user', content: 'ping' }],
      }),
    });
    assert.equal(termChat.status, 200);

    const labChat = await fetch(`${cfg.literouteBaseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { ...serviceHeaders(cfg.literouteStratlabKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'research-assistant',
        messages: [{ role: 'user', content: 'ping' }],
      }),
    });
    assert.equal(labChat.status, 200);

    // Cross-consumer alias should be denied with 403 alias_not_allowed
    const denied = await fetch(`${cfg.literouteBaseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { ...serviceHeaders(cfg.literouteTerminalKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'research-assistant',
        messages: [{ role: 'user', content: 'should fail' }],
      }),
    });
    assert.equal(denied.status, 403);
    const deniedBody = await denied.json();
    assert.equal(deniedBody.error.code, 'alias_not_allowed');
  });

  // 5. E1 Terminal /api/export/bars + contentDigest verification
  await step('E1 Terminal /api/export/bars + SHA-256 canonical contentDigest', async () => {
    const params = new URLSearchParams({
      instrumentId: 'equity:xnas:AAPL',
      interval: '1d',
      from: '2026-12-10T00:00:00Z',
      to: '2026-12-12T00:00:00Z',
    });
    const res = await fetch(`${cfg.terminalBaseUrl}/api/export/bars?${params}`, {
      headers: serviceHeaders(cfg.terminalToken),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.schemaVersion, 1);
    assert.equal(body.provenanceClass, 'REAL');
    assert.equal(computeBarsContentDigest(body.bars), body.contentDigest);
  });

  // 6. E2 Terminal Smart Money snapshots
  await step('E2 Terminal /api/modules/smart-money/snapshots export', async () => {
    const res = await fetch(`${cfg.terminalBaseUrl}/api/modules/smart-money/snapshots`, {
      headers: serviceHeaders(cfg.terminalToken),
    });
    assert.equal(res.status, 200);
  });

  // 7. E3 StratLab /api/signals/overlay
  await step('E3 StratLab /api/signals/overlay read', async () => {
    const params = new URLSearchParams({
      instrumentId: 'equity:xnas:AAPL',
      from: '2026-12-10T00:00:00Z',
      to: '2026-12-12T00:00:00Z',
    });
    const res = await fetch(`${cfg.stratlabBaseUrl}/api/signals/overlay?${params}`, {
      headers: serviceHeaders(cfg.stratlabKey),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.schemaVersion, 1);
    assert.ok(Array.isArray(body.signals));
  });

  // 8. E4 Terminal -> StratLab /api/journal/fills idempotency & §8 live rejection
  await step('E4 & §8 StratLab /api/journal/fills idempotency and live_not_enabled rejection', async () => {
    const fillsReq = loadFixture('fills-request.json');
    const postFill = async (payload) =>
      fetch(`${cfg.stratlabBaseUrl}/api/journal/fills`, {
        method: 'POST',
        headers: { ...serviceHeaders(cfg.stratlabKey), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

    const first = await postFill(fillsReq);
    assert.equal(first.status, 200);
    const firstJson = await first.json();
    assert.equal(firstJson.accepted, 1);
    assert.equal(firstJson.duplicates, 0);

    const second = await postFill(fillsReq);
    assert.equal(second.status, 200);
    const secondJson = await second.json();
    assert.equal(secondJson.accepted, 0);
    assert.equal(secondJson.duplicates, 1);

    const liveAttempt = {
      schemaVersion: 1,
      fills: [
        {
          ...fillsReq.fills[0],
          fillId: crypto.randomUUID(),
          source: 'live',
        },
      ],
    };
    const liveRes = await postFill(liveAttempt);
    const liveBody = await liveRes.json();
    if (liveRes.status === 422) {
      assert.equal(liveBody.error?.code, 'live_not_enabled');
    } else {
      assert.equal(liveRes.status, 200);
      assert.equal(liveBody.rejected?.[0]?.code, 'live_not_enabled');
    }
  });

  return results;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isCli) {
  const isMock = process.argv.includes('--mock');
  if (isMock) {
    const mocks = await startMockEcosystem();
    try {
      await runSmokeChecks(mocks.env);
      console.log('All mock ecosystem smoke checks passed.');
    } finally {
      await mocks.close();
    }
  } else {
    const cfg = {
      shellUrl: (process.env.ECOSYSTEM_SHELL_URL || 'http://localhost:8088').replace(/\/+$/, ''),
      terminalBaseUrl: (process.env.TERMINAL_BASE_URL || 'http://localhost:5173').replace(/\/+$/, ''),
      stratlabBaseUrl: (process.env.STRATLAB_BASE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
      literouteBaseUrl: (process.env.LITEROUTE_BASE_URL || 'http://127.0.0.1:18440').replace(/\/+$/, ''),
      ownerSub: process.env.ECOSYSTEM_OWNER_SUB || 'owner',
      ownerPassword: process.env.ECOSYSTEM_OWNER_PASSWORD || '',
      terminalToken: process.env.TERMINAL_SERVICE_TOKEN || '',
      stratlabKey: process.env.STRATLAB_SERVICE_KEY || '',
      literouteTerminalKey: process.env.LITEROUTE_API_KEY || '',
      literouteStratlabKey: process.env.LITEROUTE_SERVICE_KEY || '',
    };
    if (!cfg.ownerPassword || !cfg.terminalToken || !cfg.stratlabKey) {
      console.error(
        'Missing live credentials. Provide ECOSYSTEM_OWNER_PASSWORD, TERMINAL_SERVICE_TOKEN, STRATLAB_SERVICE_KEY, LITEROUTE_API_KEY, LITEROUTE_SERVICE_KEY — or run with --mock.',
      );
      process.exit(1);
    }
    await runSmokeChecks(cfg);
    console.log('All live ecosystem smoke checks passed.');
  }
}
