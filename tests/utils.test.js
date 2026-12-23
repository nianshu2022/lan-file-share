'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  getMimeType,
  getFileCategory,
  isPreviewable,
  generateShortId,
  sanitizeDiskFilename,
  sanitizeRelativePath
} = require('../src/utils/fileUtils');
const { getLanInterfaces } = require('../src/services/networkService');
const { deduplicateZipEntryName, computeCrc32 } = require('../src/services/zipStreamService');

test('fileUtils: MIME types, categories, and previewable flags', () => {
  assert.equal(getMimeType('photo.PNG'), 'image/png');
  assert.equal(getMimeType('bundle.unknown'), 'application/octet-stream');

  assert.equal(getFileCategory('diagram.webp'), 'image');
  assert.equal(getFileCategory('demo.mp4'), 'media');
  assert.equal(getFileCategory('report.pdf'), 'doc');
  assert.equal(getFileCategory('release.zip'), 'archive');
  assert.equal(getFileCategory('index.js'), 'code');
  assert.equal(getFileCategory('raw.bin'), 'other');

  assert.equal(isPreviewable('readme.md'), true);
  assert.equal(isPreviewable('installer.exe'), false);
});

test('fileUtils: filename and relative path sanitization prevents traversal', () => {
  assert.equal(sanitizeDiskFilename('报告:2026*终版?.pdf'), '报告_2026_终版_.pdf');
  assert.equal(sanitizeRelativePath('..\\..\\secret\\docs/readme.md'), 'secret/docs/readme.md');
  assert.equal(sanitizeRelativePath('./folder//sub/a:b.txt'), 'folder/sub/a_b.txt');

  const id = generateShortId(new Set(['aaaaaa']));
  assert.equal(id.length, 6);
});

test('networkService: ranks Wi-Fi and Hotspot above Ethernet and Virtual adapters', () => {
  const mockNets = {
    'Clash Meta': [{ family: 'IPv4', internal: false, address: '198.18.0.1' }],
    '以太网': [{ family: 'IPv4', internal: false, address: '10.0.0.25' }],
    '本地连接* 12': [{ family: 'IPv4', internal: false, address: '192.168.137.1' }],
    'WLAN': [{ family: 'IPv4', internal: false, address: '192.168.1.108' }],
    'Loopback': [{ family: 'IPv4', internal: true, address: '127.0.0.1' }]
  };

  const ranked = getLanInterfaces(mockNets);
  assert.equal(ranked.length, 4);
  assert.equal(ranked[0].address, '192.168.1.108');
  assert.equal(ranked[0].isWifi, true);
  assert.equal(ranked[1].address, '192.168.137.1');
  assert.equal(ranked[1].isHotspot, true);
  assert.equal(ranked[3].address, '198.18.0.1');
  assert.equal(ranked[3].isVirtual, true);
});

test('zipStreamService: deduplicates ZIP entry paths and computes standard CRC32', () => {
  const used = new Set();
  assert.equal(deduplicateZipEntryName('/docs/笔记.md', used), 'docs/笔记.md');
  assert.equal(deduplicateZipEntryName('docs/笔记.md', used), 'docs/笔记 (2).md');
  assert.equal(deduplicateZipEntryName('DOCS/笔记.md', used), 'DOCS/笔记 (3).md');

  const crc = computeCrc32(Buffer.from('123456789', 'utf8'), 0) >>> 0;
  assert.equal(crc, 0xcbf43926);
});
