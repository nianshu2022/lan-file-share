'use strict';

const fs = require('fs');

function getDiskSpaceInfo(targetDir) {
  try {
    if (typeof fs.statfsSync !== 'function') {
      return null;
    }
    const stat = fs.statfsSync(targetDir);
    const blockSize = Number(stat.bsize || stat.frsize || 4096);
    const totalBytes = Number(stat.blocks || 0) * blockSize;
    const freeBytes = Number(stat.bavail ?? stat.bfree ?? 0) * blockSize;
    if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
      return null;
    }
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    return {
      totalBytes,
      freeBytes,
      usedBytes,
      usedRatio: Number((usedBytes / totalBytes).toFixed(4))
    };
  } catch (_) {
    return null;
  }
}

function validateUploadCapacity({
  uploadDir,
  incomingBytes = 0,
  maxUploadSizeBytes = 0,
  minFreeDiskBytes = 0
}) {
  if (maxUploadSizeBytes > 0 && incomingBytes > maxUploadSizeBytes) {
    return {
      ok: false,
      status: 413,
      error: `文件体积超出单文件限制（上限 ${Math.round(maxUploadSizeBytes / 1024 / 1024)} MB）`
    };
  }

  const disk = getDiskSpaceInfo(uploadDir);
  if (disk && minFreeDiskBytes > 0) {
    const remainingAfter = disk.freeBytes - Math.max(0, incomingBytes);
    if (disk.freeBytes < minFreeDiskBytes || remainingAfter < minFreeDiskBytes) {
      return {
        ok: false,
        status: 507,
        error: '主机磁盘可用空间不足，已触发保护拦截以防塞满磁盘'
      };
    }
  }

  return { ok: true, disk };
}

module.exports = {
  getDiskSpaceInfo,
  validateUploadCapacity
};
