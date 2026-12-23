'use strict';

const crypto = require('crypto');
const { getClientIp, parseCookies } = require('../utils/httpUtils');

function createAuthService({ getSettings, adminKey = '' }) {
  const normalizedAdminKey = String(adminKey || '').trim();

  function makeAdminCookieToken() {
    if (!normalizedAdminKey) return '';
    return crypto
      .createHmac('sha256', 'lan-file-share-admin-v1')
      .update(normalizedAdminKey)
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

  function isLoopbackRequest(req) {
    const ip = getClientIp(req);
    if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
    if (normalizedAdminKey) {
      const cookies = parseCookies(req);
      if (cookies.lfs_admin === makeAdminCookieToken()) return true;
    }
    return false;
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

  return {
    adminKey: normalizedAdminKey,
    makeAdminCookieToken,
    makePinToken,
    isLoopbackRequest,
    isAuthorized
  };
}

module.exports = {
  createAuthService
};
