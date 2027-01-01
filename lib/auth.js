const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const COOKIE_NAME = 'bp_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 10;

function ensureSessionSecret(dataDir) {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const secretFile = path.join(dataDir, '.session-secret');
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(password), salt, 64);
  return `${salt.toString('hex')}:${derived.toString('hex')}`;
}

function verifyPasswordHash(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [saltHex, keyHex] = storedHash.split(':');
  if (!saltHex || !keyHex) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(String(password), salt, expected.length);
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

function createAuth({ dataDir, defaultPassword } = {}) {
  const targetDir = dataDir || path.join(__dirname, '..', 'data');
  const sessionSecret = ensureSessionSecret(targetDir);
  const loginAttempts = new Map();

  function getDefaultPassword() {
    if (typeof defaultPassword === 'string' && defaultPassword.length > 0) {
      return defaultPassword;
    }
    return process.env.ADMIN_PASSWORD || 'bankpiva';
  }

  function signToken(payload) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', sessionSecret).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  function verifyToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', sessionSecret).update(body).digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      if (!payload || typeof payload.exp !== 'number' || Date.now() > payload.exp) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  function getSessionFromRequest(req) {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const payload = verifyToken(authHeader.slice(7).trim());
      if (payload) return payload;
    }
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[COOKIE_NAME]) {
      return verifyToken(cookies[COOKIE_NAME]);
    }
    return null;
  }

  function createSessionToken(passwordVersion) {
    return signToken({
      role: 'admin',
      pv: passwordVersion || 'default',
      iat: Date.now(),
      exp: Date.now() + SESSION_TTL_MS,
    });
  }

  function setSessionCookie(res, token) {
    const isProd = process.env.NODE_ENV === 'production';
    const attrs = [
      `${COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (isProd && process.env.COOKIE_SECURE !== 'false') {
      attrs.push('Secure');
    }
    res.setHeader('Set-Cookie', attrs.join('; '));
  }

  function clearSessionCookie(res) {
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  }

  function checkLoginRateLimit(ip) {
    const now = Date.now();
    const entry = loginAttempts.get(ip);
    if (!entry || now - entry.firstAt > WINDOW_MS) {
      return { allowed: true };
    }
    if (entry.count >= MAX_ATTEMPTS) {
      const retryAfterSec = Math.ceil((WINDOW_MS - (now - entry.firstAt)) / 1000);
      return { allowed: false, retryAfterSec };
    }
    return { allowed: true };
  }

  function recordLoginFailure(ip) {
    const now = Date.now();
    const entry = loginAttempts.get(ip);
    if (!entry || now - entry.firstAt > WINDOW_MS) {
      loginAttempts.set(ip, { count: 1, firstAt: now });
    } else {
      entry.count += 1;
    }
  }

  function clearLoginFailures(ip) {
    loginAttempts.delete(ip);
  }

  return {
    hashPassword,
    verifyPasswordHash,
    getDefaultPassword,
    getSessionFromRequest,
    createSessionToken,
    setSessionCookie,
    clearSessionCookie,
    checkLoginRateLimit,
    recordLoginFailure,
    clearLoginFailures,
  };
}

module.exports = {
  createAuth,
  hashPassword,
  verifyPasswordHash,
};
