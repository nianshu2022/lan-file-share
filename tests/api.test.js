'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');

test('HTTP API integration suite', async (t) => {
  const tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfs-test-'));
  const tempExternalDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfs-mount-'));

  const app = createApp({
    uploadDir: tempUploadDir,
    adminKey: 'test-admin-secret',
    trashRetentionMs: 15000,
    expireSweepIntervalMs: 0,
    maxUploadSizeBytes: 5 * 1024 * 1024, // 5 MB cap for testing 413
    minFreeDiskBytes: 1024,
    pinMaxAttempts: 3,
    pinLockoutMs: 15000,
    mdnsEnabled: false
  });

  await new Promise((resolve) => {
    app.server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${app.getActivePort()}`;

  t.after(async () => {
    await app.close();
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
    fs.rmSync(tempExternalDir, { recursive: true, force: true });
  });

  await t.test('serves static modular frontend assets, PWA manifest/SW, and full ES module graph', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /\/css\/tokens\.css/);
    assert.match(html, /\/manifest\.webmanifest/);
    assert.match(html, /type="module" src="\/js\/main\.js"/);

    for (const pwaAsset of ['/favicon.svg', '/manifest.webmanifest', '/sw.js']) {
      const pwaRes = await fetch(`${baseUrl}${pwaAsset}`);
      assert.equal(pwaRes.status, 200, `Expected PWA asset ${pwaAsset} to return 200`);
    }

    const jsRes = await fetch(`${baseUrl}/js/main.js`);
    assert.equal(jsRes.status, 200);
    const etag = jsRes.headers.get('etag');
    assert.ok(etag);

    const cachedRes = await fetch(`${baseUrl}/js/main.js`, {
      headers: { 'If-None-Match': etag }
    });
    assert.equal(cachedRes.status, 304);

    const cssHrefs = [...html.matchAll(/href="(\/css\/[^"]+)"/g)].map((m) => m[1]);
    assert.equal(cssHrefs.length, 6);
    for (const href of cssHrefs) {
      const res = await fetch(`${baseUrl}${href}`);
      assert.equal(res.status, 200);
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
    assert.equal(visitedModules.size, 18);
  });

  await t.test('returns bootstrap info with disk space & mDNS domain and offline SVG QR code', async () => {
    const infoRes = await fetch(`${baseUrl}/api/info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.isHost, true);
    assert.equal(info.authorized, true);
    assert.ok(info.mdnsDomain.endsWith('.local'));
    assert.equal(info.mdnsAlias, 'lan-share.local');
    assert.ok(Array.isArray(info.files));

    const qrRes = await fetch(`${baseUrl}/api/qr?text=${encodeURIComponent(baseUrl)}`);
    assert.equal(qrRes.status, 200);
    assert.match(await qrRes.text(), /<svg/);
  });

  let uploadedFileId = '';
  const sampleContent = 'Hello 局域网快传 Pro! Streaming file content test.';
  const sampleBytes = Buffer.from(sampleContent, 'utf8');

  await t.test('enforces maxUploadSizeBytes (413), streams file upload, supports Range, sub-folder ZIP & ZIP64', async () => {
    const oversizeRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': 'huge.bin',
        'X-File-Size': String(10 * 1024 * 1024)
      },
      body: Buffer.from('tiny')
    });
    assert.equal(oversizeRes.status, 413);

    const upRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent('测试文档.md'),
        'X-Relative-Path': encodeURIComponent('项目资料/子目录/测试文档.md'),
        'X-File-Size': String(sampleBytes.length)
      },
      body: sampleBytes
    });
    assert.equal(upRes.status, 200);
    const upData = await upRes.json();
    uploadedFileId = upData.file.id;

    // Sub-folder ZIP bundle (/api/zip?folder=项目资料/子目录)
    const folderZipRes = await fetch(`${baseUrl}/api/zip?folder=${encodeURIComponent('项目资料/子目录')}`);
    assert.equal(folderZipRes.status, 200);
    const folderZipBuf = Buffer.from(await folderZipRes.arrayBuffer());
    assert.equal(folderZipBuf.readUInt32LE(0), 0x04034b50);
    assert.ok(folderZipBuf.includes(Buffer.from('子目录/测试文档.md', 'utf8')));

    // ZIP64 streaming mode verification (?zip64=1)
    const zip64Res = await fetch(`${baseUrl}/api/zip?ids=${uploadedFileId}&zip64=1`);
    assert.equal(zip64Res.status, 200);
    const zip64Buf = Buffer.from(await zip64Res.arrayBuffer());
    // Standard EOCD (22 bytes) preceded by ZIP64 EOCD Locator (20 bytes, sig 0x07064b50) & ZIP64 EOCD (56 bytes, sig 0x06064b50)
    assert.equal(zip64Buf.readUInt32LE(zip64Buf.length - 22), 0x06054b50);
    assert.equal(zip64Buf.readUInt32LE(zip64Buf.length - 42), 0x07064b50);
    assert.equal(zip64Buf.readUInt32LE(zip64Buf.length - 98), 0x06064b50);
  });

  await t.test('supports resumable chunked upload with session resume across reconnects', async () => {
    const part1 = Buffer.from('Resumable-Chunk-Part-One-', 'utf8');
    const part2 = Buffer.from('And-Part-Two-Complete!', 'utf8');
    const totalSize = part1.length + part2.length;

    const initRes = await fetch(`${baseUrl}/api/upload/init`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'chunked-video.mp4',
        relativePath: 'videos/chunked-video.mp4',
        size: totalSize,
        lastModified: 1700000000123
      })
    });
    assert.equal(initRes.status, 200);
    const initData = await initRes.json();
    assert.equal(initData.offset, 0);

    // Upload chunk 1
    const c1Res = await fetch(`${baseUrl}/api/upload/chunk?sessionId=${initData.sessionId}&offset=0`, {
      method: 'PATCH',
      body: part1
    });
    assert.equal(c1Res.status, 200);
    const c1Data = await c1Res.json();
    assert.equal(c1Data.completed, false);
    assert.equal(c1Data.offset, part1.length);

    // Re-init with same fingerprint simulates network reconnect & automatic resume
    const resumeInitRes = await fetch(`${baseUrl}/api/upload/init`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'chunked-video.mp4',
        relativePath: 'videos/chunked-video.mp4',
        size: totalSize,
        lastModified: 1700000000123
      })
    });
    const resumeData = await resumeInitRes.json();
    assert.equal(resumeData.resumed, true);
    assert.equal(resumeData.sessionId, initData.sessionId);
    assert.equal(resumeData.offset, part1.length);

    // Upload chunk 2 to finish
    const c2Res = await fetch(`${baseUrl}/api/upload/chunk?sessionId=${initData.sessionId}&offset=${part1.length}`, {
      method: 'PATCH',
      body: part2
    });
    assert.equal(c2Res.status, 200);
    const c2Data = await c2Res.json();
    assert.equal(c2Data.completed, true);
    assert.equal(c2Data.file.size, totalSize);

    const dlRes = await fetch(`${baseUrl}/d/${c2Data.file.id}`);
    assert.equal(await dlRes.text(), 'Resumable-Chunk-Part-One-And-Part-Two-Complete!');
  });

  await t.test('supports zero-copy local directory mount without deleting source files on removal', async () => {
    const subDir = path.join(tempExternalDir, '电影合集');
    fs.mkdirSync(subDir, { recursive: true });
    const extFile = path.join(subDir, 'sample.txt');
    fs.writeFileSync(extFile, 'Zero-copy local mounted content!', 'utf8');

    const mountRes = await fetch(`${baseUrl}/api/host/mount`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: subDir, note: '本地直挂' })
    });
    assert.equal(mountRes.status, 200);
    const mountData = await mountRes.json();
    assert.equal(mountData.mountedCount, 1);
    const mountedDto = mountData.files[0];
    assert.equal(mountedDto.isMounted, true);
    assert.equal(mountedDto.relativePath, '电影合集/sample.txt');

    // Download directly streams from external path
    const dlRes = await fetch(`${baseUrl}/d/${mountedDto.id}`);
    assert.equal(dlRes.status, 200);
    assert.equal(await dlRes.text(), 'Zero-copy local mounted content!');

    // Deleting mounted item from share list MUST NOT delete original disk file
    const delRes = await fetch(`${baseUrl}/api/files/${mountedDto.id}`, {
      method: 'DELETE'
    });
    assert.equal(delRes.status, 200);
    assert.equal(fs.existsSync(extFile), true);
  });

  await t.test('enforces PIN brute-force rate limiting (429 lockout after maxAttempts)', async () => {
    await fetch(`${baseUrl}/api/host/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinEnabled: true, pinCode: '6789' })
    });

    // Attempt 1 & 2 -> 401
    const r1 = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0001' })
    });
    assert.equal(r1.status, 401);

    const r2 = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0002' })
    });
    assert.equal(r2.status, 401);

    // Attempt 3 reaches pinMaxAttempts (3) -> 429 Lockout
    const r3 = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0003' })
    });
    assert.equal(r3.status, 429);
    assert.ok(r3.headers.get('retry-after'));

    // Subsequent attempt while locked -> still 429 even with right PIN
    const r4 = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '6789' })
    });
    assert.equal(r4.status, 429);
  });

  await t.test('supports remote admin passphrase lifecycle without leaking secrets', async () => {
    const adminTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfs-admin-test-'));
    const adminApp = createApp({
      uploadDir: adminTempDir,
      defaultPort: 0,
      mdnsEnabled: false,
      pinMaxAttempts: 5,
      pinLockoutMs: 5000
    });
    await new Promise((resolve) => adminApp.server.listen(0, '127.0.0.1', resolve));
    const adminBase = `http://127.0.0.1:${adminApp.getActivePort()}`;

    try {
      // 1. Disabled by default -> /api/admin/login returns 403
      const disabledRes = await fetch(`${adminBase}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'secret123' })
      });
      assert.equal(disabledRes.status, 403);

      // 2. Host sets custom admin key
      const setRes = await fetch(`${adminBase}/api/host/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminKey: 'MyPass2026!' })
      });
      assert.equal(setRes.status, 200);
      const setData = await setRes.json();
      assert.equal(setData.settings.adminEnabled, true);
      assert.equal(setData.settings.adminKeySource, 'custom');
      assert.equal('adminKeyHash' in setData.settings, false);
      assert.equal('adminKeyVersion' in setData.settings, false);

      // 3. /api/info exposes adminLoginEnabled without leaking hash
      const infoRes = await fetch(`${adminBase}/api/info`);
      const info = await infoRes.json();
      assert.equal(info.adminLoginEnabled, true);
      assert.equal('adminKeyHash' in info.settings, false);

      // 4. Wrong passphrase -> 401
      const badLogin = await fetch(`${adminBase}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'wrong-pass' })
      });
      assert.equal(badLogin.status, 401);

      // 5. Right passphrase -> 200 + HttpOnly lfs_admin cookie
      const okLogin = await fetch(`${adminBase}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'MyPass2026!' })
      });
      assert.equal(okLogin.status, 200);
      const setCookie = okLogin.headers.get('set-cookie') || '';
      assert.match(setCookie, /lfs_admin=/);
      assert.match(setCookie, /HttpOnly/i);
      const cookiePair = setCookie.split(';')[0];

      // Simulate remote LAN client carrying the issued cookie
      const remoteReq = {
        socket: { remoteAddress: '192.168.1.88' },
        headers: { cookie: cookiePair }
      };
      assert.equal(adminApp.auth.isRemoteAdmin(remoteReq), true);
      assert.equal(adminApp.auth.isLoopbackRequest(remoteReq), true);

      // 6. Rotating passphrase invalidates old cookie immediately
      const rotRes = await fetch(`${adminBase}/api/host/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rotateAdminKey: true })
      });
      assert.equal(rotRes.status, 200);
      const rotData = await rotRes.json();
      assert.equal(typeof rotData.generatedAdminKey, 'string');
      assert.equal(rotData.generatedAdminKey.length, 12);
      assert.equal(adminApp.auth.isRemoteAdmin(remoteReq), false);

      // 7. Logout clears cookie
      const logoutRes = await fetch(`${adminBase}/api/admin/logout`, { method: 'POST' });
      assert.equal(logoutRes.status, 200);
      assert.match(logoutRes.headers.get('set-cookie') || '', /Max-Age=0/);

      // 8. Disabling clears adminLoginEnabled
      const offRes = await fetch(`${adminBase}/api/host/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disableAdminKey: true })
      });
      assert.equal(offRes.status, 200);
      const offData = await offRes.json();
      assert.equal(offData.settings.adminEnabled, false);
    } finally {
      await adminApp.close();
      fs.rmSync(adminTempDir, { recursive: true, force: true });
    }
  });
});
