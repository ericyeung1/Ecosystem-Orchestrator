import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import * as yaml from 'js-yaml';
import { computeBarsContentDigest } from '../scripts/smoke-ecosystem.mjs';
import { createBackup, restoreBackup, verifyBackup } from '../scripts/backup-ecosystem.mjs';

const execFileAsync = promisify(execFile);

describe('Phase P2: docker-compose.ecosystem.yml contract validation', () => {
  it('parses cleanly and enforces separate host/port and Literouter isolation rules', () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'docker-compose.ecosystem.yml'), 'utf8');
    const doc = yaml.load(raw) as Record<string, any>;

    assert.ok(doc && typeof doc === 'object');
    assert.ok(doc.services);

    const services = doc.services;
    for (const expected of ['ecosystem-shell', 'terminal', 'stratlab', 'stratlab-worker', 'literouter']) {
      assert.ok(services[expected], `Missing service ${expected}`);
    }

    // Literouter inference (18440) must NEVER be published on host ports; admin (18430) must be loopback-only
    const lrPorts: string[] = services.literouter.ports || [];
    assert.deepEqual(lrPorts, ['127.0.0.1:18430:18430']);
    assert.deepEqual(services.literouter.expose, ['18440']);

    // Contract env var wiring
    assert.equal(services.terminal.environment.LITEROUTE_BASE_URL, 'http://literouter:18440');
    assert.equal(services.stratlab.environment.LITEROUTE_BASE_URL, 'http://literouter:18440');
    assert.equal(services.terminal.environment.TERMINAL_SERVICE_SCOPES, 'bars.export,smart-money.snapshot.read');
    assert.equal(services.stratlab.environment.STRATLAB_SERVICE_SCOPES, 'journal.fills.write,signals.overlay.read');
  });
});

describe('Phase P2: smoke-ecosystem.mjs & E1 canonical contentDigest vector', () => {
  it('matches the exact §7 E1 / §10 bars-export.json SHA-256 test vector', () => {
    const barsFixture = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'test/fixtures/ecosystem/bars-export.json'), 'utf8'),
    );
    const digest = computeBarsContentDigest(barsFixture.bars);
    assert.equal(
      digest,
      'sha256:b0675fd1f80b31fcb9af769c007d80d0ffca331bca5a1c476c61a3b3210c2245',
    );
    assert.equal(digest, barsFixture.contentDigest);
  });

  it('passes scripts/smoke-ecosystem.mjs --mock end-to-end', async () => {
    const { stdout } = await execFileAsync(
      process.execPath,
      [path.resolve(process.cwd(), 'scripts/smoke-ecosystem.mjs'), '--mock'],
      { cwd: process.cwd() },
    );
    assert.match(stdout, /All mock ecosystem smoke checks passed\./);
  });
});

describe('Phase P2: backup-ecosystem.mjs coordinated backup, verify, and restore', () => {
  it('backs up, verifies SHA-256 manifest, detects tampering, and restores cleanly', () => {
    const rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-backup-p2-'));
    try {
      const srcShell = path.join(rootTmp, 'src/shell');
      const srcTerminal = path.join(rootTmp, 'src/terminal');
      const srcStratlab = path.join(rootTmp, 'src/stratlab');
      const srcLiterouter = path.join(rootTmp, 'src/literouter');
      for (const dir of [srcShell, srcTerminal, srcStratlab, srcLiterouter]) {
        fs.mkdirSync(dir, { recursive: true });
      }

      fs.writeFileSync(path.join(srcShell, 'shell.sqlite'), 'sqlite-bytes-shell');
      fs.writeFileSync(path.join(srcTerminal, 'alerts.json'), '{"alerts":4}');
      fs.writeFileSync(path.join(srcStratlab, 'journal.db'), 'journal-bytes');
      fs.writeFileSync(path.join(srcLiterouter, 'keys.json'), '{"keys":2}');

      const bundleDir = path.join(rootTmp, 'bundle');
      const { manifest } = createBackup({
        outDir: bundleDir,
        serviceDirs: {
          shell: srcShell,
          terminal: srcTerminal,
          stratlab: srcStratlab,
          literouter: srcLiterouter,
        },
      });
      assert.equal(manifest.contractVersion, '1.0.0');
      assert.equal((manifest.services as Record<string, { fileCount: number }>).shell.fileCount, 1);

      const verified = verifyBackup(bundleDir);
      assert.equal(verified.ok, true);

      // Restore to fresh target directories
      const dstShell = path.join(rootTmp, 'dst/shell');
      const dstTerminal = path.join(rootTmp, 'dst/terminal');
      const restored = restoreBackup({
        bundleDir,
        serviceDirs: { shell: dstShell, terminal: dstTerminal },
      });
      assert.equal(restored.restoredCount, 2);
      assert.equal(fs.readFileSync(path.join(dstShell, 'shell.sqlite'), 'utf8'), 'sqlite-bytes-shell');
      assert.equal(fs.readFileSync(path.join(dstTerminal, 'alerts.json'), 'utf8'), '{"alerts":4}');

      // Tamper with a backed-up file and confirm verification fails
      fs.writeFileSync(path.join(bundleDir, 'shell/shell.sqlite'), 'corrupted');
      const tampered = verifyBackup(bundleDir);
      assert.equal(tampered.ok, false);
      assert.match(tampered.errors[0], /Checksum mismatch/);
    } finally {
      fs.rmSync(rootTmp, { recursive: true, force: true });
    }
  });
});
