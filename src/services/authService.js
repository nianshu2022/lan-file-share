'use strict';

const crypto = require('crypto');
const { getClientIp, parseCookies } = require('../utils/httpUtils');

function hashAdminKey(plainKey) {
  const key = String(plainKey || '').trim();
  if (!key) return '';
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(key, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyAdminKeyHash(plainKey, storedHash) {
  const key = String(plainKey || '').trim();
  const raw = String(storedHash || '');
  if (!key || !raw.includes(':')) return false;
  const [salt, expectedHex] = raw.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(key, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch (_) {
    return false;
  }
}

function timingSafeEqualText(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createAuthService({
  getSettings,
  adminKey = '',
  maxAttempts = 5,
  lockoutMs = 60 * 1000
}) {
  const envAdminKey = String(adminKey || '').trim();
  // Map<clientIp, { failures: number, lockedUntil: number, lastAttemptAt: number }>
  const pinRateRecords = new Map();

  function getAdminSource() {
    const settings = getSettings();
    if (settings.adminKeyHash) return 'custom';
    if (envAdminKey) return 'env';
    return '';
  }

  function hasAdminKey() {
    return Boolean(getAdminSource());
  }

  function verifyAdminKey(inputKey) {
    const candidate = String(inputKey || '').trim();
    if (!candidate) return false;
    const settings = getSettings();
    if (settings.adminKeyHash) {
      return verifyAdminKeyHash(candidate, settings.adminKeyHash);
    }
    if (envAdminKey) {
      return timingSafeEqualText(candidate, envAdminKey);
    }
    return false;
  }

  function makeAdminCookieToken() {
    const settings = getSettings();
    const version = Number(settings.adminKeyVersion) || 1;
    const secret = settings.adminKeyHash || envAdminKey;
    if (!secret) return '';
    return crypto
      .createHmac('sha256', 'lan-file-share-admin-v2')
      .update(`${version}|${secret}`)
      .digest('hex')
      .slice(0, 32);
  }

  function makePinToken() {
    const settings = getSettings();
    return crypto
      .createHmac('sha256', 'lan-file-share-pin-v2')
      .update(String(settings.pinCode || ''))
      .digest('hex')
      .slice(0, 24);
  }

  function isDirectLoopback(req) {
    const ip = getClientIp(req);
    return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
  }

  function isRemoteAdmin(req) {
    if (isDirectLoopback(req)) return false;
    const expected = makeAdminCookieToken();
    if (!expected) return false;
    const cookies = parseCookies(req);
    return Boolean(cookies.lfs_admin && timingSafeEqualText(cookies.lfs_admin, expected));
  }

  function isLoopbackRequest(req) {
    if (isDirectLoopback(req)) return true;
    return isRemoteAdmin(req);
  }

  function isAuthorized(req, urlObj) {
    if (isLoopbackRequest(req)) return true;
    const settings = getSettings();
    if (!settings.pinEnabled) return true;
    const expected = makePinToken();
    const cookies = parseCookies(req);
    if (cookies.lfs_token === expected) return true;
    if (urlObj && urlObj.searchParams.get('token') === expected) return true;
    if (req.headers['x-access-token'] === expected) return true;
    return false;
  }

  function checkPinRateLimit(req) {
    const ip = getClientIp(req) || 'unknown';
    const now = Date.now();
    const rec = pinRateRecords.get(ip);
    if (!rec) {
      return { allowed: true, retryAfterSec: 0, remainingAttempts: maxAttempts };
    }
    if (rec.lockedUntil && now < rec.lockedUntil) {
      const retryAfterSec = Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000));
      return { allowed: false, retryAfterSec, remainingAttempts: 0 };
    }
    if (rec.lockedUntil && now >= rec.lockedUntil) {
      pinRateRecords.delete(ip);
      return { allowed: true, retryAfterSec: 0, remainingAttempts: maxAttempts };
    }
    if (now - rec.lastAttemptAt > lockoutMs * 2) {
      pinRateRecords.delete(ip);
      return { allowed: true, retryAfterSec: 0, remainingAttempts: maxAttempts };
    }
    return {
      allowed: true,
      retryAfterSec: 0,
      remainingAttempts: Math.max(0, maxAttempts - rec.failures)
    };
  }

  const MAX_RATE_RECORDS = 500;

  function prunePinRateRecords(now) {
    if (pinRateRecords.size < MAX_RATE_RECORDS) return;
    for (const [key, rec] of pinRateRecords.entries()) {
      const expiredLock = rec.lockedUntil && now >= rec.lockedUntil;
      const stale = now - rec.lastAttemptAt > lockoutMs * 2;
      if (expiredLock || stale) {
        pinRateRecords.delete(key);
      }
    }
  }

  function recordPinAttempt(req, success) {
    const ip = getClientIp(req) || 'unknown';
    if (success) {
      pinRateRecords.delete(ip);
      return { locked: false, retryAfterSec: 0, remainingAttempts: maxAttempts };
    }
    const now = Date.now();
    prunePinRateRecords(now);
    const prev = pinRateRecords.get(ip) || { failures: 0, lockedUntil: 0, lastAttemptAt: now };
    const failures = prev.failures + 1;
    let lockedUntil = 0;
    if (failures >= maxAttempts) {
      lockedUntil = now + lockoutMs;
    }
    pinRateRecords.set(ip, { failures, lockedUntil, lastAttemptAt: now });
    return {
      locked: lockedUntil > 0,
      retryAfterSec: lockedUntil > 0 ? Math.max(1, Math.ceil(lockoutMs / 1000)) : 0,
      remainingAttempts: Math.max(0, maxAttempts - failures)
    };
  }

  return {
    adminKey: envAdminKey,
    hashAdminKey,
    getAdminSource,
    hasAdminKey,
    verifyAdminKey,
    makeAdminCookieToken,
    makePinToken,
    isDirectLoopback,
    isRemoteAdmin,
    isLoopbackRequest,
    isAuthorized,
    checkPinRateLimit,
    recordPinAttempt
  };
}

module.exports = {
  createAuthService,
  hashAdminKey,
  verifyAdminKeyHash
};
