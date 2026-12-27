'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  getMimeType,
  getFileCategory,
  generateShortId,
  sanitizeDiskFilename,
  sanitizeRelativePath,
  publicFileDto
} = require('../utils/fileUtils');
const { validateUploadCapacity } = require('./diskService');

function createUploadSessionService({
  uploadDir,
  store,
  sse,
  sessionTtlMs = 6 * 60 * 60 * 1000,
  maxUploadSizeBytes = 0,
  minFreeDiskBytes = 0
}) {
  // Map<sessionId, SessionRecord>
  const sessions = new Map();
  // Map<fingerprintKey, sessionId>
  const fingerprintIndex = new Map();

  function buildFingerprint({ clientIp, originalName, relativePath, totalSize, lastModified }) {
    if (!totalSize || totalSize <= 0) return '';
    return crypto
      .createHash('sha1')
      .update(`${clientIp}|${originalName}|${relativePath || ''}|${totalSize}|${lastModified || 0}`)
      .digest('hex')
      .slice(0, 24);
  }

  function sweepStaleSessions() {
    const now = Date.now();
    for (const [sid, session] of sessions.entries()) {
      if (now - session.updatedAt > sessionTtlMs) {
        sessions.delete(sid);
        if (session.fingerprint) fingerprintIndex.delete(session.fingerprint);
        fs.unlink(session.tempPath, () => {});
      }
    }
  }

  const timer = setInterval(sweepStaleSessions, 15 * 60 * 1000);
  timer.unref?.();

  function initOrResumeSession({
    clientIp,
    uploader,
    rawFileName,
    rawRelativePath = '',
    totalSize = 0,
    lastModified = 0,
    maxDownloads = 0,
    expireMinutes = 0
  }) {
    const originalName = path.basename(String(rawFileName || '未命名文件'));
    const relativePath = sanitizeRelativePath(rawRelativePath);
    const parsedTotal = Math.max(0, Number(totalSize) || 0);

    const capCheck = validateUploadCapacity({
      uploadDir,
      incomingBytes: parsedTotal,
      maxUploadSizeBytes,
      minFreeDiskBytes
    });
    if (!capCheck.ok) {
      return { ok: false, status: capCheck.status, error: capCheck.error };
    }

    const fingerprint = buildFingerprint({
      clientIp,
      originalName,
      relativePath,
      totalSize: parsedTotal,
      lastModified
    });

    if (fingerprint && fingerprintIndex.has(fingerprint)) {
      const existingId = fingerprintIndex.get(fingerprint);
      const existing = sessions.get(existingId);
      if (existing && fs.existsSync(existing.tempPath)) {
        try {
          const st = fs.statSync(existing.tempPath);
          if (st.size <= existing.totalSize) {
            existing.offset = st.size;
            existing.updatedAt = Date.now();
            return {
              ok: true,
              resumed: st.size > 0,
              sessionId: existing.sessionId,
              offset: existing.offset,
              totalSize: existing.totalSize
            };
          }
        } catch (_) {}
      }
      fingerprintIndex.delete(fingerprint);
    }

    const existingFileIds = new Set(store.state.files.map((f) => f.id));
    const fileId = generateShortId(existingFileIds);
    const sessionId = crypto.randomBytes(12).toString('hex');
    const safeName = sanitizeDiskFilename(originalName);
    const storedName = `${fileId}_${safeName}`;
    const tempPath = path.join(uploadDir, `.chunk_${sessionId}_${storedName}`);
    const finalPath = path.join(uploadDir, storedName);

    fs.writeFileSync(tempPath, Buffer.alloc(0));

    const record = {
      sessionId,
      clientIp: String(clientIp || ''),
      fingerprint,
      fileId,
      originalName,
      relativePath,
      storedName,
      tempPath,
      finalPath,
      totalSize: parsedTotal,
      offset: 0,
      uploader,
      maxDownloads: Math.max(0, Math.floor(Number(maxDownloads) || 0)),
      expireMinutes: Math.max(0, Math.floor(Number(expireMinutes) || 0)),
      writing: false,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    sessions.set(sessionId, record);
    if (fingerprint) {
      fingerprintIndex.set(fingerprint, sessionId);
    }

    return {
      ok: true,
      resumed: false,
      sessionId,
      offset: 0,
      totalSize: parsedTotal
    };
  }

  function isSessionOwner(session, clientIp) {
    if (!session || !session.clientIp) return true;
    return session.clientIp === String(clientIp || '');
  }

  function getSessionStatus(sessionId, clientIp) {
    const session = sessions.get(String(sessionId || ''));
    if (!session) return null;
    if (!isSessionOwner(session, clientIp)) return { forbidden: true };
    try {
      const st = fs.statSync(session.tempPath);
      session.offset = st.size;
    } catch (_) {
      sessions.delete(session.sessionId);
      if (session.fingerprint) fingerprintIndex.delete(session.fingerprint);
      return null;
    }
    return {
      sessionId: session.sessionId,
      offset: session.offset,
      totalSize: session.totalSize
    };
  }

  function appendChunkStream(req, sessionId, clientOffset, clientIp) {
    return new Promise((resolve) => {
      const session = sessions.get(String(sessionId || ''));
      if (!session) {
        resolve({ ok: false, status: 404, error: '上传会话不存在或已过期' });
        return;
      }
      if (!isSessionOwner(session, clientIp)) {
        resolve({ ok: false, status: 403, error: '无权操作其他设备的上传会话' });
        return;
      }
      if (session.writing) {
        resolve({ ok: false, status: 409, error: '当前会话正在写入另一分片' });
        return;
      }

      let diskOffset = 0;
      try {
        diskOffset = fs.statSync(session.tempPath).size;
      } catch (_) {
        sessions.delete(session.sessionId);
        resolve({ ok: false, status: 404, error: '临时分片文件已丢失，请重新发起上传' });
        return;
      }

      session.offset = diskOffset;
      if (clientOffset !== diskOffset) {
        resolve({
          ok: false,
          status: 409,
          error: '分片偏移不匹配',
          offset: diskOffset
        });
        return;
      }

      const contentLen = Math.max(0, parseInt(req.headers['content-length'] || '0', 10) || 0);
      const capCheck = validateUploadCapacity({
        uploadDir,
        incomingBytes: contentLen,
        maxUploadSizeBytes: 0,
        minFreeDiskBytes
      });
      if (!capCheck.ok) {
        resolve({ ok: false, status: capCheck.status, error: capCheck.error });
        return;
      }

      session.writing = true;
      let chunkBytes = 0;
      let failed = false;

      const writeStream = fs.createWriteStream(session.tempPath, { flags: 'a' });

      const failAndTruncate = (status, error) => {
        if (failed) return;
        failed = true;
        session.writing = false;
        writeStream.destroy();
        try {
          fs.truncateSync(session.tempPath, diskOffset);
        } catch (_) {}
        resolve({ ok: false, status, error, offset: diskOffset });
      };

      req.on('aborted', () => failAndTruncate(499, '客户端中断分片传输'));
      req.on('error', (err) => failAndTruncate(500, err.message));
      writeStream.on('error', (err) => failAndTruncate(500, `写入分片失败: ${err.message}`));

      req.on('data', (buf) => {
        chunkBytes += buf.length;
        if (session.totalSize > 0 && diskOffset + chunkBytes > session.totalSize) {
          req.unpipe(writeStream);
          failAndTruncate(400, '分片累计字节超出文件总大小');
        }
      });

      writeStream.on('finish', () => {
        if (failed) return;
        session.writing = false;
        session.offset = diskOffset + chunkBytes;
        session.updatedAt = Date.now();

        if (session.totalSize === 0 || session.offset >= session.totalSize) {
          const finalized = finalizeSession(session.sessionId);
          resolve(finalized);
          return;
        }

        resolve({
          ok: true,
          completed: false,
          offset: session.offset,
          totalSize: session.totalSize
        });
      });

      req.pipe(writeStream);
    });
  }

  function finalizeSession(sessionId) {
    const session = sessions.get(String(sessionId || ''));
    if (!session) {
      return { ok: false, status: 404, error: '上传会话不存在' };
    }

    let finalSize = session.offset;
    try {
      finalSize = fs.statSync(session.tempPath).size;
    } catch (_) {
      sessions.delete(session.sessionId);
      return { ok: false, status: 404, error: '临时上传文件不存在' };
    }

    if (session.totalSize > 0 && finalSize !== session.totalSize) {
      return {
        ok: false,
        status: 400,
        error: `文件尚未传输完整 (${finalSize} / ${session.totalSize})`,
        offset: finalSize
      };
    }

    sessions.delete(session.sessionId);
    if (session.fingerprint) {
      fingerprintIndex.delete(session.fingerprint);
    }

    try {
      fs.renameSync(session.tempPath, session.finalPath);
    } catch (err) {
      fs.unlink(session.tempPath, () => {});
      return { ok: false, status: 500, error: `保存文件失败: ${err.message}` };
    }

    const expiresAt = session.expireMinutes > 0
      ? Date.now() + session.expireMinutes * 60 * 1000
      : null;

    const item = {
      id: session.fileId,
      originalName: session.originalName,
      relativePath: session.relativePath,
      storedName: session.storedName,
      note: '',
      pinned: false,
      size: finalSize,
      mime: getMimeType(session.originalName),
      category: getFileCategory(session.originalName),
      uploadedAt: Date.now(),
      uploader: session.uploader,
      downloads: 0,
      maxDownloads: session.maxDownloads,
      expiresAt
    };

    store.state.files.unshift(item);
    store.saveState();

    const dto = publicFileDto(item);
    sse.broadcastEvent('file-added', dto);
    return {
      ok: true,
      completed: true,
      offset: finalSize,
      file: dto
    };
  }

  function cancelSession(sessionId, clientIp) {
    const session = sessions.get(String(sessionId || ''));
    if (!session) return { ok: false, status: 404 };
    if (!isSessionOwner(session, clientIp)) return { ok: false, status: 403 };
    sessions.delete(session.sessionId);
    if (session.fingerprint) fingerprintIndex.delete(session.fingerprint);
    fs.unlink(session.tempPath, () => {});
    return { ok: true };
  }

  function dispose() {
    clearInterval(timer);
    sessions.clear();
    fingerprintIndex.clear();
  }

  return {
    initOrResumeSession,
    getSessionStatus,
    appendChunkStream,
    finalizeSession,
    cancelSession,
    dispose
  };
}

module.exports = {
  createUploadSessionService
};
