'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { sendJson } = require('../utils/httpUtils');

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

async function streamZipBundle(req, res, targetFiles, { uploadDir, onEntryDownloaded }) {
  const validEntries = [];
  const usedNames = new Set();

  for (const item of targetFiles) {
    const diskPath = path.join(uploadDir, item.storedName);
    if (!fs.existsSync(diskPath)) continue;
    const rawPath = item.relativePath ? item.relativePath : item.originalName;
    const entryName = deduplicateZipEntryName(rawPath, usedNames);
    validEntries.push({ item, diskPath, entryName });
  }

  if (validEntries.length === 0) {
    sendJson(res, 404, { error: '没有可打包下载的有效文件' });
    return;
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const zipFilename = `局域网快传_${validEntries.length}个文件_${stamp}.zip`;
  const encodedZip = encodeURIComponent(zipFilename);

  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="lan-share-${stamp}.zip"; filename*=UTF-8''${encodedZip}`
  });

  let offset = 0;
  const centralRecords = [];
  let clientClosed = false;
  req.on('close', () => {
    clientClosed = true;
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

    // Local file header: version 20, flags 0x0808 (Data Descriptor + UTF-8), method 8 (DEFLATE)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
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

      readStream.on('data', (chunk) => {
        uncompressedSize += chunk.length;
        crc = computeCrc32(chunk, crc);
      });

      deflater.on('data', (cChunk) => {
        compressedSize += cChunk.length;
        offset += cChunk.length;
        if (!clientClosed && !res.write(cChunk)) {
          deflater.pause();
          res.once('drain', () => deflater.resume());
        }
      });

      deflater.on('end', resolve);
      deflater.on('error', reject);
      readStream.on('error', reject);

      readStream.pipe(deflater);
    });

    const finalCrc = crc >>> 0;
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(finalCrc, 4);
    dd.writeUInt32LE(compressedSize >>> 0, 8);
    dd.writeUInt32LE(uncompressedSize >>> 0, 12);
    await writeChunk(dd);

    const cdr = Buffer.alloc(46);
    cdr.writeUInt32LE(0x02014b50, 0);
    cdr.writeUInt16LE(20, 4);
    cdr.writeUInt16LE(20, 6);
    cdr.writeUInt16LE(0x0808, 8);
    cdr.writeUInt16LE(8, 10);
    cdr.writeUInt16LE(dosTime, 12);
    cdr.writeUInt16LE(dosDate, 14);
    cdr.writeUInt32LE(finalCrc, 16);
    cdr.writeUInt32LE(compressedSize >>> 0, 20);
    cdr.writeUInt32LE(uncompressedSize >>> 0, 24);
    cdr.writeUInt16LE(nameBuf.length, 28);
    cdr.writeUInt16LE(0, 30);
    cdr.writeUInt16LE(0, 32);
    cdr.writeUInt16LE(0, 34);
    cdr.writeUInt16LE(0, 36);
    cdr.writeUInt32LE(0, 38);
    cdr.writeUInt32LE(localHeaderOffset >>> 0, 42);

    centralRecords.push(cdr, nameBuf);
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

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(validEntries.length, 8);
    eocd.writeUInt16LE(validEntries.length, 10);
    eocd.writeUInt32LE(cdSize >>> 0, 12);
    eocd.writeUInt32LE(cdOffset >>> 0, 16);
    eocd.writeUInt16LE(0, 20);

    await writeChunk(eocd);
    res.end();
  }
}

module.exports = {
  computeCrc32,
  toDosDateTime,
  deduplicateZipEntryName,
  streamZipBundle
};
