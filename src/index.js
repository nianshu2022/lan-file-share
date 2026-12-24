'use strict';

const fs = require('fs');
const { execFile } = require('child_process');
const { createApp } = require('./app');
const { getLanInterfaces } = require('./services/networkService');

const app = createApp();
const { server, config, mdns } = app;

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
  console.log('  局域网快传 Pro · Wi-Fi 文件与剪贴板共享服务已启动');
  console.log('============================================================');
  console.log(`  [本机管理上传]  http://127.0.0.1:${port}`);
  if (physical.length > 0) {
    physical.forEach((item) => {
      console.log(`  [同事下载访问]  http://${item.address}:${port}   (${item.tag}: ${item.name})`);
    });
  } else {
    console.log(`  [同事下载访问]  http://${primary}:${port}`);
  }
  console.log(`  [免输IP域名]    http://${mdns.hostDomain}:${port}  或  http://${mdns.aliasDomain}:${port}`);
  console.log('------------------------------------------------------------');
  console.log(`  文件保存目录:   ${config.uploadDir}`);
  console.log('  提示: 请保持本窗口开启；同事连接同一 Wi-Fi 或电脑热点即可访问');
  console.log('============================================================');
  console.log('');

  if (process.argv.includes('--open')) {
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
