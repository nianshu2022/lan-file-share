'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { sendJson } = require('../utils/httpUtils');

const UINT32_MAX = 0xffffffff;
const UINT16_MAX = 0xffff;

// Fallback CRC32 table for Node.js < 20.15 where zlib.crc32 is unavailable
let fallbackCrcTable = null;
function computeCrc32(buf, prev = 0) {
  if (typeof zlib.crc32 === 'function') {
    return zlib.crc32(buf, prev);
  }
  if (!fallbackCrcTable) {
    fallbackCrcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      fallbackCrcTable[i] = c >>> 0;
    }
  }
  let crc = (prev ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) {
    crc = fallbackCrcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(ts) {
  const d = new Date(ts || Date.now());
  const year = Math.max(1980, d.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  return { dosDate, dosTime };
}

function deduplicateZipEntryName(rawEntry, usedSet) {
  const entry = String(rawEntry || '').replace(/^\/+/, '') || 'file';
  if (!usedSet.has(entry.toLowerCase())) {
    usedSet.add(entry.toLowerCase());
    return entry;
  }
  const ext = path.posix.extname(entry);
  const base = entry.slice(0, entry.length - ext.length);
  let counter = 2;
  while (usedSet.has(`${base} (${counter})${ext}`.toLowerCase())) {
    counter++;
  }
  const unique = `${base} (${counter})${ext}`;
  usedSet.add(unique.toLowerCase());
  return unique;
}

function buildZip64ExtraField({ uncompressedSize, compressedSize, localHeaderOffset, includeSizes, includeOffset }) {
  const fields = [];
  if (includeSizes) {
    fields.push(BigInt(uncompressedSize), BigInt(compressedSize));
  }
  if (includeOffset) {
    fields.push(BigInt(localHeaderOffset));
  }
  if (fields.length === 0) return Buffer.alloc(0);

  const dataLen = fields.length * 8;
  const extra = Buffer.alloc(4 + dataLen);
  extra.writeUInt16LE(0x0001, 0); // ZIP64 extended information extra field tag
  extra.writeUInt16LE(dataLen, 2);
  fields.forEach((val, idx) => {
    extra.writeBigUInt64LE(val, 4 + idx * 8);
  });
  return extra;
}

function buildZip64EndRecords({ entryCount, cdSize, cdOffset, eocd64Offset }) {
  // ZIP64 End of Central Directory Record (56 bytes)
  const eocd64 = Buffer.alloc(56);
  eocd64.writeUInt32LE(0x06064b50, 0);
  eocd64.writeBigUInt64LE(44n, 4); // size of remaining record (56 - 12)
  eocd64.writeUInt16LE(45, 12); // version made by (4.5)
  eocd64.writeUInt16LE(45, 14); // version needed to extract (4.5)
  eocd64.writeUInt32LE(0, 16); // number of this disk
  eocd64.writeUInt32LE(0, 20); // disk where central directory starts
  eocd64.writeBigUInt64LE(BigInt(entryCount), 24);
  eocd64.writeBigUInt64LE(BigInt(entryCount), 32);
  eocd64.writeBigUInt64LE(BigInt(cdSize), 40);
  eocd64.writeBigUInt64LE(BigInt(cdOffset), 48);

  // ZIP64 End of Central Directory Locator (20 bytes)
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeUInt32LE(0, 4); // disk with start of zip64 EOCD
  locator.writeBigUInt64LE(BigInt(eocd64Offset), 8);
  locator.writeUInt32LE(1, 16); // total number of disks

  return { eocd64, locator };
}

async function streamZipBundle(
  req,
  res,
  targetFiles,
  {
    uploadDir,
    resolveDiskPath = null,
    archiveLabel = '',
    forceZip64 = false,
    onEntryDownloaded
  }
) {
  const validEntries = [];
  const usedNames = new Set();

  for (const item of targetFiles) {
    const diskPath = typeof resolveDiskPath === 'function'
      ? resolveDiskPath(item)
      : (item.externalPath || path.join(uploadDir, item.storedName));
    if (!diskPath || !fs.existsSync(diskPath)) continue;
    let statSize = item.size || 0;
    try {
      const st = fs.statSync(diskPath);
      if (!st.isFile()) continue;
      statSize = st.size;
    } catch (_) {
      continue;
    }
    const rawPath = item.zipEntryPath || (item.relativePath ? item.relativePath : item.originalName);
    const entryName = deduplicateZipEntryName(rawPath, usedNames);
    validEntries.push({ item, diskPath, entryName, statSize });
  }

  if (validEntries.length === 0) {
    sendJson(res, 404, { error: '没有可打包下载的有效文件' });
    return;
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const safeLabel = archiveLabel ? `${archiveLabel}_` : '局域网快传_';
  const zipFilename = `${safeLabel}${validEntries.length}个文件_${stamp}.zip`;
  const encodedZip = encodeURIComponent(zipFilename);

  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="lan-share-${stamp}.zip"; filename*=UTF-8''${encodedZip}`
  });

  let offset = 0;
  let archiveNeedsZip64 = Boolean(forceZip64) || validEntries.length >= UINT16_MAX;
  const centralRecords = [];
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const writeChunk = (buf) =>
    new Promise((resolve, reject) => {
      if (clientClosed) return resolve();
      const ok = res.write(buf, (err) => {
        if (err) reject(err);
      });
      offset += buf.length;
      if (ok) resolve();
      else res.once('drain', resolve);
    });

  for (const entry of validEntries) {
    if (clientClosed) break;
    const nameBuf = Buffer.from(entry.entryName, 'utf8');
    const { dosDate, dosTime } = toDosDateTime(entry.item.uploadedAt);
    const localHeaderOffset = offset;

    // Switch entry to 64-bit Data Descriptor & version 4.5 if statSize >= 4GB or offset >= 4GB or forceZip64
    const entryUseZip64 = Boolean(forceZip64)
      || entry.statSize >= UINT32_MAX
      || localHeaderOffset >= UINT32_MAX;
    if (entryUseZip64) archiveNeedsZip64 = true;

    const versionNeeded = entryUseZip64 ? 45 : 20;

    // Local file header: flags 0x0808 (Data Descriptor + UTF-8), method 8 (DEFLATE)
    // For streaming ZIP64 with Data Descriptor (bit 3 set), LFH sizes stay 0 and extra can be omitted or minimal;
    // standard extractors (Windows Explorer, 7-Zip, macOS Archive Utility, unzip) read 8-byte sizes from Data Descriptor when versionNeeded >= 45 & CDR carries ZIP64 extra.
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(versionNeeded, 4);
    lfh.writeUInt16LE(0x0808, 6);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(0, 14);
    lfh.writeUInt32LE(0, 18);
    lfh.writeUInt32LE(0, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    await writeChunk(lfh);
    await writeChunk(nameBuf);

    let crc = 0;
    let uncompressedSize = 0;
    let compressedSize = 0;

    await new Promise((resolve, reject) => {
      const readStream = fs.createReadStream(entry.diskPath);
      const deflater = zlib.createDeflateRaw({ level: 1 });
      let settled = false;

      const finish = (err) => {
        if (settled) return;
        settled = true;
        res.off('close', onClientClose);
        if (err) reject(err);
        else resolve();
      };

      const onClientClose = () => {
        if (res.writableEnded) return;
        clientClosed = true;
        readStream.destroy();
        deflater.destroy();
        finish();
      };

      res.once('close', onClientClose);

      readStream.on('data', (chunk) => {
        uncompressedSize += chunk.length;
        crc = computeCrc32(chunk, crc);
      });

      deflater.on('data', (cChunk) => {
        if (clientClosed) return;
        compressedSize += cChunk.length;
        offset += cChunk.length;
        if (!res.write(cChunk)) {
          deflater.pause();
          res.once('drain', () => {
            if (!clientClosed) deflater.resume();
          });
        }
      });

      deflater.on('end', () => finish());
      deflater.on('error', finish);
      readStream.on('error', finish);

      readStream.pipe(deflater);
    });

    const finalCrc = crc >>> 0;
    const sizesOverflow = uncompressedSize >= UINT32_MAX || compressedSize >= UINT32_MAX;
    const useZip64Descriptor = entryUseZip64 || sizesOverflow;
    if (useZip64Descriptor) archiveNeedsZip64 = true;

    if (useZip64Descriptor) {
      // 24-byte ZIP64 Data Descriptor (8-byte compressed & uncompressed sizes)
      const dd64 = Buffer.alloc(24);
      dd64.writeUInt32LE(0x08074b50, 0);
      dd64.writeUInt32LE(finalCrc, 4);
      dd64.writeBigUInt64LE(BigInt(compressedSize), 8);
      dd64.writeBigUInt64LE(BigInt(uncompressedSize), 16);
      await writeChunk(dd64);
    } else {
      const dd = Buffer.alloc(16);
      dd.writeUInt32LE(0x08074b50, 0);
      dd.writeUInt32LE(finalCrc, 4);
      dd.writeUInt32LE(compressedSize >>> 0, 8);
      dd.writeUInt32LE(uncompressedSize >>> 0, 12);
      await writeChunk(dd);
    }

    const needZip64Sizes = useZip64Descriptor;
    const needZip64Offset = Boolean(forceZip64) || localHeaderOffset >= UINT32_MAX;
    const cdrExtra = buildZip64ExtraField({
      uncompressedSize,
      compressedSize,
      localHeaderOffset,
      includeSizes: needZip64Sizes,
      includeOffset: needZip64Offset
    });
    const cdrVersion = (needZip64Sizes || needZip64Offset) ? 45 : 20;

    const cdr = Buffer.alloc(46);
    cdr.writeUInt32LE(0x02014b50, 0);
    cdr.writeUInt16LE(cdrVersion, 4);
    cdr.writeUInt16LE(cdrVersion, 6);
    cdr.writeUInt16LE(0x0808, 8);
    cdr.writeUInt16LE(8, 10);
    cdr.writeUInt16LE(dosTime, 12);
    cdr.writeUInt16LE(dosDate, 14);
    cdr.writeUInt32LE(finalCrc, 16);
    cdr.writeUInt32LE(needZip64Sizes ? UINT32_MAX : (compressedSize >>> 0), 20);
    cdr.writeUInt32LE(needZip64Sizes ? UINT32_MAX : (uncompressedSize >>> 0), 24);
    cdr.writeUInt16LE(nameBuf.length, 28);
    cdr.writeUInt16LE(cdrExtra.length, 30);
    cdr.writeUInt16LE(0, 32);
    cdr.writeUInt16LE(0, 34);
    cdr.writeUInt16LE(0, 36);
    cdr.writeUInt32LE(0, 38);
    cdr.writeUInt32LE(needZip64Offset ? UINT32_MAX : (localHeaderOffset >>> 0), 42);

    centralRecords.push(cdr, nameBuf);
    if (cdrExtra.length > 0) {
      centralRecords.push(cdrExtra);
    }

    if (typeof onEntryDownloaded === 'function') {
      onEntryDownloaded(entry.item);
    }
  }

  if (!clientClosed) {
    const cdOffset = offset;
    for (const buf of centralRecords) {
      await writeChunk(buf);
    }
    const cdSize = offset - cdOffset;

    if (cdOffset >= UINT32_MAX || cdSize >= UINT32_MAX) {
      archiveNeedsZip64 = true;
    }

    if (archiveNeedsZip64) {
      const eocd64Offset = offset;
      const { eocd64, locator } = buildZip64EndRecords({
        entryCount: validEntries.length,
        cdSize,
        cdOffset,
        eocd64Offset
      });
      await writeChunk(eocd64);
      await writeChunk(locator);
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(
      validEntries.length >= UINT16_MAX ? UINT16_MAX : validEntries.length,
      8
    );
    eocd.writeUInt16LE(
      validEntries.length >= UINT16_MAX ? UINT16_MAX : validEntries.length,
      10
    );
    eocd.writeUInt32LE(
      (archiveNeedsZip64 && cdSize >= UINT32_MAX) ? UINT32_MAX : (cdSize >>> 0),
      12
    );
    eocd.writeUInt32LE(
      (archiveNeedsZip64 && cdOffset >= UINT32_MAX) ? UINT32_MAX : (cdOffset >>> 0),
      16
    );
    eocd.writeUInt16LE(0, 20);

    await writeChunk(eocd);
    res.end();
  }
}

module.exports = {
  computeCrc32,
  toDosDateTime,
  deduplicateZipEntryName,
  buildZip64ExtraField,
  buildZip64EndRecords,
  streamZipBundle
};
