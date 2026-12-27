'use strict';

const fs = require('fs');
const { getMimeType } = require('./fileUtils');

let seaModule = null;
try {
  // eslint-disable-next-line global-require
  seaModule = require('node:sea');
} catch (_) {}

function getClientIp(req) {
  const raw = req.socket?.remoteAddress || '';
  return raw.replace(/^::ffff:/, '');
}

function parseDeviceLabel(ua = '') {
  const s = String(ua);
  if (/iPhone/i.test(s)) return 'iPhone';
  if (/iPad/i.test(s)) return 'iPad';
  if (/Android/i.test(s)) return 'Android 设备';
  if (/Macintosh|Mac OS X/i.test(s)) return 'Mac';
  if (/Windows/i.test(s)) return 'Windows 电脑';
  if (/Linux/i.test(s)) return 'Linux 设备';
  return '浏览设备';
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch (_) {
        out[k] = v;
      }
    }
  });
  return out;
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const str = Buffer.concat(chunks).toString('utf8');
        resolve(str ? JSON.parse(str) : {});
      } catch (_) {
        reject(new Error('JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(req, res, filePath, seaAssetKey = '') {
  // Support embedded static assets when running as a Node.js Single Executable Application (SEA)
  if (seaAssetKey && seaModule && typeof seaModule.isSea === 'function' && seaModule.isSea()) {
    try {
      const rawBuf = Buffer.from(seaModule.getRawAsset(seaAssetKey));
      const etag = `W/"sea-${rawBuf.length}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304);
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': getMimeType(seaAssetKey),
        'Content-Length': rawBuf.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        ETag: etag
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(rawBuf);
      return;
    } catch (_) {}
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      sendJson(res, 404, { error: '页面不存在' });
      return;
    }

    const etag = `W/"${stats.size}-${Math.floor(stats.mtimeMs)}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304);
      res.end();
      return;
    }

    res.writeHead(200, {
      'Content-Type': getMimeType(filePath),
      'Content-Length': stats.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ETag: etag
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

module.exports = {
  getClientIp,
  parseDeviceLabel,
  parseCookies,
  sendJson,
  readJsonBody,
  serveStaticFile
};
