#!/usr/bin/env node
/**
 * Coordinated Ecosystem Backup & Restore Orchestration (v1.0.0)
 *
 * Commands:
 *   node scripts/backup-ecosystem.mjs backup  --out ./backups/2026-12-13 --shell-data ./data/shell ...
 *   node scripts/backup-ecosystem.mjs verify  --bundle ./backups/2026-12-13
 *   node scripts/backup-ecosystem.mjs restore --bundle ./backups/2026-12-13 --shell-data ./data/shell ... [--dry-run]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTRACT_VERSION = '1.0.0';
const SERVICE_KEYS = ['shell', 'terminal', 'stratlab', 'literouter'];

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return `sha256:${hash.digest('hex')}`;
}

function ensureInside(baseDir, candidate) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedCandidate = path.resolve(candidate);
  if (
    resolvedCandidate !== resolvedBase &&
    !resolvedCandidate.startsWith(resolvedBase + path.sep)
  ) {
    throw new Error(`Path escapes target boundary: ${candidate}`);
  }
  return resolvedCandidate;
}

function walkFiles(dirPath, rootDir = dirPath) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, rootDir));
    } else if (entry.isFile()) {
      results.push({
        fullPath: full,
        relPath: path.relative(rootDir, full).split(path.sep).join('/'),
      });
    }
  }
  return results.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

export function createBackup({ outDir, serviceDirs }) {
  const resolvedOut = path.resolve(outDir);
  fs.mkdirSync(resolvedOut, { recursive: true });

  const manifest = {
    schemaVersion: 1,
    contractVersion: CONTRACT_VERSION,
    createdAt: new Date().toISOString(),
    services: {},
  };

  for (const svc of SERVICE_KEYS) {
    const srcDir = serviceDirs[svc];
    if (!srcDir || !fs.existsSync(srcDir)) {
      manifest.services[svc] = { present: false, fileCount: 0, files: [] };
      continue;
    }

    const svcOut = ensureInside(resolvedOut, path.join(resolvedOut, svc));
    fs.mkdirSync(svcOut, { recursive: true });

    const files = walkFiles(path.resolve(srcDir));
    const records = [];
    for (const file of files) {
      const dest = ensureInside(svcOut, path.join(svcOut, file.relPath));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(file.fullPath, dest);
      const stat = fs.statSync(dest);
      records.push({
        path: file.relPath,
        size: stat.size,
        digest: sha256File(dest),
      });
    }

    manifest.services[svc] = {
      present: true,
      fileCount: records.length,
      files: records,
    };
  }

  const manifestPath = path.join(resolvedOut, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { manifestPath, manifest };
}

export function verifyBackup(bundleDir) {
  const resolvedBundle = path.resolve(bundleDir);
  const manifestPath = path.join(resolvedBundle, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, errors: ['manifest.json not found in backup bundle'] };
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const errors = [];

  if (manifest.contractVersion !== CONTRACT_VERSION) {
    errors.push(`Unexpected contractVersion: ${manifest.contractVersion}`);
  }

  for (const svc of SERVICE_KEYS) {
    const svcInfo = manifest.services?.[svc];
    if (!svcInfo || !svcInfo.present) continue;
    const svcRoot = ensureInside(resolvedBundle, path.join(resolvedBundle, svc));
    for (const record of svcInfo.files || []) {
      let target;
      try {
        target = ensureInside(svcRoot, path.join(svcRoot, record.path));
      } catch (err) {
        errors.push(`${svc}/${record.path}: ${err.message}`);
        continue;
      }
      if (!fs.existsSync(target)) {
        errors.push(`Missing file: ${svc}/${record.path}`);
        continue;
      }
      const actualDigest = sha256File(target);
      if (actualDigest !== record.digest) {
        errors.push(`Checksum mismatch for ${svc}/${record.path}`);
      }
    }
  }

  return { ok: errors.length === 0, errors, manifest };
}

export function restoreBackup({ bundleDir, serviceDirs, dryRun = false }) {
  const verification = verifyBackup(bundleDir);
  if (!verification.ok) {
    throw new Error(`Backup verification failed:\n${verification.errors.join('\n')}`);
  }

  const resolvedBundle = path.resolve(bundleDir);
  const restored = [];

  for (const svc of SERVICE_KEYS) {
    const svcInfo = verification.manifest.services?.[svc];
    const targetDir = serviceDirs[svc];
    if (!svcInfo?.present || !targetDir) continue;

    const resolvedTarget = path.resolve(targetDir);
    const svcSrcRoot = ensureInside(resolvedBundle, path.join(resolvedBundle, svc));

    for (const record of svcInfo.files || []) {
      const srcFile = ensureInside(svcSrcRoot, path.join(svcSrcRoot, record.path));
      const destFile = ensureInside(resolvedTarget, path.join(resolvedTarget, record.path));
      if (!dryRun) {
        fs.mkdirSync(path.dirname(destFile), { recursive: true });
        fs.copyFileSync(srcFile, destFile);
      }
      restored.push({ service: svc, path: record.path, dryRun });
    }
  }

  return { restoredCount: restored.length, restored };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token === '--dry-run') {
      flags.dryRun = true;
    } else if (token.startsWith('--') && i + 1 < rest.length) {
      flags[token.slice(2)] = rest[i + 1];
      i += 1;
    }
  }
  return { command, flags };
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const serviceDirs = {
    shell: flags['shell-data'] || process.env.SHELL_DATA_DIR,
    terminal: flags['terminal-data'] || process.env.TERMINAL_DATA_DIR,
    stratlab: flags['stratlab-data'] || process.env.STRATLAB_DATA_DIR,
    literouter: flags['literouter-data'] || process.env.LITEROUTER_DATA_DIR,
  };

  if (command === 'backup') {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outDir = flags.out || path.resolve(process.cwd(), 'backups', stamp);
    const { manifestPath } = createBackup({ outDir, serviceDirs });
    console.log(`Backup written to ${manifestPath}`);
  } else if (command === 'verify') {
    if (!flags.bundle) {
      console.error('Usage: backup-ecosystem.mjs verify --bundle <dir>');
      process.exit(1);
    }
    const res = verifyBackup(flags.bundle);
    if (!res.ok) {
      console.error('Backup verification failed:', res.errors);
      process.exit(1);
    }
    console.log(`Backup verified: ${flags.bundle}`);
  } else if (command === 'restore') {
    if (!flags.bundle) {
      console.error('Usage: backup-ecosystem.mjs restore --bundle <dir> [--shell-data <dir> ...]');
      process.exit(1);
    }
    const res = restoreBackup({ bundleDir: flags.bundle, serviceDirs, dryRun: Boolean(flags.dryRun) });
    console.log(
      `${flags.dryRun ? '[DRY RUN] ' : ''}Restored ${res.restoredCount} files from ${flags.bundle}`,
    );
  } else {
    console.error('Usage: node scripts/backup-ecosystem.mjs <backup|verify|restore> [options]');
    process.exit(1);
  }
}
