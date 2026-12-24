'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  getMimeType,
  getFileCategory,
  isPreviewable,
  generateShortId,
  sanitizeDiskFilename,
  sanitizeRelativePath
} = require('../src/utils/fileUtils');
const { getLanInterfaces } = require('../src/services/networkService');
const {
  deduplicateZipEntryName,
  computeCrc32,
  buildZip64ExtraField,
  buildZip64EndRecords
} = require('../src/services/zipStreamService');
const {
  sanitizeMdnsHostname,
  encodeDnsName,
  parseMdnsQuestions,
  buildMdnsAResponse
} = require('../src/services/mdnsService');
const { getDiskSpaceInfo, validateUploadCapacity } = require('../src/services/diskService');
const { createStateStore } = require('../src/store/stateStore');

test('fileUtils: MIME types, categories, and previewable flags', () => {
  assert.equal(getMimeType('photo.PNG'), 'image/png');
  assert.equal(getMimeType('manifest.webmanifest'), 'application/manifest+json; charset=utf-8');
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

test('zipStreamService: deduplicates ZIP entry paths, computes CRC32, and builds ZIP64 structures', () => {
  const used = new Set();
  assert.equal(deduplicateZipEntryName('/docs/笔记.md', used), 'docs/笔记.md');
  assert.equal(deduplicateZipEntryName('docs/笔记.md', used), 'docs/笔记 (2).md');
  assert.equal(deduplicateZipEntryName('DOCS/笔记.md', used), 'DOCS/笔记 (3).md');

  const crc = computeCrc32(Buffer.from('123456789', 'utf8'), 0) >>> 0;
  assert.equal(crc, 0xcbf43926);

  const extra = buildZip64ExtraField({
    uncompressedSize: 5_000_000_000,
    compressedSize: 4_500_000_000,
    localHeaderOffset: 128,
    includeSizes: true,
    includeOffset: true
  });
  assert.equal(extra.readUInt16LE(0), 0x0001);
  assert.equal(extra.readUInt16LE(2), 24);
  assert.equal(extra.readBigUInt64LE(4), 5_000_000_000n);

  const { eocd64, locator } = buildZip64EndRecords({
    entryCount: 3,
    cdSize: 400,
    cdOffset: 6_000_000_000,
    eocd64Offset: 6_000_000_400
  });
  assert.equal(eocd64.readUInt32LE(0), 0x06064b50);
  assert.equal(locator.readUInt32LE(0), 0x07064b50);
  assert.equal(locator.readBigUInt64LE(8), 6_000_000_400n);
});

test('mdnsService: parses DNS A query packets and builds valid mDNS A responses', () => {
  assert.equal(sanitizeMdnsHostname('My_Office PC!'), 'my-office-pc');

  // Construct a standard mDNS query packet for "lan-share.local" A record
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0);
  header.writeUInt16BE(0x0000, 2); // standard query
  header.writeUInt16BE(1, 4); // QDCOUNT = 1
  const qname = encodeDnsName('lan-share.local');
  const qtail = Buffer.alloc(4);
  qtail.writeUInt16BE(1, 0); // TYPE_A
  qtail.writeUInt16BE(1, 2); // CLASS_IN
  const queryPacket = Buffer.concat([header, qname, qtail]);

  const parsed = parseMdnsQuestions(queryPacket);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'lan-share.local');
  assert.equal(parsed[0].qtype, 1);

  const respPacket = buildMdnsAResponse('lan-share.local', '192.168.1.88', 120);
  assert.ok(Buffer.isBuffer(respPacket));
  assert.equal(respPacket.readUInt16BE(2), 0x8400);
  assert.equal(respPacket.readUInt16BE(6), 1); // ANCOUNT = 1
  assert.deepEqual([...respPacket.slice(-4)], [192, 168, 1, 88]);
});

test('diskService & stateStore: checks upload capacity and cleans orphan temp files on boot', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfs-store-test-'));
  try {
    const disk = getDiskSpaceInfo(tmpDir);
    if (disk) {
      assert.ok(disk.totalBytes > 0);
      assert.ok(disk.freeBytes >= 0);
    }

    const rejectedMax = validateUploadCapacity({
      uploadDir: tmpDir,
      incomingBytes: 50 * 1024 * 1024,
      maxUploadSizeBytes: 10 * 1024 * 1024,
      minFreeDiskBytes: 0
    });
    assert.equal(rejectedMax.ok, false);
    assert.equal(rejectedMax.status, 413);

    // Create stale orphan temp upload files
    const orphan1 = path.join(tmpDir, '.uploading_stale123.bin');
    const orphan2 = path.join(tmpDir, '.chunk_stale456.bin');
    const normalFile = path.join(tmpDir, 'keep_me.txt');
    fs.writeFileSync(orphan1, 'partial');
    fs.writeFileSync(orphan2, 'partial');
    fs.writeFileSync(normalFile, 'keep');

    const store = createStateStore({
      uploadDir: tmpDir,
      orphanTempMaxAgeMs: 0,
      expireSweepIntervalMs: 0
    });
    store.dispose();

    assert.equal(fs.existsSync(orphan1), false);
    assert.equal(fs.existsSync(orphan2), false);
    assert.equal(fs.existsSync(normalFile), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
