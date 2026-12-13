import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { describe, it, before, after } from 'node:test';
import { loadConfig } from '../server/config.ts';
import { createShellApp } from '../server/app.ts';
import {
  buildStratLabDeepLink,
  buildTerminalDeepLink,
  fetchEcoSummary,
  parseStratLabSummary,
  parseTerminalSummary,
} from '../src/lib/summaryClient.ts';

const FIXTURES_DIR = path.resolve(process.cwd(), 'test/fixtures/ecosystem');

describe('Phase P1: <eco-app-switcher> web component contract (§7A)', () => {
  let server: http.Server;
  let baseUrl: string;
  let closeApp: () => void;

  before(async () => {
    const config = loadConfig({
      PORT: '0',
      ECOSYSTEM_SHELL_URL: 'http://localhost:8088',
      TERMINAL_PUBLIC_URL: 'http://localhost:5173',
      STRATLAB_PUBLIC_URL: 'http://localhost:3000',
      SHELL_DB_PATH: ':memory:',
    });
    const handle = createShellApp(config);
    closeApp = handle.close;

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
  });

  it('serves /eco/app-switcher.js under 15 KB with zero dependencies and 44x44px trigger', async () => {
    const res = await fetch(`${baseUrl}/eco/app-switcher.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/javascript/);

    const body = await res.text();
    const byteLength = Buffer.byteLength(body, 'utf8');
    assert.ok(byteLength < 15 * 1024, `Expected < 15360 bytes, got ${byteLength}`);
    assert.equal(/\bimport\s+/.test(body), false, 'Must have zero external ES imports');
    assert.ok(body.includes("customElements.define('eco-app-switcher'"));
    assert.ok(body.includes('width: 44px;'));
    assert.ok(body.includes('height: 44px;'));
    assert.ok(body.includes('/auth/me'));
    assert.ok(body.includes("credentials: 'include'"));
    assert.ok(body.includes('Home (Shell)'));
    assert.ok(body.includes('Terminal'));
    assert.ok(body.includes('StratLab-Pro'));
  });
});

describe('Phase P1: E5 summary consumer against local mock servers (200, 401, 503, malformed, timeout)', () => {
  const terminalFixture = JSON.parse(
    fs.readFileSync(path.join(FIXTURES_DIR, 'terminal-summary.json'), 'utf8'),
  );
  const stratlabFixture = JSON.parse(
    fs.readFileSync(path.join(FIXTURES_DIR, 'stratlab-summary.json'), 'utf8'),
  );

  let mode: 'ok' | '401' | '503' | 'malformed' | 'timeout' = 'ok';
  let terminalServer: http.Server;
  let stratlabServer: http.Server;
  let terminalUrl: string;
  let stratlabUrl: string;

  function createMockServer(fixture: unknown): http.Server {
    return http.createServer((req, res) => {
      if (req.url !== '/api/eco/summary') {
        res.writeHead(404).end();
        return;
      }
      if (mode === '401') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Login required', request_id: 'req-1' } }));
        return;
      }
      if (mode === '503') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'upstream_unavailable', message: 'Down', request_id: 'req-2' } }));
        return;
      }
      if (mode === 'malformed') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{not-valid-json');
        return;
      }
      if (mode === 'timeout') {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200).end('{}');
          }
        }, 500);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fixture));
    });
  }

  before(async () => {
    terminalServer = createMockServer(terminalFixture);
    stratlabServer = createMockServer(stratlabFixture);

    await Promise.all([
      new Promise<void>((resolve) => {
        terminalServer.listen(0, '127.0.0.1', () => {
          const addr = terminalServer.address() as AddressInfo;
          terminalUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      }),
      new Promise<void>((resolve) => {
        stratlabServer.listen(0, '127.0.0.1', () => {
          const addr = stratlabServer.address() as AddressInfo;
          stratlabUrl = `http://127.0.0.1:${addr.port}`;
          resolve();
        });
      }),
    ]);
  });

  after(async () => {
    await Promise.all([
      new Promise<void>((resolve) => terminalServer.close(() => resolve())),
      new Promise<void>((resolve) => stratlabServer.close(() => resolve())),
    ]);
  });

  it('parses valid 200 fixtures for Terminal and StratLab-Pro', async () => {
    mode = 'ok';
    const tRes = await fetchEcoSummary(terminalUrl, parseTerminalSummary);
    assert.equal(tRes.status, 'ok');
    if (tRes.status === 'ok') {
      assert.equal(tRes.data.service, 'terminal');
      assert.equal(tRes.data.watchlist.length, 5);
      assert.equal(tRes.data.paperDayPnl, 132.5);
    }

    const sRes = await fetchEcoSummary(stratlabUrl, parseStratLabSummary);
    assert.equal(sRes.status, 'ok');
    if (sRes.status === 'ok') {
      assert.equal(sRes.data.service, 'stratlab');
      assert.equal(sRes.data.recentBacktests.length, 3);
      assert.equal(sRes.data.fillsLast7d, 12);
    }
  });

  it('returns unauthorized on 401', async () => {
    mode = '401';
    const tRes = await fetchEcoSummary(terminalUrl, parseTerminalSummary);
    assert.equal(tRes.status, 'unauthorized');
    const sRes = await fetchEcoSummary(stratlabUrl, parseStratLabSummary);
    assert.equal(sRes.status, 'unauthorized');
  });

  it('fails soft with unavailable on 503, malformed JSON, and timeout', async () => {
    mode = '503';
    assert.equal((await fetchEcoSummary(terminalUrl, parseTerminalSummary)).status, 'unavailable');

    mode = 'malformed';
    assert.equal((await fetchEcoSummary(stratlabUrl, parseStratLabSummary)).status, 'unavailable');

    mode = 'timeout';
    const timed = await fetchEcoSummary(terminalUrl, parseTerminalSummary, { timeoutMs: 100 });
    assert.equal(timed.status, 'unavailable');
    if (timed.status === 'unavailable') {
      assert.match(timed.message, /timed out/i);
    }
  });

  it('builds E6 deep links accurately and validates PWA PNG icon dimensions', () => {
    assert.equal(
      buildTerminalDeepLink('http://localhost:5173', {
        instrumentId: 'equity:xnas:AAPL',
        tf: '4h',
      }),
      'http://localhost:5173/workspace?instrumentId=equity%3Axnas%3AAAPL&tf=4h',
    );
    assert.equal(
      buildStratLabDeepLink('http://localhost:3000', 'backtests', { backtestId: '42' }),
      'http://localhost:3000/research/backtests?backtestId=42',
    );

    const checkPngDims = (file: string, expected: number) => {
      const buf = fs.readFileSync(path.resolve(process.cwd(), 'public', file));
      assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      assert.equal(buf.readUInt32BE(16), expected);
      assert.equal(buf.readUInt32BE(20), expected);
    };

    checkPngDims('pwa-192x192.png', 192);
    checkPngDims('pwa-512x512.png', 512);
    checkPngDims('pwa-maskable-512x512.png', 512);
    checkPngDims('apple-touch-icon.png', 180);
  });
});
