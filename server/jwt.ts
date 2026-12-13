import crypto from 'node:crypto';
import { normalizePem, SUB_REGEX } from './config.ts';

export const ALLOWED_ROLES = new Set(['owner', 'viewer'] as const);
export const MAX_TOKEN_LIFETIME_SEC = 30 * 24 * 60 * 60;
export const CLOCK_SKEW_SEC = 60;

export type EcoRole = 'owner' | 'viewer';

export interface EcoJwtHeader {
  alg: 'EdDSA';
  typ: 'JWT';
  kid: string;
}

export interface EcoSessionClaims {
  iss: 'ecosystem-shell';
  aud: string[];
  sub: string;
  name: string;
  roles: EcoRole[];
  sid: string;
  iat: number;
  exp: number;
}

export interface VerifyOptions {
  publicKeys: string[];
  expectedAud?: string;
  nowSec?: number;
}

export type VerifyResult =
  | { ok: true; header: EcoJwtHeader; claims: EcoSessionClaims }
  | { ok: false; reason: string };

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

function base64UrlDecodeToString(segment: string): string {
  return Buffer.from(segment, 'base64url').toString('utf8');
}

export function signEcoSession(
  claims: EcoSessionClaims,
  privateKeyPem: string,
  kid: string,
  options?: { maxLifetimeSec?: number },
): string {
  if (claims.iss !== 'ecosystem-shell') {
    throw new Error('Invalid iss claim');
  }
  if (!SUB_REGEX.test(claims.sub)) {
    throw new Error('Invalid sub claim');
  }
  if (typeof claims.name !== 'string' || claims.name.length === 0 || claims.name.length > 80) {
    throw new Error('Invalid name claim');
  }
  if (!Array.isArray(claims.aud) || claims.aud.length === 0) {
    throw new Error('Invalid aud claim');
  }
  if (
    !Array.isArray(claims.roles) ||
    claims.roles.length === 0 ||
    !claims.roles.every((r) => ALLOWED_ROLES.has(r))
  ) {
    throw new Error('Invalid roles claim');
  }
  if (typeof claims.sid !== 'string' || claims.sid.length === 0) {
    throw new Error('Invalid sid claim');
  }
  if (!Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) || claims.exp <= claims.iat) {
    throw new Error('Invalid iat/exp claims');
  }
  if (options?.maxLifetimeSec !== undefined && claims.exp - claims.iat > options.maxLifetimeSec) {
    throw new Error('Token lifetime exceeds maximum allowed duration');
  }

  const header: EcoJwtHeader = {
    alg: 'EdDSA',
    typ: 'JWT',
    kid,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const privateKey = crypto.createPrivateKey(normalizePem(privateKeyPem));
  const signature = crypto.sign(null, Buffer.from(signingInput, 'utf8'), privateKey);

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function verifyEcoSession(token: string, options: VerifyOptions): VerifyResult {
  if (typeof token !== 'string' || token.length === 0) {
    return { ok: false, reason: 'missing_token' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, reason: 'malformed_jwt' };
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  if (!encodedHeader || !encodedPayload || !encodedSignature) {
    return { ok: false, reason: 'malformed_jwt' };
  }

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlDecodeToString(encodedHeader)) as Record<string, unknown>;
    payload = JSON.parse(base64UrlDecodeToString(encodedPayload)) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }

  if (header.alg !== 'EdDSA') {
    return { ok: false, reason: 'unsupported_alg' };
  }
  if (header.typ !== 'JWT') {
    return { ok: false, reason: 'invalid_typ' };
  }
  if (typeof header.kid !== 'string' || header.kid.length === 0) {
    return { ok: false, reason: 'invalid_kid' };
  }

  const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8');
  let sigBytes: Buffer;
  try {
    sigBytes = Buffer.from(encodedSignature, 'base64url');
  } catch {
    return { ok: false, reason: 'invalid_signature_encoding' };
  }
  if (sigBytes.length !== 64 || sigBytes.toString('base64url') !== encodedSignature) {
    return { ok: false, reason: 'invalid_signature' };
  }

  let verified = false;
  for (const rawKey of options.publicKeys) {
    const pem = normalizePem(rawKey);
    if (!pem) continue;
    try {
      const publicKey = crypto.createPublicKey(pem);
      if (crypto.verify(null, signingInput, publicKey, sigBytes)) {
        verified = true;
        break;
      }
    } catch {
      // Try next rotation key
    }
  }

  if (!verified) {
    return { ok: false, reason: 'invalid_signature' };
  }

  if (payload.iss !== 'ecosystem-shell') {
    return { ok: false, reason: 'invalid_issuer' };
  }

  if (!Array.isArray(payload.aud) || !payload.aud.every((a) => typeof a === 'string')) {
    return { ok: false, reason: 'invalid_audience' };
  }
  const aud = payload.aud as string[];
  if (options.expectedAud) {
    if (!aud.includes(options.expectedAud)) {
      return { ok: false, reason: 'wrong_audience' };
    }
  } else if (!aud.includes('terminal') && !aud.includes('stratlab')) {
    return { ok: false, reason: 'wrong_audience' };
  }

  if (typeof payload.sub !== 'string' || !SUB_REGEX.test(payload.sub)) {
    return { ok: false, reason: 'invalid_subject' };
  }
  if (typeof payload.name !== 'string' || payload.name.length === 0 || payload.name.length > 80) {
    return { ok: false, reason: 'invalid_name' };
  }
  if (
    !Array.isArray(payload.roles) ||
    payload.roles.length === 0 ||
    !payload.roles.every((r) => typeof r === 'string' && ALLOWED_ROLES.has(r as EcoRole))
  ) {
    return { ok: false, reason: 'invalid_roles' };
  }
  if (typeof payload.sid !== 'string' || payload.sid.length === 0) {
    return { ok: false, reason: 'invalid_sid' };
  }

  const iat = payload.iat;
  const exp = payload.exp;
  if (typeof iat !== 'number' || !Number.isInteger(iat) || typeof exp !== 'number' || !Number.isInteger(exp)) {
    return { ok: false, reason: 'invalid_timestamps' };
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (exp <= nowSec - CLOCK_SKEW_SEC) {
    return { ok: false, reason: 'token_expired' };
  }

  return {
    ok: true,
    header: {
      alg: 'EdDSA',
      typ: 'JWT',
      kid: header.kid,
    },
    claims: {
      iss: 'ecosystem-shell',
      aud,
      sub: payload.sub,
      name: payload.name,
      roles: payload.roles as EcoRole[],
      sid: payload.sid,
      iat,
      exp,
    },
  };
}
