'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function createStateStore({
  uploadDir,
  metaPath,
  trashRetentionMs = 6500,
  expireSweepIntervalMs = 20000,
  orphanTempMaxAgeMs = 30 * 60 * 1000,
  onFilesExpired = null
}) {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const resolvedMetaPath = metaPath || path.join(uploadDir, '.meta.json');

  const state = {
    settings: {
      allowGuestUpload: false,
      pinEnabled: false,
      pinCode: '2580',
      adminKeyHash: '',
      adminKeyVersion: 1
    },
    files: [],
    clips: []
  };

  // Soft-deleted files pending permanent unlink: trashToken -> { entries, timer }
  const pendingTrash = new Map();
  let sweepTimer = null;

  function resolveItemDiskPath(file) {
    if (!file) return '';
    if (file.externalPath) return file.externalPath;
    if (file.storedName) return path.join(uploadDir, file.storedName);
    return '';
  }

  function unlinkPhysicalFileIfManaged(file) {
    if (!file || file.isMounted || file.externalPath || !file.storedName) return;
    fs.unlink(path.join(uploadDir, file.storedName), () => {});
  }

  function cleanupOrphanTempFiles(maxAgeMs = orphanTempMaxAgeMs) {
    const cleaned = [];
    try {
      const now = Date.now();
      const entries = fs.readdirSync(uploadDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const isTempUpload = entry.name.startsWith('.uploading_') || entry.name.startsWith('.chunk_');
        if (!isTempUpload) continue;
        const fullPath = path.join(uploadDir, entry.name);
        try {
          const stats = fs.statSync(fullPath);
          if (maxAgeMs <= 0 || now - stats.mtimeMs >= maxAgeMs) {
            fs.unlinkSync(fullPath);
            cleaned.push(entry.name);
          }
        } catch (_) {}
      }
    } catch (_) {}
    return cleaned;
  }

  function saveState() {
    try {
      const tmpPath = `${resolvedMetaPath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
      fs.renameSync(tmpPath, resolvedMetaPath);
    } catch (err) {
      console.error('[Meta] 保存元数据失败:', err.message);
    }
  }

  function loadState() {
    try {
      if (fs.existsSync(resolvedMetaPath)) {
        const raw = JSON.parse(fs.readFileSync(resolvedMetaPath, 'utf8'));
        if (raw && typeof raw === 'object') {
          state.settings = { ...state.settings, ...(raw.settings || {}) };
          if (Array.isArray(raw.files)) {
            state.files = raw.files.filter((f) => {
              if (!f) return false;
              const diskPath = resolveItemDiskPath(f);
              if (!diskPath) return false;
              try {
                return fs.statSync(diskPath).isFile();
              } catch (_) {
                return false;
              }
            });
          }
          if (Array.isArray(raw.clips)) {
            state.clips = raw.clips.slice(0, 60);
          }
        }
      }
    } catch (err) {
      console.error('[Meta] 读取元数据失败，将初始化新列表:', err.message);
    }
    saveState();
  }

  function sweepExpiredFiles() {
    const now = Date.now();
    const expiredIds = [];
    state.files = state.files.filter((f) => {
      if (f.expiresAt && now >= f.expiresAt) {
        expiredIds.push(f.id);
        unlinkPhysicalFileIfManaged(f);
        return false;
      }
      return true;
    });
    if (expiredIds.length > 0) {
      saveState();
      if (typeof onFilesExpired === 'function') {
        onFilesExpired(expiredIds);
      }
    }
    return expiredIds;
  }

  function startExpirationSweep() {
    if (sweepTimer || expireSweepIntervalMs <= 0) return;
    sweepTimer = setInterval(sweepExpiredFiles, expireSweepIntervalMs);
    sweepTimer.unref();
  }

  function trashFiles(ids) {
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    const removedEntries = [];

    for (let i = state.files.length - 1; i >= 0; i--) {
      if (wanted.has(state.files[i].id)) {
        removedEntries.push({ index: i, file: state.files[i] });
        state.files.splice(i, 1);
      }
    }

    if (removedEntries.length === 0) return null;

    saveState();
    const removedIds = removedEntries.map((e) => e.file.id);
    const trashToken = crypto.randomBytes(8).toString('hex');

    const timer = setTimeout(() => {
      const record = pendingTrash.get(trashToken);
      if (!record) return;
      pendingTrash.delete(trashToken);
      for (const entry of record.entries) {
        unlinkPhysicalFileIfManaged(entry.file);
      }
    }, trashRetentionMs);
    timer.unref?.();

    pendingTrash.set(trashToken, { entries: removedEntries.reverse(), timer });
    return { trashToken, removedIds, count: removedEntries.length };
  }

  function restoreTrash(token) {
    const record = pendingTrash.get(String(token || ''));
    if (!record) return null;
    clearTimeout(record.timer);
    pendingTrash.delete(String(token));

    for (const entry of record.entries) {
      const insertAt = Math.min(entry.index, state.files.length);
      state.files.splice(insertAt, 0, entry.file);
    }
    saveState();
    return { restoredCount: record.entries.length };
  }

  function dispose() {
    if (sweepTimer) {
      clearInterval(sweepTimer);
      sweepTimer = null;
    }
    for (const record of pendingTrash.values()) {
      clearTimeout(record.timer);
    }
    pendingTrash.clear();
  }

  cleanupOrphanTempFiles(orphanTempMaxAgeMs);
  loadState();
  startExpirationSweep();

  return {
    state,
    uploadDir,
    resolveItemDiskPath,
    unlinkPhysicalFileIfManaged,
    cleanupOrphanTempFiles,
    loadState,
    saveState,
    sweepExpiredFiles,
    trashFiles,
    restoreTrash,
    dispose
  };
}

module.exports = {
  createStateStore
};
