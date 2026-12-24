'use strict';

const fs = require('fs');
const path = require('path');
const {
  getMimeType,
  getFileCategory,
  generateShortId,
  sanitizeRelativePath,
  publicFileDto
} = require('../utils/fileUtils');

const MAX_MOUNT_FILES = 2500;

function collectLocalFiles(targetPath) {
  const resolved = path.resolve(String(targetPath || '').trim().replace(/^["']|["']$/g, ''));
  if (!fs.existsSync(resolved)) {
    throw new Error('指定的本地路径不存在，请检查路径是否正确');
  }

  const rootStat = fs.statSync(resolved);
  if (rootStat.isFile()) {
    return [
      {
        externalPath: resolved,
        originalName: path.basename(resolved),
        relativePath: '',
        size: rootStat.size
      }
    ];
  }

  if (!rootStat.isDirectory()) {
    throw new Error('仅支持挂载常规文件或文件夹');
  }

  const rootFolderName = path.basename(resolved) || 'shared-folder';
  const collected = [];

  function walk(currDir, relPrefix) {
    if (collected.length >= MAX_MOUNT_FILES) return;
    let entries = [];
    try {
      entries = fs.readdirSync(currDir, { withFileTypes: true });
    } catch (_) {
      return;
    }

    for (const entry of entries) {
      if (collected.length >= MAX_MOUNT_FILES) break;
      if (entry.name.startsWith('.')) continue;
      const full = path.join(currDir, entry.name);
      const nextRel = `${relPrefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(full, nextRel);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          collected.push({
            externalPath: full,
            originalName: entry.name,
            relativePath: sanitizeRelativePath(nextRel),
            size: st.size
          });
        } catch (_) {}
      }
    }
  }

  walk(resolved, rootFolderName);
  if (collected.length === 0) {
    throw new Error('该文件夹为空或没有可读取的文件');
  }
  return collected;
}

function mountLocalPath({
  targetPath,
  note = '',
  maxDownloads = 0,
  expireMinutes = 0,
  store,
  sse
}) {
  const entries = collectLocalFiles(targetPath);
  const existingIds = new Set(store.state.files.map((f) => f.id));
  const expiresAt = expireMinutes > 0 ? Date.now() + expireMinutes * 60 * 1000 : null;
  const trimmedNote = String(note || '').trim().slice(0, 140);
  const addedDtos = [];

  // Deduplicate already-mounted identical externalPath
  const existingExternalPaths = new Set(
    store.state.files.filter((f) => f.externalPath).map((f) => path.normalize(f.externalPath))
  );

  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const normExt = path.normalize(entry.externalPath);
    if (existingExternalPaths.has(normExt)) continue;

    const id = generateShortId(existingIds);
    existingIds.add(id);

    const item = {
      id,
      originalName: entry.originalName,
      relativePath: entry.relativePath,
      storedName: '',
      externalPath: entry.externalPath,
      isMounted: true,
      note: trimmedNote,
      pinned: false,
      size: entry.size,
      mime: getMimeType(entry.originalName),
      category: getFileCategory(entry.originalName),
      uploadedAt: Date.now(),
      uploader: '本机挂载 (零拷贝)',
      downloads: 0,
      maxDownloads: Math.max(0, Math.floor(Number(maxDownloads) || 0)),
      expiresAt
    };

    store.state.files.unshift(item);
    const dto = publicFileDto(item);
    addedDtos.unshift(dto);
  }

  if (addedDtos.length > 0) {
    store.saveState();
    for (const dto of addedDtos) {
      sse.broadcastEvent('file-added', dto);
    }
  }

  return {
    mountedCount: addedDtos.length,
    skippedCount: entries.length - addedDtos.length,
    files: addedDtos
  };
}

module.exports = {
  collectLocalFiles,
  mountLocalPath
};
