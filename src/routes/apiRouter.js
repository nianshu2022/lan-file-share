'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const {
  getMimeType,
  getFileCategory,
  generateShortId,
  sanitizeDiskFilename,
  sanitizeRelativePath,
  publicFileDto
} = require('../utils/fileUtils');
const {
  getClientIp,
  parseDeviceLabel,
  sendJson,
  readJsonBody,
  serveStaticFile
} = require('../utils/httpUtils');
const { getLanInterfaces } = require('../services/networkService');
const { streamZipBundle } = require('../services/zipStreamService');
const { getDiskSpaceInfo, validateUploadCapacity } = require('../services/diskService');
const { mountLocalPath } = require('../services/mountService');

let QRCode = null;
try {
  QRCode = require('qrcode');
} catch (_) {}

function renderNotFoundPage() {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>文件不存在或已销毁</title>
    <body style="font-family:system-ui,sans-serif;display:grid;place-items:center;height:90vh;color:#334155;background:#f4f6fb;margin:0;padding:16px">
      <div style="text-align:center;background:#fff;padding:32px 36px;border-radius:20px;box-shadow:0 10px 30px rgba(15,23,42,.06);max-width:400px">
        <h2 style="margin:0 0 8px;font-size:19px">该分享文件已失效或已被移除</h2>
        <p style="color:#64748b;margin:0 0 22px;font-size:14px;line-height:1.6">文件可能已达到下载次数上限、已到期自动清理，或已被分享者移除。</p>
        <a href="/" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:11px 24px;border-radius:12px;font-weight:600;font-size:14px">返回共享主页</a>
      </div>
    </body>`;
}

function createRequestHandler({
  config,
  store,
  auth,
  sse,
  fileStream,
  uploadSessions,
  mdns,
  getActivePort
}) {
  const { state } = store;

  function sanitizeSenderNickname(raw) {
    if (!raw) return '';
    let decoded = String(raw);
    try {
      decoded = decodeURIComponent(decoded);
    } catch (_) {}
    return decoded
      .replace(/[\x00-\x1F\x7F<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24);
  }

  function resolveSenderLabel(req, isHost) {
    const nick = sanitizeSenderNickname(req.headers['x-sender-name'] || '');
    if (isHost) return nick ? `${nick} (本机)` : '本机分享';
    const ip = getClientIp(req);
    return nick ? `${nick} (${ip})` : `${parseDeviceLabel(req.headers['user-agent'])} (${ip})`;
  }

  function generateRandomPin(length = 4, avoid = '') {
    const len = Math.min(8, Math.max(4, Number(length) || 4));
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < len; i++) {
        code += String(crypto.randomInt(0, 10));
      }
      if (code !== avoid) return code;
    }
    return String(crypto.randomInt(10 ** (len - 1), 10 ** len));
  }

  function generateRandomAdminKey(length = 12) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    let out = '';
    for (let i = 0; i < length; i++) {
      out += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    return out;
  }

  function buildSafeSettingsDto(isHost) {
    const adminSource = auth.getAdminSource();
    return {
      allowGuestUpload: state.settings.allowGuestUpload,
      pinEnabled: state.settings.pinEnabled,
      ...(isHost
        ? {
            pinCode: state.settings.pinCode,
            adminEnabled: Boolean(adminSource),
            adminKeySource: adminSource
          }
        : {})
    };
  }

  function makeAdminCookieHeader(token, maxAgeSec = 2592000) {
    return `lfs_admin=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`;
  }

  function ensureSendPermission(req, res, urlObj, isHost) {
    if (isHost) return true;
    if (!auth.isAuthorized(req, urlObj)) {
      sendJson(res, 401, { error: '请先验证提取码' });
      return false;
    }
    if (!state.settings.allowGuestUpload) {
      sendJson(res, 403, { error: '房主当前未开启同事回传权限' });
      return false;
    }
    return true;
  }

  return async function handleRequest(req, res) {
    try {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      let pathname = '/';
      try {
        pathname = decodeURIComponent(urlObj.pathname);
      } catch (_) {
        pathname = urlObj.pathname;
      }

      // Optional remote admin login via ?admin=<KEY> (legacy convenience for Docker / NAS / Server deployment)
      if (req.method === 'GET' && pathname === '/' && urlObj.searchParams.has('admin') && auth.hasAdminKey()) {
        if (auth.verifyAdminKey(urlObj.searchParams.get('admin'))) {
          const adminToken = auth.makeAdminCookieToken();
          res.writeHead(302, {
            'Set-Cookie': makeAdminCookieHeader(adminToken),
            Location: '/'
          });
          res.end();
          return;
        }
      }

      const isHost = auth.isLoopbackRequest(req);
      const isRemoteAdmin = auth.isRemoteAdmin(req);
      const activePort = getActivePort();

      // 1. Bootstrap Info
      if (req.method === 'GET' && pathname === '/api/info') {
        const authed = auth.isAuthorized(req, urlObj);
        const interfaces = getLanInterfaces();
        const physical = interfaces.filter((i) => !i.isVirtual);
        const primaryIp = (physical[0] || interfaces[0])?.address || '127.0.0.1';
        const disk = authed ? getDiskSpaceInfo(config.uploadDir) : null;

        sendJson(res, 200, {
          isHost,
          isRemoteAdmin,
          adminLoginEnabled: auth.hasAdminKey(),
          authorized: authed,
          port: activePort,
          hostname: os.hostname(),
          mdnsDomain: mdns ? mdns.hostDomain : `${os.hostname().toLowerCase()}.local`,
          mdnsAlias: mdns ? mdns.aliasDomain : 'lan-share.local',
          mdnsActive: mdns ? mdns.isActive() : false,
          primaryIp,
          interfaces: isHost ? interfaces : undefined,
          disk,
          limits: {
            maxUploadSizeBytes: config.maxUploadSizeBytes,
            minFreeDiskBytes: config.minFreeDiskBytes
          },
          devices: authed ? sse.getPresenceList() : [],
          settings: buildSafeSettingsDto(isHost),
          files: authed ? state.files.map(publicFileDto) : [],
          clips: authed ? state.clips : []
        });
        return;
      }

      // 1B. Remote Admin Login / Logout (with IP brute-force rate limiting)
      if (req.method === 'POST' && pathname === '/api/admin/login') {
        if (!auth.hasAdminKey()) {
          sendJson(res, 403, { ok: false, error: '当前未开启远程管理员口令' });
          return;
        }
        const rateCheck = auth.checkPinRateLimit(req);
        if (!rateCheck.allowed) {
          sendJson(
            res,
            429,
            {
              ok: false,
              retryAfterSec: rateCheck.retryAfterSec,
              error: `尝试次数过多，请等待 ${rateCheck.retryAfterSec} 秒后再试`
            },
            { 'Retry-After': String(rateCheck.retryAfterSec) }
          );
          return;
        }

        const body = await readJsonBody(req);
        const key = String(body.key || '').trim();
        if (auth.verifyAdminKey(key)) {
          auth.recordPinAttempt(req, true);
          const adminToken = auth.makeAdminCookieToken();
          sendJson(
            res,
            200,
            { ok: true },
            { 'Set-Cookie': makeAdminCookieHeader(adminToken) }
          );
        } else {
          const outcome = auth.recordPinAttempt(req, false);
          if (outcome.locked) {
            sendJson(
              res,
              429,
              {
                ok: false,
                retryAfterSec: outcome.retryAfterSec,
                error: `连续输错次数过多，已锁定 ${outcome.retryAfterSec} 秒`
              },
              { 'Retry-After': String(outcome.retryAfterSec) }
            );
          } else {
            sendJson(res, 401, {
              ok: false,
              remainingAttempts: outcome.remainingAttempts,
              error: `管理员口令不正确（还可尝试 ${outcome.remainingAttempts} 次）`
            });
          }
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/admin/logout') {
        sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': makeAdminCookieHeader('', 0) }
        );
        return;
      }

      // 2. PIN Auth (with IP brute-force rate limiting)
      if (req.method === 'POST' && pathname === '/api/auth') {
        const rateCheck = auth.checkPinRateLimit(req);
        if (!rateCheck.allowed) {
          sendJson(
            res,
            429,
            {
              ok: false,
              retryAfterSec: rateCheck.retryAfterSec,
              error: `尝试次数过多，请等待 ${rateCheck.retryAfterSec} 秒后再试`
            },
            { 'Retry-After': String(rateCheck.retryAfterSec) }
          );
          return;
        }

        const body = await readJsonBody(req);
        const pin = String(body.pin || '').trim();
        if (!state.settings.pinEnabled || pin === String(state.settings.pinCode)) {
          auth.recordPinAttempt(req, true);
          const token = auth.makePinToken();
          sendJson(
            res,
            200,
            { ok: true, token },
            { 'Set-Cookie': `lfs_token=${encodeURIComponent(token)}; Path=/; Max-Age=86400; SameSite=Lax` }
          );
        } else {
          const outcome = auth.recordPinAttempt(req, false);
          if (outcome.locked) {
            sendJson(
              res,
              429,
              {
                ok: false,
                retryAfterSec: outcome.retryAfterSec,
                error: `连续输错次数过多，已锁定 ${outcome.retryAfterSec} 秒`
              },
              { 'Retry-After': String(outcome.retryAfterSec) }
            );
          } else {
            sendJson(res, 401, {
              ok: false,
              remainingAttempts: outcome.remainingAttempts,
              error: `提取码不正确（还可尝试 ${outcome.remainingAttempts} 次）`
            });
          }
        }
        return;
      }

      // 3. Offline QR Code SVG
      if (req.method === 'GET' && pathname === '/api/qr') {
        const text = urlObj.searchParams.get('text') || `http://127.0.0.1:${activePort}`;
        if (text.length > 2048) {
          sendJson(res, 400, { error: '二维码内容过长（最多 2048 字符）' });
          return;
        }
        const dark = urlObj.searchParams.get('dark') || '#0f172a';
        const light = urlObj.searchParams.get('light') || '#ffffff';
        if (QRCode) {
          const svg = await QRCode.toString(text, {
            type: 'svg',
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark, light }
          });
          res.writeHead(200, {
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(svg);
        } else {
          res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('QR module unavailable');
        }
        return;
      }

      // 4. SSE Live Events + Device Presence
      if (req.method === 'GET' && pathname === '/api/events') {
        if (!auth.isAuthorized(req, urlObj)) {
          sendJson(res, 401, { error: '需要输入提取码' });
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no'
        });
        sse.registerClient(req, res, {
          ip: getClientIp(req),
          device: parseDeviceLabel(req.headers['user-agent']),
          isHost,
          connectedAt: Date.now()
        });
        return;
      }

      // 5A. Resumable Chunked Upload Endpoints (/api/upload/init & /api/upload/chunk)
      if (req.method === 'POST' && pathname === '/api/upload/init') {
        if (!ensureSendPermission(req, res, urlObj, isHost)) return;
        const body = await readJsonBody(req);
        const uploader = resolveSenderLabel(req, isHost);
        const result = uploadSessions.initOrResumeSession({
          clientIp: getClientIp(req),
          uploader,
          rawFileName: body.name,
          rawRelativePath: body.relativePath || '',
          totalSize: body.size || 0,
          lastModified: body.lastModified || 0,
          maxDownloads: body.maxDownloads || 0,
          expireMinutes: body.expireMinutes || 0
        });
        if (!result.ok) {
          sendJson(res, result.status || 400, { error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/upload/chunk') {
        if (!ensureSendPermission(req, res, urlObj, isHost)) return;
        const sessionId = urlObj.searchParams.get('sessionId') || '';
        const status = uploadSessions.getSessionStatus(sessionId, getClientIp(req));
        if (!status) {
          sendJson(res, 404, { error: '上传会话不存在或已过期' });
          return;
        }
        if (status.forbidden) {
          sendJson(res, 403, { error: '无权查看其他设备的上传会话' });
          return;
        }
        sendJson(res, 200, { ok: true, ...status });
        return;
      }

      if (req.method === 'PATCH' && pathname === '/api/upload/chunk') {
        if (!ensureSendPermission(req, res, urlObj, isHost)) return;
        const sessionId = urlObj.searchParams.get('sessionId') || req.headers['x-upload-session'] || '';
        const offset = Math.max(
          0,
          parseInt(urlObj.searchParams.get('offset') || req.headers['x-chunk-offset'] || '0', 10) || 0
        );
        const result = await uploadSessions.appendChunkStream(req, sessionId, offset, getClientIp(req));
        if (!result.ok) {
          sendJson(res, result.status || 400, { error: result.error, offset: result.offset });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'DELETE' && pathname === '/api/upload/chunk') {
        if (!ensureSendPermission(req, res, urlObj, isHost)) return;
        const sessionId = urlObj.searchParams.get('sessionId') || '';
        const result = uploadSessions.cancelSession(sessionId, getClientIp(req));
        if (result && result.status === 403) {
          sendJson(res, 403, { error: '无权取消其他设备的上传会话' });
          return;
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      // 5B. Single-Stream File Upload (with disk space & size limit protection)
      if (req.method === 'POST' && pathname === '/api/upload') {
        if (!ensureSendPermission(req, res, urlObj, isHost)) return;

        const rawNameHeader = req.headers['x-file-name'] || urlObj.searchParams.get('name') || '未命名文件';
        let originalName = '未命名文件';
        try {
          originalName = path.basename(decodeURIComponent(rawNameHeader));
        } catch (_) {
          originalName = path.basename(String(rawNameHeader));
        }

        let relativePath = '';
        if (req.headers['x-relative-path']) {
          try {
            relativePath = sanitizeRelativePath(decodeURIComponent(req.headers['x-relative-path']));
          } catch (_) {}
        }

        const maxDownloads = Math.max(0, parseInt(req.headers['x-max-downloads'] || '0', 10) || 0);
        const expireMinutes = Math.max(0, parseInt(req.headers['x-expire-minutes'] || '0', 10) || 0);
        const expiresAt = expireMinutes > 0 ? Date.now() + expireMinutes * 60 * 1000 : null;
        const expectedSize = Math.max(
          0,
          parseInt(req.headers['x-file-size'] || req.headers['content-length'] || '0', 10) || 0
        );

        const capCheck = validateUploadCapacity({
          uploadDir: config.uploadDir,
          incomingBytes: expectedSize,
          maxUploadSizeBytes: config.maxUploadSizeBytes,
          minFreeDiskBytes: config.minFreeDiskBytes
        });
        if (!capCheck.ok) {
          req.resume();
          sendJson(res, capCheck.status, { error: capCheck.error });
          return;
        }

        const existingFileIds = new Set(state.files.map((f) => f.id));
        const id = generateShortId(existingFileIds);
        const safeName = sanitizeDiskFilename(originalName);
        const storedName = `${id}_${safeName}`;
        const tempPath = path.join(config.uploadDir, `.uploading_${storedName}`);
        const finalPath = path.join(config.uploadDir, storedName);

        let receivedBytes = 0;
        let aborted = false;
        const writeStream = fs.createWriteStream(tempPath);

        const cleanupTemp = () => {
          if (aborted) return;
          aborted = true;
          writeStream.destroy();
          fs.unlink(tempPath, () => {});
        };

        req.on('aborted', cleanupTemp);
        req.on('error', cleanupTemp);
        req.on('close', () => {
          if (!req.complete && !writeStream.writableFinished) {
            cleanupTemp();
          }
        });
        writeStream.on('error', (err) => {
          cleanupTemp();
          if (!res.headersSent) {
            sendJson(res, 500, { error: `写入磁盘失败: ${err.message}` });
          }
        });

        req.on('data', (chunk) => {
          receivedBytes += chunk.length;
          if (config.maxUploadSizeBytes > 0 && receivedBytes > config.maxUploadSizeBytes) {
            req.unpipe(writeStream);
            cleanupTemp();
            if (!res.headersSent) {
              sendJson(res, 413, { error: '上传字节超过系统允许的单文件体积上限' });
            }
          }
        });

        writeStream.on('finish', () => {
          if (aborted) return;
          if (expectedSize > 0 && receivedBytes !== expectedSize) {
            cleanupTemp();
            if (!res.headersSent) {
              sendJson(res, 400, { error: '上传已取消或字节不完整' });
            }
            return;
          }
          try {
            fs.renameSync(tempPath, finalPath);
          } catch (err) {
            cleanupTemp();
            sendJson(res, 500, { error: `保存文件失败: ${err.message}` });
            return;
          }

          const item = {
            id,
            originalName,
            relativePath,
            storedName,
            note: '',
            pinned: false,
            size: receivedBytes,
            mime: getMimeType(originalName),
            category: getFileCategory(originalName),
            uploadedAt: Date.now(),
            uploader: resolveSenderLabel(req, isHost),
            downloads: 0,
            maxDownloads,
            expiresAt
          };

          state.files.unshift(item);
          store.saveState();

          const dto = publicFileDto(item);
          sse.broadcastEvent('file-added', dto);
          sendJson(res, 200, { ok: true, file: dto });
        });

        req.pipe(writeStream);
        return;
      }

      // 5C. Zero-Copy Local File / Directory Mount (Host Only)
      if (req.method === 'POST' && pathname === '/api/host/mount') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机挂载本地路径' });
          return;
        }
        const body = await readJsonBody(req);
        const targetPath = String(body.path || '').trim();
        if (!targetPath) {
          sendJson(res, 400, { error: '请输入要挂载的本地文件或文件夹完整路径' });
          return;
        }
        try {
          const result = mountLocalPath({
            targetPath,
            note: body.note || '',
            maxDownloads: body.maxDownloads || 0,
            expireMinutes: body.expireMinutes || 0,
            store,
            sse
          });
          sendJson(res, 200, { ok: true, ...result });
        } catch (err) {
          sendJson(res, 400, { error: err.message || '挂载路径失败' });
        }
        return;
      }

      // 6. Streaming Multi-File / Sub-Folder ZIP Download (/api/zip?ids=a,b,c or ?folder=dir/sub)
      if (req.method === 'GET' && pathname === '/api/zip') {
        if (!auth.isAuthorized(req, urlObj)) {
          res.writeHead(302, { Location: '/' });
          res.end();
          return;
        }
        const idsParam = (urlObj.searchParams.get('ids') || '').trim();
        const folderParam = sanitizeRelativePath(urlObj.searchParams.get('folder') || '');
        const forceZip64 = urlObj.searchParams.get('zip64') === '1';

        let targets = state.files;
        let archiveLabel = '';

        if (folderParam) {
          const prefix = `${folderParam}/`;
          const folderBaseName = path.posix.basename(folderParam);
          archiveLabel = folderBaseName;
          targets = state.files
            .filter((f) => f.relativePath && f.relativePath.startsWith(prefix))
            .map((f) => ({
              ...f,
              // Keep the selected folder name as top-level directory inside the downloaded ZIP
              zipEntryPath: `${folderBaseName}/${f.relativePath.slice(prefix.length)}`
            }));
        } else if (idsParam) {
          const wanted = new Set(idsParam.split(',').map((s) => s.trim()).filter(Boolean));
          targets = state.files.filter((f) => wanted.has(f.id));
        }

        await streamZipBundle(req, res, targets, {
          uploadDir: config.uploadDir,
          resolveDiskPath: (item) => store.resolveItemDiskPath(item),
          archiveLabel,
          forceZip64,
          onEntryDownloaded: (item) => {
            const realItem = state.files.find((f) => f.id === item.id);
            if (realItem) fileStream.recordFileDownload(realItem);
          }
        });
        return;
      }

      // 7. Update File Metadata (Note / Pin / MaxDownloads)
      if (req.method === 'PATCH' && pathname.startsWith('/api/files/')) {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机编辑文件信息' });
          return;
        }
        const id = pathname.slice('/api/files/'.length).trim();
        const item = state.files.find((f) => f.id === id);
        if (!item) {
          sendJson(res, 404, { error: '文件不存在' });
          return;
        }
        const body = await readJsonBody(req);
        if (typeof body.note === 'string') {
          item.note = body.note.trim().slice(0, 140);
        }
        if (typeof body.pinned === 'boolean') {
          item.pinned = body.pinned;
        }
        if (typeof body.maxDownloads === 'number') {
          item.maxDownloads = Math.max(0, Math.floor(body.maxDownloads));
        }
        store.saveState();
        const dto = publicFileDto(item);
        sse.broadcastEvent('file-updated', dto);
        sendJson(res, 200, { ok: true, file: dto });
        return;
      }

      // 8. Soft Trash & Undo Restore
      if (req.method === 'POST' && pathname === '/api/files/trash') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机移除共享文件' });
          return;
        }
        const body = await readJsonBody(req);
        const result = store.trashFiles(body.ids);
        if (!result) {
          sendJson(res, 404, { error: '未找到要移除的文件' });
          return;
        }
        sse.broadcastEvent('files-removed', { ids: result.removedIds });
        sendJson(res, 200, { ok: true, trashToken: result.trashToken, count: result.count });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/files/restore') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机撤销删除' });
          return;
        }
        const body = await readJsonBody(req);
        const result = store.restoreTrash(body.trashToken);
        if (!result) {
          sendJson(res, 410, { error: '撤销时间已过，文件已彻底移除' });
          return;
        }
        const filesDto = state.files.map(publicFileDto);
        sse.broadcastEvent('files-restored', { files: filesDto });
        sendJson(res, 200, { ok: true, files: filesDto, restoredCount: result.restoredCount });
        return;
      }

      // Legacy single DELETE endpoint (immediate delete)
      if (req.method === 'DELETE' && pathname.startsWith('/api/files/')) {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机移除共享文件' });
          return;
        }
        const id = pathname.slice('/api/files/'.length).trim();
        const idx = state.files.findIndex((f) => f.id === id);
        if (idx === -1) {
          sendJson(res, 404, { error: '文件不存在' });
          return;
        }
        const [removed] = state.files.splice(idx, 1);
        store.saveState();
        store.unlinkPhysicalFileIfManaged(removed);
        sse.broadcastEvent('files-removed', { ids: [id] });
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/host/clear-all') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机清空列表' });
          return;
        }
        for (const f of state.files) {
          store.unlinkPhysicalFileIfManaged(f);
        }
        state.files = [];
        store.saveState();
        sse.broadcastEvent('files-cleared', {});
        sendJson(res, 200, { ok: true });
        return;
      }

      // 9. Shared Clipboard / Text Snippets API
      if (req.method === 'POST' && pathname === '/api/clips') {
        if (!ensureSendPermission(req, res, urlObj, isHost)) return;
        const body = await readJsonBody(req);
        const content = String(body.content || '').trim();
        if (!content) {
          sendJson(res, 400, { error: '文本内容不能为空' });
          return;
        }
        if (content.length > 50000) {
          sendJson(res, 400, { error: '单条文本最长支持 50,000 字符' });
          return;
        }
        const existingClipIds = new Set(state.clips.map((c) => c.id));
        const clip = {
          id: generateShortId(existingClipIds),
          content,
          sender: resolveSenderLabel(req, isHost),
          createdAt: Date.now()
        };
        state.clips.unshift(clip);
        if (state.clips.length > 60) state.clips.length = 60;
        store.saveState();
        sse.broadcastEvent('clip-added', clip);
        sendJson(res, 200, { ok: true, clip });
        return;
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/clips/')) {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机移除文本记录' });
          return;
        }
        const id = pathname.slice('/api/clips/'.length).trim();
        state.clips = state.clips.filter((c) => c.id !== id);
        store.saveState();
        sse.broadcastEvent('clip-removed', { id });
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/host/clear-clips') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机清空剪贴板' });
          return;
        }
        state.clips = [];
        store.saveState();
        sse.broadcastEvent('clips-cleared', {});
        sendJson(res, 200, { ok: true });
        return;
      }

      // 10. Host Settings & System File Manager Folder
      if (req.method === 'POST' && pathname === '/api/host/settings') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机修改共享设置' });
          return;
        }
        const body = await readJsonBody(req);
        const prevPin = String(state.settings.pinCode || '');
        let pinChanged = false;
        let adminKeyChanged = false;
        let generatedAdminKey = '';

        if (typeof body.allowGuestUpload === 'boolean') {
          state.settings.allowGuestUpload = body.allowGuestUpload;
        }
        if (typeof body.pinEnabled === 'boolean') {
          state.settings.pinEnabled = body.pinEnabled;
        }
        if (body.rotatePin === true) {
          state.settings.pinEnabled = true;
          const desiredLen = Math.min(8, Math.max(4, prevPin.length || 4));
          state.settings.pinCode = generateRandomPin(desiredLen, prevPin);
          pinChanged = true;
        } else if (typeof body.pinCode === 'string' && /^\d{4,8}$/.test(body.pinCode.trim())) {
          const nextPin = body.pinCode.trim();
          if (nextPin !== prevPin) pinChanged = true;
          state.settings.pinCode = nextPin;
        }

        if (body.rotateAdminKey === true) {
          generatedAdminKey = generateRandomAdminKey(12);
          state.settings.adminKeyHash = auth.hashAdminKey(generatedAdminKey);
          state.settings.adminKeyVersion = (Number(state.settings.adminKeyVersion) || 1) + 1;
          adminKeyChanged = true;
        } else if (body.disableAdminKey === true) {
          state.settings.adminKeyHash = '';
          state.settings.adminKeyVersion = (Number(state.settings.adminKeyVersion) || 1) + 1;
          adminKeyChanged = true;
        } else if (typeof body.adminKey === 'string') {
          const nextAdminKey = body.adminKey.trim();
          if (nextAdminKey.length < 4 || nextAdminKey.length > 64) {
            sendJson(res, 400, { error: '管理员口令长度需为 4–64 个字符' });
            return;
          }
          state.settings.adminKeyHash = auth.hashAdminKey(nextAdminKey);
          state.settings.adminKeyVersion = (Number(state.settings.adminKeyVersion) || 1) + 1;
          adminKeyChanged = true;
        }

        store.saveState();
        sse.broadcastEvent('settings-changed', {
          allowGuestUpload: state.settings.allowGuestUpload,
          pinEnabled: state.settings.pinEnabled,
          adminLoginEnabled: auth.hasAdminKey(),
          ...(pinChanged ? { pinRotated: true } : {}),
          ...(adminKeyChanged ? { adminRotated: true } : {})
        });

        const extraHeaders = {};
        // Keep the current remote admin session alive when rotating/updating its own key
        if (adminKeyChanged && isRemoteAdmin) {
          const nextToken = auth.makeAdminCookieToken();
          extraHeaders['Set-Cookie'] = nextToken
            ? makeAdminCookieHeader(nextToken)
            : makeAdminCookieHeader('', 0);
        }

        sendJson(
          res,
          200,
          {
            ok: true,
            settings: buildSafeSettingsDto(true),
            pinChanged,
            adminKeyChanged,
            ...(generatedAdminKey ? { generatedAdminKey } : {})
          },
          extraHeaders
        );
        return;
      }

      if (req.method === 'POST' && pathname === '/api/host/open-folder') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机打开文件夹' });
          return;
        }
        if (process.platform === 'win32') {
          execFile('explorer.exe', [config.uploadDir], () => {});
        } else if (process.platform === 'darwin') {
          execFile('open', [config.uploadDir], () => {});
        } else {
          execFile('xdg-open', [config.uploadDir], () => {});
        }
        sendJson(res, 200, { ok: true, path: config.uploadDir });
        return;
      }

      // 11. Short Direct Download URL (/d/:id) & Inline Preview (/p/:id)
      if ((req.method === 'GET' || req.method === 'HEAD') && (pathname.startsWith('/d/') || pathname.startsWith('/p/'))) {
        const inlineMode = pathname.startsWith('/p/');
        const parts = pathname.split('/').filter(Boolean);
        const fileId = parts[1];
        const fileItem = state.files.find((f) => f.id === fileId);

        if (!fileItem) {
          res.writeHead(404, {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Content-Type-Options': 'nosniff'
          });
          res.end(renderNotFoundPage());
          return;
        }

        if (!auth.isAuthorized(req, urlObj)) {
          res.writeHead(302, { Location: `/?target=${encodeURIComponent(fileId)}` });
          res.end();
          return;
        }

        fileStream.streamSharedFile(req, res, fileItem, inlineMode);
        return;
      }

      // 12. Static Frontend Assets (with strict directory boundary check & SEA embedded asset support)
      if (req.method === 'GET' || req.method === 'HEAD') {
        const relRequest = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const safePath = path.resolve(config.publicDir, relRequest);
        const relativeToPublic = path.relative(config.publicDir, safePath);
        if (relativeToPublic.startsWith('..') || path.isAbsolute(relativeToPublic)) {
          sendJson(res, 403, { error: '非法路径' });
          return;
        }
        const seaAssetKey = `public/${relativeToPublic.replace(/\\/g, '/')}`;
        serveStaticFile(req, res, safePath, seaAssetKey);
        return;
      }

      sendJson(res, 404, { error: '未知接口' });
    } catch (err) {
      console.error('[Server Error]', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: err.message || '服务器内部错误' });
      }
    }
  };
}

module.exports = {
  createRequestHandler
};
