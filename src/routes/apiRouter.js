'use strict';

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

function createRequestHandler({ config, store, auth, sse, fileStream, getActivePort }) {
  const { state } = store;

  return async function handleRequest(req, res) {
    try {
      const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      let pathname = '/';
      try {
        pathname = decodeURIComponent(urlObj.pathname);
      } catch (_) {
        pathname = urlObj.pathname;
      }

      // Optional remote admin login when ADMIN_KEY env is configured (for Docker / NAS / Server deployment)
      if (req.method === 'GET' && pathname === '/' && auth.adminKey && urlObj.searchParams.get('admin') === auth.adminKey) {
        const adminToken = auth.makeAdminCookieToken();
        res.writeHead(302, {
          'Set-Cookie': `lfs_admin=${encodeURIComponent(adminToken)}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax`,
          Location: '/'
        });
        res.end();
        return;
      }

      const isHost = auth.isLoopbackRequest(req);
      const activePort = getActivePort();

      // 1. Bootstrap Info
      if (req.method === 'GET' && pathname === '/api/info') {
        const authed = auth.isAuthorized(req, urlObj);
        const interfaces = getLanInterfaces();
        const primaryIp = interfaces[0]?.address || '127.0.0.1';
        sendJson(res, 200, {
          isHost,
          authorized: authed,
          port: activePort,
          hostname: os.hostname(),
          primaryIp,
          interfaces: isHost ? interfaces : undefined,
          devices: authed ? sse.getPresenceList() : [],
          settings: {
            allowGuestUpload: state.settings.allowGuestUpload,
            pinEnabled: state.settings.pinEnabled,
            ...(isHost ? { pinCode: state.settings.pinCode } : {})
          },
          files: authed ? state.files.map(publicFileDto) : [],
          clips: authed ? state.clips : []
        });
        return;
      }

      // 2. PIN Auth
      if (req.method === 'POST' && pathname === '/api/auth') {
        const body = await readJsonBody(req);
        const pin = String(body.pin || '').trim();
        if (!state.settings.pinEnabled || pin === String(state.settings.pinCode)) {
          const token = auth.makePinToken();
          sendJson(
            res,
            200,
            { ok: true, token },
            { 'Set-Cookie': `lfs_token=${encodeURIComponent(token)}; Path=/; Max-Age=86400; SameSite=Lax` }
          );
        } else {
          sendJson(res, 401, { ok: false, error: '提取码不正确' });
        }
        return;
      }

      // 3. Offline QR Code SVG
      if (req.method === 'GET' && pathname === '/api/qr') {
        const text = urlObj.searchParams.get('text') || `http://127.0.0.1:${activePort}`;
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
            'Cache-Control': 'no-cache'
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

      // 5. Streaming File Upload (supports folders via X-Relative-Path, notes & burn limits)
      if (req.method === 'POST' && pathname === '/api/upload') {
        if (!isHost) {
          if (!auth.isAuthorized(req, urlObj)) {
            sendJson(res, 401, { error: '请先验证提取码' });
            return;
          }
          if (!state.settings.allowGuestUpload) {
            sendJson(res, 403, { error: '房主当前未开启同事回传权限' });
            return;
          }
        }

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

        const expectedSize = parseInt(req.headers['x-file-size'] || req.headers['content-length'] || '0', 10);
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
        writeStream.on('error', (err) => {
          cleanupTemp();
          if (!res.headersSent) {
            sendJson(res, 500, { error: `写入磁盘失败: ${err.message}` });
          }
        });

        req.on('data', (chunk) => {
          receivedBytes += chunk.length;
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
            uploader: isHost ? '本机分享' : `${parseDeviceLabel(req.headers['user-agent'])} (${getClientIp(req)})`,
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

      // 6. Streaming Multi-File ZIP Download (/api/zip?ids=a,b,c)
      if (req.method === 'GET' && pathname === '/api/zip') {
        if (!auth.isAuthorized(req, urlObj)) {
          res.writeHead(302, { Location: '/' });
          res.end();
          return;
        }
        const idsParam = (urlObj.searchParams.get('ids') || '').trim();
        let targets = state.files;
        if (idsParam) {
          const wanted = new Set(idsParam.split(',').map((s) => s.trim()).filter(Boolean));
          targets = state.files.filter((f) => wanted.has(f.id));
        }
        await streamZipBundle(req, res, targets, {
          uploadDir: config.uploadDir,
          onEntryDownloaded: (item) => fileStream.recordFileDownload(item)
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
        fs.unlink(path.join(config.uploadDir, removed.storedName), () => {});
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
          fs.unlink(path.join(config.uploadDir, f.storedName), () => {});
        }
        state.files = [];
        store.saveState();
        sse.broadcastEvent('files-cleared', {});
        sendJson(res, 200, { ok: true });
        return;
      }

      // 9. Shared Clipboard / Text Snippets API
      if (req.method === 'POST' && pathname === '/api/clips') {
        if (!isHost) {
          if (!auth.isAuthorized(req, urlObj)) {
            sendJson(res, 401, { error: '请先验证提取码' });
            return;
          }
          if (!state.settings.allowGuestUpload) {
            sendJson(res, 403, { error: '房主未开启同事发送权限' });
            return;
          }
        }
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
          sender: isHost ? '本机分享' : `${parseDeviceLabel(req.headers['user-agent'])} (${getClientIp(req)})`,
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

      // 10. Host Settings & Explorer Folder
      if (req.method === 'POST' && pathname === '/api/host/settings') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机修改共享设置' });
          return;
        }
        const body = await readJsonBody(req);
        if (typeof body.allowGuestUpload === 'boolean') {
          state.settings.allowGuestUpload = body.allowGuestUpload;
        }
        if (typeof body.pinEnabled === 'boolean') {
          state.settings.pinEnabled = body.pinEnabled;
        }
        if (typeof body.pinCode === 'string' && /^\d{4,8}$/.test(body.pinCode.trim())) {
          state.settings.pinCode = body.pinCode.trim();
        }
        store.saveState();
        sse.broadcastEvent('settings-changed', {
          allowGuestUpload: state.settings.allowGuestUpload,
          pinEnabled: state.settings.pinEnabled
        });
        sendJson(res, 200, { ok: true, settings: state.settings });
        return;
      }

      if (req.method === 'POST' && pathname === '/api/host/open-folder') {
        if (!isHost) {
          sendJson(res, 403, { error: '仅允许本机打开文件夹' });
          return;
        }
        if (process.platform === 'win32') {
          execFile('explorer.exe', [config.uploadDir], () => {});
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
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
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

      // 12. Static Frontend Assets (with strict directory boundary check)
      if (req.method === 'GET' || req.method === 'HEAD') {
        const relRequest = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const safePath = path.resolve(config.publicDir, relRequest);
        const relativeToPublic = path.relative(config.publicDir, safePath);
        if (relativeToPublic.startsWith('..') || path.isAbsolute(relativeToPublic)) {
          sendJson(res, 403, { error: '非法路径' });
          return;
        }
        serveStaticFile(req, res, safePath);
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
