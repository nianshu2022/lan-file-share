'use strict';

const http = require('http');
const { createConfig } = require('./config');
const { createSseService } = require('./services/sseService');
const { createStateStore } = require('./store/stateStore');
const { createAuthService } = require('./services/authService');
const { createFileStreamService } = require('./services/fileStreamService');
const { createRequestHandler } = require('./routes/apiRouter');

function createApp(configOverrides = {}) {
  const config = createConfig(configOverrides);
  const sse = createSseService();

  const store = createStateStore({
    uploadDir: config.uploadDir,
    metaPath: config.metaPath,
    trashRetentionMs: config.trashRetentionMs,
    expireSweepIntervalMs: config.expireSweepIntervalMs,
    onFilesExpired: (expiredIds) => {
      sse.broadcastEvent('files-removed', { ids: expiredIds });
    }
  });

  const auth = createAuthService({
    getSettings: () => store.state.settings,
    adminKey: config.adminKey
  });

  const fileStream = createFileStreamService({
    uploadDir: config.uploadDir,
    store,
    sse
  });

  let activePort = config.defaultPort;

  const handleRequest = createRequestHandler({
    config,
    store,
    auth,
    sse,
    fileStream,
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
  });

  function close() {
    return new Promise((resolve) => {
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
    getActivePort: () => activePort,
    close
  };
}

module.exports = {
  createApp
};
