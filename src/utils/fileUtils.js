'use strict';

const path = require('path');
const crypto = require('crypto');

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.tsx': 'text/plain; charset=utf-8',
  '.jsx': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.java': 'text/plain; charset=utf-8',
  '.go': 'text/plain; charset=utf-8',
  '.rs': 'text/plain; charset=utf-8',
  '.c': 'text/plain; charset=utf-8',
  '.cpp': 'text/plain; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.yaml': 'text/plain; charset=utf-8',
  '.yml': 'text/plain; charset=utf-8',
  '.xml': 'text/plain; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8',
  '.bat': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.zip': 'application/zip',
  '.7z': 'application/x-7z-compressed',
  '.rar': 'application/vnd.rar',
  '.exe': 'application/octet-stream'
};

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp']);
const MEDIA_EXTS = new Set(['.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg', '.m4a', '.mkv', '.avi', '.flac']);
const DOC_EXTS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.rtf']);
const ARCHIVE_EXTS = new Set(['.zip', '.7z', '.rar', '.tar', '.gz', '.tgz', '.exe', '.msi', '.dmg', '.apk', '.iso']);
const CODE_EXTS = new Set([
  '.js', '.ts', '.tsx', '.jsx', '.json', '.py', '.java', '.go', '.rs',
  '.c', '.cpp', '.html', '.css', '.sql', '.yaml', '.yml', '.xml', '.sh', '.bat', '.log'
]);

function getMimeType(filename) {
  const ext = path.extname(filename || '').toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

function getFileCategory(filename) {
  const ext = path.extname(filename || '').toLowerCase();
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (MEDIA_EXTS.has(ext)) return 'media';
  if (DOC_EXTS.has(ext)) return 'doc';
  if (ARCHIVE_EXTS.has(ext)) return 'archive';
  if (CODE_EXTS.has(ext)) return 'code';
  return 'other';
}

function isPreviewable(filename) {
  const ext = path.extname(filename || '').toLowerCase();
  if (IMAGE_EXTS.has(ext)) return true;
  if (['.pdf', '.mp4', '.webm', '.mp3', '.wav', '.ogg', '.m4a'].includes(ext)) return true;
  if (['.txt', '.md', '.csv', '.json', '.log'].includes(ext) || CODE_EXTS.has(ext)) return true;
  return false;
}

function generateShortId(existingIds = new Set()) {
  const alphabet = '23456789abcdefghjkmnpqrstuvwxyz';
  for (let attempt = 0; attempt < 25; attempt++) {
    let id = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      id += alphabet[bytes[i] % alphabet.length];
    }
    if (!existingIds.has(id)) return id;
  }
  return crypto.randomBytes(4).toString('hex');
}

function sanitizeDiskFilename(name) {
  return String(name || 'file')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140) || 'file';
}

function sanitizeRelativePath(rel) {
  if (!rel) return '';
  const normalized = String(rel).replace(/\\/g, '/');
  const parts = normalized
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p && p !== '.' && p !== '..')
    .map((p) => p.replace(/[<>:"|?*\x00-\x1F]/g, '_'));
  return parts.join('/');
}

function publicFileDto(file) {
  const category = file.category || getFileCategory(file.originalName);
  return {
    id: file.id,
    name: file.originalName,
    relativePath: file.relativePath || '',
    note: file.note || '',
    pinned: Boolean(file.pinned),
    isMounted: Boolean(file.isMounted || file.externalPath),
    size: file.size,
    mime: file.mime,
    category,
    isImage: category === 'image',
    previewable: isPreviewable(file.originalName),
    uploadedAt: file.uploadedAt,
    uploader: file.uploader,
    downloads: file.downloads || 0,
    maxDownloads: file.maxDownloads || 0,
    expiresAt: file.expiresAt || null
  };
}

module.exports = {
  MIME_MAP,
  getMimeType,
  getFileCategory,
  isPreviewable,
  generateShortId,
  sanitizeDiskFilename,
  sanitizeRelativePath,
  publicFileDto
};
