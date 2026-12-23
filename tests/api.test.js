'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');

test('HTTP API integration suite', async (t) => {
  const tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfs-test-'));
  const app = createApp({
    uploadDir: tempUploadDir,
    adminKey: 'test-admin-secret',
    trashRetentionMs: 15000,
    expireSweepIntervalMs: 0
  });

  await new Promise((resolve) => {
    app.server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${app.getActivePort()}`;

  t.after(async () => {
    await app.close();
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  });

  await t.test('serves static modular frontend assets with ETag caching', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /\/css\/tokens\.css/);
    assert.match(html, /type="module" src="\/js\/main\.js"/);

    const jsRes = await fetch(`${baseUrl}/js/main.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get('content-type') || '', /application\/javascript/);
    const etag = jsRes.headers.get('etag');
    assert.ok(etag);

    const cachedRes = await fetch(`${baseUrl}/js/main.js`, {
      headers: { 'If-None-Match': etag }
    });
    assert.equal(cachedRes.status, 304);

    // Verify all linked CSS files and recursive ES module imports resolve with 200
    const cssHrefs = [...html.matchAll(/href="(\/css\/[^"]+)"/g)].map((m) => m[1]);
    assert.equal(cssHrefs.length, 6);
    for (const href of cssHrefs) {
      const res = await fetch(`${baseUrl}${href}`);
      assert.equal(res.status, 200, `Expected CSS ${href} to load`);
    }

    const visitedModules = new Set();
    async function verifyModuleGraph(urlPath) {
      if (visitedModules.has(urlPath)) return;
      visitedModules.add(urlPath);
      const res = await fetch(`${baseUrl}${urlPath}`);
      assert.equal(res.status, 200, `Expected ES module ${urlPath} to load`);
      const code = await res.text();
      const imports = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
      for (const rel of imports) {
        const nextPath = path.posix.normalize(path.posix.join(path.posix.dirname(urlPath), rel));
        await verifyModuleGraph(nextPath);
      }
    }
    await verifyModuleGraph('/js/main.js');
    assert.equal(visitedModules.size, 13);
  });

  await t.test('returns bootstrap info and offline SVG QR code', async () => {
    const infoRes = await fetch(`${baseUrl}/api/info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.isHost, true);
    assert.equal(info.authorized, true);
    assert.ok(Array.isArray(info.files));
    assert.ok(Array.isArray(info.clips));

    const qrRes = await fetch(`${baseUrl}/api/qr?text=${encodeURIComponent(baseUrl)}`);
    assert.equal(qrRes.status, 200);
    const svg = await qrRes.text();
    assert.match(svg, /<svg/);
  });

  let uploadedFileId = '';
  const sampleContent = 'Hello 局域网快传 Pro! Streaming file content test.';
  const sampleBytes = Buffer.from(sampleContent, 'utf8');

  await t.test('streams file upload, updates metadata, supports HTTP Range and ZIP bundle', async () => {
    const upRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent('测试文档.md'),
        'X-Relative-Path': encodeURIComponent('项目资料/测试文档.md'),
        'X-File-Size': String(sampleBytes.length)
      },
      body: sampleBytes
    });
    assert.equal(upRes.status, 200);
    const upData = await upRes.json();
    assert.equal(upData.ok, true);
    assert.equal(upData.file.name, '测试文档.md');
    assert.equal(upData.file.relativePath, '项目资料/测试文档.md');
    uploadedFileId = upData.file.id;

    // Update note & pin
    const patchRes = await fetch(`${baseUrl}/api/files/${uploadedFileId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: '架构说明备注', pinned: true })
    });
    assert.equal(patchRes.status, 200);
    const patchData = await patchRes.json();
    assert.equal(patchData.file.note, '架构说明备注');
    assert.equal(patchData.file.pinned, true);

    // HTTP Range partial download
    const rangeRes = await fetch(`${baseUrl}/d/${uploadedFileId}`, {
      headers: { Range: 'bytes=0-4' }
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(await rangeRes.text(), 'Hello');

    // Streaming ZIP bundle
    const zipRes = await fetch(`${baseUrl}/api/zip?ids=${uploadedFileId}`);
    assert.equal(zipRes.status, 200);
    assert.equal(zipRes.headers.get('content-type'), 'application/zip');
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    // Local File Header signature 0x04034b50 ("PK\x03\x04")
    assert.equal(zipBuf.readUInt32LE(0), 0x04034b50);
    // End of Central Directory signature 0x06054b50 ("PK\x05\x06") at tail
    assert.equal(zipBuf.readUInt32LE(zipBuf.length - 22), 0x06054b50);
  });

  await t.test('supports soft trash and undo restore', async () => {
    const trashRes = await fetch(`${baseUrl}/api/files/trash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [uploadedFileId] })
    });
    assert.equal(trashRes.status, 200);
    const trashData = await trashRes.json();
    assert.equal(trashData.count, 1);
    assert.ok(trashData.trashToken);

    const restoreRes = await fetch(`${baseUrl}/api/files/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashToken: trashData.trashToken })
    });
    assert.equal(restoreRes.status, 200);
    const restoreData = await restoreRes.json();
    assert.equal(restoreData.restoredCount, 1);
    assert.equal(restoreData.files.length, 1);
  });

  await t.test('manages shared text clipboard and PIN auth settings', async () => {
    const clipRes = await fetch(`${baseUrl}/api/clips`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'https://github.com/example/lan-file-share' })
    });
    assert.equal(clipRes.status, 200);
    const clipData = await clipRes.json();
    assert.ok(clipData.clip.id);

    const delClipRes = await fetch(`${baseUrl}/api/clips/${clipData.clip.id}`, {
      method: 'DELETE'
    });
    assert.equal(delClipRes.status, 200);

    const setRes = await fetch(`${baseUrl}/api/host/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinEnabled: true, pinCode: '6789', allowGuestUpload: true })
    });
    assert.equal(setRes.status, 200);

    const badPinRes = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0000' })
    });
    assert.equal(badPinRes.status, 401);

    const okPinRes = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '6789' })
    });
    assert.equal(okPinRes.status, 200);
    assert.match(okPinRes.headers.get('set-cookie') || '', /lfs_token=/);

    const adminLoginRes = await fetch(`${baseUrl}/?admin=test-admin-secret`, {
      redirect: 'manual'
    });
    assert.equal(adminLoginRes.status, 302);
    assert.match(adminLoginRes.headers.get('set-cookie') || '', /lfs_admin=/);
  });
});
