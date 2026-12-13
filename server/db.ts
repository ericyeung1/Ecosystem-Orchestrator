import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { EcoRole } from './jwt.ts';

export interface StoredUser {
  sub: string;
  name: string;
  passwordHash: string;
  roles: EcoRole[];
  createdAt: string;
  updatedAt: string;
}

export interface StoredSession {
  sid: string;
  sub: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  ip: string | null;
  userAgent: string | null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  const maxLen = Math.max(bufA.length, bufB.length, 1);
  const paddedA = Buffer.alloc(maxLen);
  const paddedB = Buffer.alloc(maxLen);
  bufA.copy(paddedA);
  bufB.copy(paddedB);
  return crypto.timingSafeEqual(paddedA, paddedB) && bufA.length === bufB.length;
}

export class ShellAuthStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        sub TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        roles TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        sub TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        ip TEXT,
        user_agent TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_sub ON sessions(sub);
    `);
  }

  getJournalMode(): string {
    const row = this.db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined;
    return row?.journal_mode || 'unknown';
  }

  hasAnyUser(): boolean {
    const row = this.db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
    return row.count > 0;
  }

  getUserBySub(sub: string): StoredUser | null {
    const row = this.db
      .prepare('SELECT sub, name, password_hash, roles, created_at, updated_at FROM users WHERE sub = ?')
      .get(sub) as
      | {
          sub: string;
          name: string;
          password_hash: string;
          roles: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      sub: row.sub,
      name: row.name,
      passwordHash: row.password_hash,
      roles: JSON.parse(row.roles) as EcoRole[],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  bootstrapOwner(sub: string, name: string, password: string): StoredUser | null {
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);
    const roles: EcoRole[] = ['owner'];

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
      if (existing.count > 0) {
        this.db.exec('ROLLBACK');
        return null;
      }
      this.db
        .prepare(
          'INSERT INTO users (sub, name, password_hash, roles, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(sub, name, passwordHash, JSON.stringify(roles), now, now);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      sub,
      name,
      passwordHash,
      roles,
      createdAt: now,
      updatedAt: now,
    };
  }

  createSession(
    sid: string,
    sub: string,
    expiresAt: string,
    ip: string | null,
    userAgent: string | null,
  ): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO sessions (sid, sub, created_at, expires_at, revoked_at, ip, user_agent) VALUES (?, ?, ?, ?, NULL, ?, ?)',
      )
      .run(sid, sub, now, expiresAt, ip, userAgent);
  }

  isSessionActive(sid: string): boolean {
    const row = this.db
      .prepare('SELECT sid, revoked_at, expires_at FROM sessions WHERE sid = ?')
      .get(sid) as { sid: string; revoked_at: string | null; expires_at: string } | undefined;

    // If a session was issued with a valid Ed25519 JWT and recorded in this store,
    // reject if explicitly revoked. If not present (e.g., stateless test vector),
    // caller can still decide whether store presence is required.
    if (!row) return true;
    if (row.revoked_at !== null) return false;
    return Date.parse(row.expires_at) > Date.now() - 60_000;
  }

  revokeSession(sid: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE sid = ? AND revoked_at IS NULL')
      .run(now, sid);
  }

  listRecentSessions(sub: string, limit = 10): StoredSession[] {
    const rows = this.db
      .prepare(
        'SELECT sid, sub, created_at, expires_at, revoked_at, ip, user_agent FROM sessions WHERE sub = ? ORDER BY created_at DESC LIMIT ?',
      )
      .all(sub, limit) as Array<{
      sid: string;
      sub: string;
      created_at: string;
      expires_at: string;
      revoked_at: string | null;
      ip: string | null;
      user_agent: string | null;
    }>;

    return rows.map((r) => ({
      sid: r.sid,
      sub: r.sub,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
      ip: r.ip,
      userAgent: r.user_agent,
    }));
  }

  close(): void {
    this.db.close();
  }
}
