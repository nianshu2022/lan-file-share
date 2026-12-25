'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { createApp } = require('./app');
const { getLanInterfaces } = require('./services/networkService');
const { mountLocalPath } = require('./services/mountService');
const { parseCliArgs, formatHelpText } = require('./cli/parseArgs');
const { version } = require('../package.json');

const cli = parseCliArgs(process.argv.slice(2));

if (cli.error) {
  console.error(`[Error] ${cli.error}`);
  console.error('Run with --help to see available options.');
  process.exit(1);
}

if (cli.showVersion) {
  console.log(version);
  process.exit(0);
}

if (cli.showHelp) {
  process.stdout.write(formatHelpText(version));
  process.exit(0);
}

const configOverrides = {};
if (cli.defaultPort !== undefined) configOverrides.defaultPort = cli.defaultPort;
if (cli.uploadDir !== undefined) configOverrides.uploadDir = path.resolve(process.cwd(), cli.uploadDir);
if (cli.adminKey !== undefined) configOverrides.adminKey = cli.adminKey;
if (cli.mdnsEnabled !== undefined) configOverrides.mdnsEnabled = cli.mdnsEnabled;

const app = createApp(configOverrides);
const { server, config, mdns, store, sse } = app;

let settingsDirty = false;
if (cli.pinCode !== undefined) {
  store.state.settings.pinEnabled = true;
  store.state.settings.pinCode = cli.pinCode;
  settingsDirty = true;
}
if (cli.allowGuestUpload === true) {
  store.state.settings.allowGuestUpload = true;
  settingsDirty = true;
}
if (settingsDirty) {
  store.saveState();
}

const mountSummary = [];
for (const rawPath of cli.mountPaths) {
  const absPath = path.resolve(process.cwd(), rawPath);
  try {
    const res = mountLocalPath({
      targetPath: absPath,
      store,
      sse
    });
    mountSummary.push(`  [零拷贝已挂载]  ${absPath} (${res.mountedCount} 个文件${res.skippedCount > 0 ? `, 跳过 ${res.skippedCount} 个` : ''})`);
  } catch (err) {
    mountSummary.push(`  [挂载跳过]      ${absPath} (${err.message})`);
  }
}

function openLocalBrowser(url) {
  if (process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', url], () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [url], () => {});
  } else {
    execFile('xdg-open', [url], () => {});
  }
}

server.once('listening', () => {
  const port = app.getActivePort();

  try {
    fs.writeFileSync(
      config.runtimePath,
      JSON.stringify({ pid: process.pid, port, startedAt: Date.now() }),
      'utf8'
    );
  } catch (_) {}

  const ifaces = getLanInterfaces();
  const physical = ifaces.filter((i) => !i.isVirtual);
  const primary = (physical[0] || ifaces[0])?.address || '127.0.0.1';

  console.log('');
  console.log('============================================================');
  console.log(`  LAN File Share v${version} · 局域网快传服务已启动`);
  console.log('============================================================');
  console.log(`  [本机管理上传]  http://127.0.0.1:${port}`);
  if (physical.length > 0) {
    physical.forEach((item) => {
      console.log(`  [同事下载访问]  http://${item.address}:${port}   (${item.tag}: ${item.name})`);
    });
  } else {
    console.log(`  [同事下载访问]  http://${primary}:${port}`);
  }
  if (config.mdnsEnabled) {
    console.log(`  [免输IP域名]    http://${mdns.hostDomain}:${port}  或  http://${mdns.aliasDomain}:${port}`);
  }
  if (store.state.settings.pinEnabled) {
    console.log(`  [提取码保护]    已开启 (PIN: ${store.state.settings.pinCode})`);
  }
  if (store.state.settings.allowGuestUpload) {
    console.log('  [双向回传]      已开启 (同事可上传文件与发送文本)');
  }
  if (mountSummary.length > 0) {
    console.log('------------------------------------------------------------');
    mountSummary.forEach((line) => console.log(line));
  }
  console.log('------------------------------------------------------------');
  console.log(`  文件保存目录:   ${config.uploadDir}`);
  console.log('  提示: 请保持本窗口开启；同事连接同一 Wi-Fi 或电脑热点即可访问');
  console.log('============================================================');
  console.log('');

  if (cli.openBrowser) {
    openLocalBrowser(`http://127.0.0.1:${port}`);
  }
});

function cleanupRuntime() {
  try {
    mdns.stop();
    if (fs.existsSync(config.runtimePath)) {
      const info = JSON.parse(fs.readFileSync(config.runtimePath, 'utf8'));
      if (info && info.pid === process.pid) {
        fs.unlinkSync(config.runtimePath);
      }
    }
  } catch (_) {}
}

process.on('exit', cleanupRuntime);
process.on('SIGINT', () => {
  cleanupRuntime();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanupRuntime();
  process.exit(0);
});

function startListening(port, retriesLeft = 10) {
  const onError = (err) => {
    if (err.code === 'EADDRINUSE' && retriesLeft > 0) {
      console.log(`[提示] 端口 ${port} 已被占用，自动尝试端口 ${port + 1}...`);
      startListening(port + 1, retriesLeft - 1);
    } else {
      console.error('[启动失败]', err.message);
      process.exit(1);
    }
  };
  server.once('error', onError);
  server.listen(port, '0.0.0.0');
}

startListening(config.defaultPort);
