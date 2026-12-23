'use strict';

const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');

function resolveDefaultPort(env = process.env, argv = process.argv) {
  const candidates = [
    env.PORT,
    ...argv.slice(2).filter((arg) => /^\d+$/.test(arg))
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const n = Number(raw);
    if (Number.isInteger(n) && n > 0 && n < 65536) return n;
  }
  return 8080;
}

function createConfig(overrides = {}) {
  const rootDir = overrides.rootDir || ROOT_DIR;
  const publicDir = overrides.publicDir || path.join(rootDir, 'public');
  const uploadDir = overrides.uploadDir
    || (process.env.UPLOAD_DIR ? path.resolve(rootDir, process.env.UPLOAD_DIR) : path.join(rootDir, 'uploads'));

  return {
    rootDir,
    publicDir,
    uploadDir,
    metaPath: path.join(uploadDir, '.meta.json'),
    runtimePath: path.join(uploadDir, '.runtime.json'),
    defaultPort: overrides.defaultPort ?? resolveDefaultPort(),
    adminKey: (overrides.adminKey ?? process.env.ADMIN_KEY ?? '').trim(),
    trashRetentionMs: overrides.trashRetentionMs ?? 6500,
    expireSweepIntervalMs: overrides.expireSweepIntervalMs ?? 20000
  };
}

module.exports = {
  ROOT_DIR,
  resolveDefaultPort,
  createConfig
};
