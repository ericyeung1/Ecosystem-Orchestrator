import crypto from 'node:crypto';

export const CONTRACT_VERSION = '1.0.0';
export const SUB_REGEX = /^[a-zA-Z0-9._@-]{1,128}$/;

export interface ShellConfig {
  port: number;
  shellUrl: string;
  terminalPublicUrl: string;
  stratlabPublicUrl: string;
  jwtPrivateKeyPem: string;
  jwtPublicKeyPem: string;
  jwtPublicKeyNextPem?: string;
  jwtKid: string;
  ownerSub: string;
  ownerName: string;
  ownerPasswordOverride?: string;
  cookieDomain?: string;
  dbPath: string;
  sessionDays: number;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  ephemeralKey: boolean;
}

export function normalizePem(value?: string): string {
  if (!value) return '';
  return value.replace(/\\n/g, '\n').trim();
}

export function extractOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildAllowedOrigins(config: Pick<ShellConfig, 'shellUrl' | 'terminalPublicUrl' | 'stratlabPublicUrl'>): Set<string> {
  const origins = new Set<string>();
  for (const candidate of [config.shellUrl, config.terminalPublicUrl, config.stratlabPublicUrl]) {
    const origin = extractOrigin(candidate);
    if (origin) {
      origins.add(origin);
    }
  }
  return origins;
}

export function validateReturnTo(raw: unknown, allowedOrigins: Set<string>): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!allowedOrigins.has(parsed.origin)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ShellConfig {
  const port = Number(env.PORT) || 3000;
  const shellUrl = (env.ECOSYSTEM_SHELL_URL || `http://localhost:${port}`).trim().replace(/\/+$/, '');
  const terminalPublicUrl = (env.TERMINAL_PUBLIC_URL || 'http://localhost:5173').trim().replace(/\/+$/, '');
  const stratlabPublicUrl = (env.STRATLAB_PUBLIC_URL || 'http://localhost:3000').trim().replace(/\/+$/, '');

  let jwtPrivateKeyPem = normalizePem(env.ECOSYSTEM_JWT_PRIVATE_KEY);
  let jwtPublicKeyPem = normalizePem(env.ECOSYSTEM_JWT_PUBLIC_KEY);
  let ephemeralKey = false;

  if (!jwtPrivateKeyPem) {
    const generated = crypto.generateKeyPairSync('ed25519');
    jwtPrivateKeyPem = generated.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    jwtPublicKeyPem = generated.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    ephemeralKey = true;
  } else if (!jwtPublicKeyPem) {
    const privateKeyObj = crypto.createPrivateKey(jwtPrivateKeyPem);
    const publicKeyObj = crypto.createPublicKey(privateKeyObj);
    jwtPublicKeyPem = publicKeyObj.export({ type: 'spki', format: 'pem' }).toString();
  }

  const jwtPublicKeyNextPem = normalizePem(env.ECOSYSTEM_JWT_PUBLIC_KEY_NEXT) || undefined;
  const jwtKid = (env.ECOSYSTEM_JWT_KID || 'eco-key-1').trim();

  const rawOwnerSub = (env.ECOSYSTEM_OWNER_SUB || 'owner').trim();
  const ownerSub = SUB_REGEX.test(rawOwnerSub) ? rawOwnerSub : 'owner';
  const ownerName = (env.ECOSYSTEM_OWNER_NAME || 'Owner').trim().slice(0, 80) || 'Owner';
  const ownerPasswordOverride = env.ECOSYSTEM_OWNER_PASSWORD?.trim() || undefined;
  const cookieDomain = env.ECOSYSTEM_COOKIE_DOMAIN?.trim() || undefined;
  const dbPath = (env.SHELL_DB_PATH || './data/shell.sqlite').trim();

  const parsedDays = Number(env.ECOSYSTEM_SESSION_DAYS);
  const sessionDays = Number.isFinite(parsedDays)
    ? Math.min(30, Math.max(1, Math.floor(parsedDays)))
    : 14;

  const rateLimitMax = Number(env.SHELL_RATE_LIMIT_MAX) || 15;
  const rateLimitWindowMs = Number(env.SHELL_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;

  return {
    port,
    shellUrl,
    terminalPublicUrl,
    stratlabPublicUrl,
    jwtPrivateKeyPem,
    jwtPublicKeyPem,
    jwtPublicKeyNextPem,
    jwtKid,
    ownerSub,
    ownerName,
    ownerPasswordOverride,
    cookieDomain,
    dbPath,
    sessionDays,
    rateLimitMax,
    rateLimitWindowMs,
    ephemeralKey,
  };
}
