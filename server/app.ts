import crypto from 'node:crypto';
import express from 'express';
import type { Express, Request, Response, NextFunction } from 'express';
import {
  buildAllowedOrigins,
  CONTRACT_VERSION,
  extractOrigin,
  validateReturnTo,
  type ShellConfig,
} from './config.ts';
import { ShellAuthStore, timingSafeStringEqual, verifyPassword } from './db.ts';
import {
  MAX_TOKEN_LIFETIME_SEC,
  signEcoSession,
  verifyEcoSession,
  type EcoSessionClaims,
} from './jwt.ts';
import { SlidingWindowRateLimiter } from './rateLimit.ts';
import { buildAppSwitcherScript } from './switcher.ts';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface ShellAppHandle {
  app: Express;
  store: ShellAuthStore;
  close: () => void;
}

interface RequestWithId extends Request {
  requestId?: string;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  requestId: string,
): void {
  res.status(status).json({
    error: {
      code,
      message,
      request_id: requestId,
    },
  });
}

function isLocalHttpRequest(req: Request): boolean {
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)
    ?.split(',')[0]
    ?.trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || '';
  const hostname = host.split(':')[0]?.toLowerCase();
  return proto === 'http' && (hostname === 'localhost' || hostname === '127.0.0.1');
}

function getRequestOrigin(req: Request): string | null {
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)
    ?.split(',')[0]
    ?.trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (!host) return null;
  return extractOrigin(`${proto}://${host}`);
}

function formatEcoSessionCookie(
  value: string,
  req: Request,
  config: ShellConfig,
  maxAgeSec: number,
): string {
  const localHttp = isLocalHttpRequest(req);
  const parts = [
    `eco_session=${encodeURIComponent(value)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (!localHttp) {
    parts.push('Secure');
  }
  if (config.cookieDomain && !localHttp) {
    parts.push(`Domain=${config.cookieDomain}`);
  }
  return parts.join('; ');
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export function createShellApp(config: ShellConfig): ShellAppHandle {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const store = new ShellAuthStore(config.dbPath);
  const allowedOrigins = buildAllowedOrigins(config);
  const publicKeys = [config.jwtPublicKeyPem, config.jwtPublicKeyNextPem].filter(
    (k): k is string => Boolean(k),
  );
  const loginLimiter = new SlidingWindowRateLimiter(config.rateLimitMax, config.rateLimitWindowMs);

  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));

  // Request ID propagation (ECOSYSTEM_CONTRACTS.md §3 & §4)
  app.use((req: RequestWithId, res: Response, next: NextFunction) => {
    const incoming = req.header('X-Request-Id');
    const reqId = incoming && UUID_V4_REGEX.test(incoming) ? incoming : crypto.randomUUID();
    req.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    next();
  });

  function isOriginTrustedForMutation(req: Request): boolean {
    const originHeader = req.headers.origin;
    if (!originHeader) return true;
    const normalized = extractOrigin(originHeader);
    if (!normalized) return false;
    const reqOrigin = getRequestOrigin(req);
    return allowedOrigins.has(normalized) || (reqOrigin !== null && normalized === reqOrigin);
  }

  function applyAuthMeCors(req: Request, res: Response): void {
    const originHeader = req.headers.origin;
    res.setHeader('Vary', 'Origin');
    if (!originHeader) return;
    const normalized = extractOrigin(originHeader);
    const reqOrigin = getRequestOrigin(req);
    if (normalized && (allowedOrigins.has(normalized) || normalized === reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', normalized);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Accept, X-Request-Id');
    }
  }

  function authenticateRequest(req: Request): EcoSessionClaims | null {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies.eco_session;
    if (!token) return null;
    const verified = verifyEcoSession(token, { publicKeys });
    if (!verified.ok) return null;
    if (!store.isSessionActive(verified.claims.sid)) return null;
    return verified.claims;
  }

  function issueSessionCookie(
    req: Request,
    res: Response,
    user: { sub: string; name: string; roles: ('owner' | 'viewer')[] },
  ): EcoSessionClaims {
    const nowSec = Math.floor(Date.now() / 1000);
    const maxAgeSec = config.sessionDays * 24 * 60 * 60;
    const expSec = nowSec + maxAgeSec;
    const sid = crypto.randomUUID();

    const claims: EcoSessionClaims = {
      iss: 'ecosystem-shell',
      aud: ['terminal', 'stratlab'],
      sub: user.sub,
      name: user.name,
      roles: user.roles,
      sid,
      iat: nowSec,
      exp: expSec,
    };

    const token = signEcoSession(claims, config.jwtPrivateKeyPem, config.jwtKid, {
      maxLifetimeSec: MAX_TOKEN_LIFETIME_SEC,
    });
    store.createSession(
      sid,
      user.sub,
      new Date(expSec * 1000).toISOString(),
      getClientIp(req),
      (req.headers['user-agent'] || '').slice(0, 250) || null,
    );
    res.setHeader('Set-Cookie', formatEcoSessionCookie(token, req, config, maxAgeSec));
    return claims;
  }

  // E7 — Health endpoints
  app.get('/healthz', (_req: Request, res: Response) => {
    res.json({
      service: 'shell',
      contractVersion: CONTRACT_VERSION,
    });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      service: 'shell',
      version: '1.0.0',
      contractVersion: CONTRACT_VERSION,
    });
  });

  // Public portal configuration (no secrets)
  app.get('/api/portal/config', (_req: Request, res: Response) => {
    const bootstrapRequired = !config.ownerPasswordOverride && !store.hasAnyUser();
    res.json({
      shellUrl: config.shellUrl,
      terminalPublicUrl: config.terminalPublicUrl,
      stratlabPublicUrl: config.stratlabPublicUrl,
      ownerSub: config.ownerSub,
      bootstrapRequired,
      contractVersion: CONTRACT_VERSION,
    });
  });

  // §7A — Zero-dep <eco-app-switcher> web component
  app.get('/eco/app-switcher.js', (req: Request, res: Response) => {
    const reqOrigin = getRequestOrigin(req);
    const effectiveShellUrl = reqOrigin && config.shellUrl.startsWith('http://localhost')
      ? config.shellUrl
      : config.shellUrl;
    const script = buildAppSwitcherScript({
      shellUrl: effectiveShellUrl,
      terminalPublicUrl: config.terminalPublicUrl,
      stratlabPublicUrl: config.stratlabPublicUrl,
    });
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(script);
  });

  // §7A — GET /auth/me (CORS with credentials for Terminal & StratLab-Pro)
  app.options('/auth/me', (req: Request, res: Response) => {
    applyAuthMeCors(req, res);
    res.status(204).end();
  });

  app.get('/auth/me', (req: RequestWithId, res: Response) => {
    applyAuthMeCors(req, res);
    const claims = authenticateRequest(req);
    if (!claims) {
      sendError(res, 401, 'unauthorized', 'Valid eco_session cookie required', req.requestId!);
      return;
    }
    res.json({
      sub: claims.sub,
      name: claims.name,
      roles: claims.roles,
    });
  });

  // Authenticated session history for the owner portal
  app.get('/api/sessions', (req: RequestWithId, res: Response) => {
    const claims = authenticateRequest(req);
    if (!claims) {
      sendError(res, 401, 'unauthorized', 'Authentication required', req.requestId!);
      return;
    }
    res.json({
      currentSid: claims.sid,
      sessions: store.listRecentSessions(claims.sub, 10),
    });
  });

  // First-run owner bootstrap (locked permanently once claimed or when env password is set)
  app.post('/auth/bootstrap', (req: RequestWithId, res: Response) => {
    if (!isOriginTrustedForMutation(req)) {
      sendError(res, 403, 'forbidden_origin', 'Origin not allowed', req.requestId!);
      return;
    }
    const rl = loginLimiter.check(`bootstrap:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      sendError(res, 429, 'rate_limited', 'Too many setup attempts. Try again later.', req.requestId!);
      return;
    }
    if (config.ownerPasswordOverride || store.hasAnyUser()) {
      sendError(res, 409, 'already_bootstrapped', 'Owner account is already configured', req.requestId!);
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const displayName = (rawName || config.ownerName).slice(0, 80);

    if (password.length < 8 || password.length > 128) {
      sendError(
        res,
        422,
        'validation_failed',
        'Password must be between 8 and 128 characters',
        req.requestId!,
      );
      return;
    }

    const created = store.bootstrapOwner(config.ownerSub, displayName, password);
    if (!created) {
      sendError(res, 409, 'already_bootstrapped', 'Owner account is already configured', req.requestId!);
      return;
    }

    const claims = issueSessionCookie(req, res, {
      sub: created.sub,
      name: created.name,
      roles: created.roles,
    });

    const redirectTo = validateReturnTo(req.body?.returnTo, allowedOrigins) || '/';
    res.status(201).json({
      ok: true,
      user: { sub: claims.sub, name: claims.name, roles: claims.roles },
      redirectTo,
    });
  });

  // §2.1 — POST /auth/login
  app.post('/auth/login', (req: RequestWithId, res: Response) => {
    if (!isOriginTrustedForMutation(req)) {
      sendError(res, 403, 'forbidden_origin', 'Origin not allowed', req.requestId!);
      return;
    }
    const rl = loginLimiter.check(`login:${getClientIp(req)}`);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      sendError(res, 429, 'rate_limited', 'Too many login attempts. Try again later.', req.requestId!);
      return;
    }

    const username =
      typeof req.body?.username === 'string' && req.body.username.trim()
        ? req.body.username.trim()
        : config.ownerSub;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const rawReturnTo = req.body?.returnTo ?? req.query?.returnTo;

    if (!password) {
      sendError(res, 422, 'validation_failed', 'Password is required', req.requestId!);
      return;
    }

    let authenticatedUser: { sub: string; name: string; roles: ('owner' | 'viewer')[] } | null = null;

    if (config.ownerPasswordOverride) {
      if (
        timingSafeStringEqual(username, config.ownerSub) &&
        timingSafeStringEqual(password, config.ownerPasswordOverride)
      ) {
        const stored = store.getUserBySub(config.ownerSub);
        authenticatedUser = {
          sub: config.ownerSub,
          name: stored?.name || config.ownerName,
          roles: ['owner'],
        };
      }
    } else {
      const stored = store.getUserBySub(username);
      if (stored && verifyPassword(password, stored.passwordHash)) {
        authenticatedUser = {
          sub: stored.sub,
          name: stored.name,
          roles: stored.roles,
        };
      }
    }

    if (!authenticatedUser) {
      sendError(res, 401, 'unauthorized', 'Invalid credentials', req.requestId!);
      return;
    }

    const claims = issueSessionCookie(req, res, authenticatedUser);
    const redirectTo = validateReturnTo(rawReturnTo, allowedOrigins) || '/';

    const acceptsHtml = req.headers.accept?.includes('text/html') && !req.is('application/json');
    if (acceptsHtml) {
      res.redirect(302, redirectTo);
      return;
    }

    res.json({
      ok: true,
      user: {
        sub: claims.sub,
        name: claims.name,
        roles: claims.roles,
      },
      redirectTo,
    });
  });

  // §2.2 — POST & GET /auth/logout
  function performLogout(req: Request, res: Response): string {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies.eco_session;
    if (token) {
      const verified = verifyEcoSession(token, { publicKeys });
      if (verified.ok) {
        store.revokeSession(verified.claims.sid);
      }
    }
    res.setHeader('Set-Cookie', formatEcoSessionCookie('', req, config, 0));
    const rawReturnTo = req.body?.returnTo ?? req.query?.returnTo;
    return validateReturnTo(rawReturnTo, allowedOrigins) || '/';
  }

  app.post('/auth/logout', (req: RequestWithId, res: Response) => {
    if (!isOriginTrustedForMutation(req)) {
      sendError(res, 403, 'forbidden_origin', 'Origin not allowed', req.requestId!);
      return;
    }
    const redirectTo = performLogout(req, res);
    res.json({ ok: true, redirectTo });
  });

  app.get('/auth/logout', (req: Request, res: Response) => {
    const redirectTo = performLogout(req, res);
    res.redirect(302, redirectTo);
  });

  return {
    app,
    store,
    close: () => store.close(),
  };
}
