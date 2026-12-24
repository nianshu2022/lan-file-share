'use strict';

const fs = require('fs');
const { getMimeType, getFileCategory, publicFileDto } = require('../utils/fileUtils');
const { sendJson } = require('../utils/httpUtils');

function createFileStreamService({ store, sse }) {
  function recordFileDownload(fileItem) {
    fileItem.downloads = (fileItem.downloads || 0) + 1;

    if (fileItem.maxDownloads && fileItem.maxDownloads > 0 && fileItem.downloads >= fileItem.maxDownloads) {
      const idx = store.state.files.findIndex((f) => f.id === fileItem.id);
      if (idx !== -1) {
        store.state.files.splice(idx, 1);
        store.saveState();
        sse.broadcastEvent('files-removed', { ids: [fileItem.id] });
        setTimeout(() => {
          store.unlinkPhysicalFileIfManaged(fileItem);
        }, 15000).unref();
        return;
      }
    }

    store.saveState();
    sse.broadcastEvent('file-updated', publicFileDto(fileItem));
  }

  function streamSharedFile(req, res, fileItem, inlineMode = false) {
    if (fileItem.expiresAt && Date.now() >= fileItem.expiresAt) {
      sendJson(res, 410, { error: '该文件已过期销毁' });
      return;
    }

    const diskPath = store.resolveItemDiskPath(fileItem);
    if (!diskPath) {
      sendJson(res, 404, { error: '文件已被移除或不存在' });
      return;
    }

    fs.stat(diskPath, (err, stats) => {
      if (err || !stats.isFile()) {
        sendJson(res, 404, { error: '文件已被移除或不存在' });
        return;
      }

      const totalSize = stats.size;
      const asciiFallback = fileItem.originalName.replace(/[^\x20-\x7E]/g, '_') || 'download';
      const encodedName = encodeURIComponent(fileItem.originalName);
      const dispositionType = inlineMode ? 'inline' : 'attachment';
      const contentDisposition = `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`;
      const mime = inlineMode ? getMimeType(fileItem.originalName) : 'application/octet-stream';
      const cacheHeader = inlineMode && getFileCategory(fileItem.originalName) === 'image'
        ? 'private, max-age=3600'
        : 'no-cache';

      const range = req.headers.range;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (!match) {
          res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
          res.end();
          return;
        }
        let start = match[1] ? parseInt(match[1], 10) : 0;
        let end = match[2] ? parseInt(match[2], 10) : totalSize - 1;
        if (match[1] === '' && match[2] !== '') {
          const suffixLen = parseInt(match[2], 10);
          start = Math.max(0, totalSize - suffixLen);
          end = totalSize - 1;
        }
        if (isNaN(start) || isNaN(end) || start > end || start >= totalSize) {
          res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
          res.end();
          return;
        }
        end = Math.min(end, totalSize - 1);
        const chunkSize = end - start + 1;

        if (!inlineMode && start === 0 && req.method === 'GET') {
          recordFileDownload(fileItem);
        }

        res.writeHead(206, {
          'Content-Type': mime,
          'Content-Length': chunkSize,
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': cacheHeader,
          'Content-Disposition': contentDisposition
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(diskPath, { start, end }).pipe(res);
        return;
      }

      if (!inlineMode && req.method === 'GET') {
        recordFileDownload(fileItem);
      }

      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': totalSize,
        'Accept-Ranges': 'bytes',
        'Cache-Control': cacheHeader,
        'Content-Disposition': contentDisposition
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(diskPath).pipe(res);
    });
  }

  return {
    recordFileDownload,
    streamSharedFile
  };
}

module.exports = {
  createFileStreamService
};
