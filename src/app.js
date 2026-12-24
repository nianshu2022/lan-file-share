'use strict';

const http = require('http');
const { createConfig } = require('./config');
const { createSseService } = require('./services/sseService');
const { createStateStore } = require('./store/stateStore');
const { createAuthService } = require('./services/authService');
const { createFileStreamService } = require('./services/fileStreamService');
const { createUploadSessionService } = require('./services/uploadSessionService');
const { createMdnsService } = require('./services/mdnsService');
const { getLanInterfaces } = require('./services/networkService');
const { createRequestHandler } = require('./routes/apiRouter');

function createApp(configOverrides = {}) {
  const config = createConfig(configOverrides);
  const sse = createSseService();

  const store = createStateStore({
    uploadDir: config.uploadDir,
    metaPath: config.metaPath,
    trashRetentionMs: config.trashRetentionMs,
    expireSweepIntervalMs: config.expireSweepIntervalMs,
    orphanTempMaxAgeMs: config.orphanTempMaxAgeMs,
    onFilesExpired: (expiredIds) => {
      sse.broadcastEvent('files-removed', { ids: expiredIds });
    }
  });

  const auth = createAuthService({
    getSettings: () => store.state.settings,
    adminKey: config.adminKey,
    maxAttempts: config.pinMaxAttempts,
    lockoutMs: config.pinLockoutMs
  });

  const fileStream = createFileStreamService({
    store,
    sse
  });

  const uploadSessions = createUploadSessionService({
    uploadDir: config.uploadDir,
    store,
    sse,
    sessionTtlMs: config.uploadSessionTtlMs,
    maxUploadSizeBytes: config.maxUploadSizeBytes,
    minFreeDiskBytes: config.minFreeDiskBytes
  });

  const mdns = createMdnsService({
    enabled: config.mdnsEnabled,
    getPrimaryIp: () => {
      const ifaces = getLanInterfaces();
      const physical = ifaces.filter((i) => !i.isVirtual);
      return (physical[0] || ifaces[0])?.address || '127.0.0.1';
    }
  });

  let activePort = config.defaultPort;

  const handleRequest = createRequestHandler({
    config,
    store,
    auth,
    sse,
    fileStream,
    uploadSessions,
    mdns,
    getActivePort: () => activePort
  });

  const server = http.createServer(handleRequest);
  server.requestTimeout = 0;
  server.headersTimeout = 120000;
  server.keepAliveTimeout = 65000;

  server.on('listening', () => {
    const addr = server.address();
    if (typeof addr === 'object' && addr && addr.port) {
      activePort = addr.port;
    }
    mdns.start();
  });

  function close() {
    return new Promise((resolve) => {
      mdns.stop();
      uploadSessions.dispose();
      sse.closeAll();
      store.dispose();
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
  }

  return {
    server,
    config,
    store,
    sse,
    auth,
    uploadSessions,
    mdns,
    getActivePort: () => activePort,
    close
  };
}

module.exports = {
  createApp
};
