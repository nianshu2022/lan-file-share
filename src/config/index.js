'use strict';

const path = require('path');

let isSeaRuntime = false;
try {
  // eslint-disable-next-line global-require
  const sea = require('node:sea');
  isSeaRuntime = typeof sea.isSea === 'function' && sea.isSea();
} catch (_) {}

const ROOT_DIR = isSeaRuntime
  ? path.dirname(process.execPath)
  : path.resolve(__dirname, '../..');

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

function parseNonNegativeInt(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

function createConfig(overrides = {}) {
  const rootDir = overrides.rootDir || ROOT_DIR;
  const publicDir = overrides.publicDir || path.join(rootDir, 'public');
  const uploadDir = overrides.uploadDir
    || (process.env.UPLOAD_DIR ? path.resolve(rootDir, process.env.UPLOAD_DIR) : path.join(rootDir, 'uploads'));

  const maxUploadSizeBytes = overrides.maxUploadSizeBytes
    ?? parseNonNegativeInt(process.env.MAX_UPLOAD_SIZE_BYTES, 0);
  const minFreeDiskBytes = overrides.minFreeDiskBytes
    ?? parseNonNegativeInt(process.env.MIN_FREE_DISK_BYTES, 256 * 1024 * 1024);

  const mdnsEnabled = overrides.mdnsEnabled !== undefined
    ? Boolean(overrides.mdnsEnabled)
    : process.env.MDNS_DISABLED !== '1';

  return {
    rootDir,
    publicDir,
    uploadDir,
    isSea: isSeaRuntime,
    metaPath: path.join(uploadDir, '.meta.json'),
    runtimePath: path.join(uploadDir, '.runtime.json'),
    defaultPort: overrides.defaultPort ?? resolveDefaultPort(),
    adminKey: (overrides.adminKey ?? process.env.ADMIN_KEY ?? '').trim(),
    trashRetentionMs: overrides.trashRetentionMs ?? 6500,
    expireSweepIntervalMs: overrides.expireSweepIntervalMs ?? 20000,
    orphanTempMaxAgeMs: overrides.orphanTempMaxAgeMs ?? 30 * 60 * 1000,
    uploadSessionTtlMs: overrides.uploadSessionTtlMs ?? 6 * 60 * 60 * 1000,
    maxUploadSizeBytes,
    minFreeDiskBytes,
    pinMaxAttempts: overrides.pinMaxAttempts ?? 5,
    pinLockoutMs: overrides.pinLockoutMs ?? 60 * 1000,
    mdnsEnabled
  };
}

module.exports = {
  ROOT_DIR,
  isSeaRuntime,
  resolveDefaultPort,
  createConfig
};
