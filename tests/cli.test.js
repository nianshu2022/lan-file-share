'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { parseCliArgs, formatHelpText } = require('../src/cli/parseArgs');
const { version } = require('../package.json');

const BIN_PATH = path.resolve(__dirname, '../bin/lan-file-share.js');

test('parseCliArgs parses flags, inline values, and positional arguments', () => {
  const parsed = parseCliArgs([
    '9000',
    './dist',
    '-d',
    './tmp-uploads',
    '--mount=./demo.mp4',
    '-m',
    './docs',
    '--pin',
    '2580',
    '--guest-upload',
    '--admin-key=secret123',
    '--open',
    '--no-mdns'
  ]);

  assert.equal(parsed.error, null);
  assert.equal(parsed.defaultPort, 9000);
  assert.equal(parsed.uploadDir, './tmp-uploads');
  assert.deepEqual(parsed.mountPaths, ['./dist', './demo.mp4', './docs']);
  assert.equal(parsed.pinCode, '2580');
  assert.equal(parsed.allowGuestUpload, true);
  assert.equal(parsed.adminKey, 'secret123');
  assert.equal(parsed.openBrowser, true);
  assert.equal(parsed.mdnsEnabled, false);
});

test('parseCliArgs handles --port flag, -- separator, and validation errors', () => {
  const withFlag = parseCliArgs(['-p', '8888', '--', '8081']);
  assert.equal(withFlag.error, null);
  assert.equal(withFlag.defaultPort, 8888);
  assert.deepEqual(withFlag.mountPaths, ['8081']);

  assert.match(parseCliArgs(['--port', '99999']).error, /Invalid port/);
  assert.match(parseCliArgs(['--pin', '12']).error, /Invalid PIN/);
  assert.match(parseCliArgs(['--unknown']).error, /Unknown option/);
  assert.match(parseCliArgs(['-d']).error, /Missing directory/);
});

test('bin/lan-file-share.js supports --version and --help', () => {
  const verOut = execFileSync(process.execPath, [BIN_PATH, '--version'], { encoding: 'utf8' }).trim();
  assert.equal(verOut, version);

  const helpOut = execFileSync(process.execPath, [BIN_PATH, '--help'], { encoding: 'utf8' });
  assert.match(helpOut, /Usage:/);
  assert.match(helpOut, /--mount/);
  assert.match(helpOut, /--pin/);
  assert.equal(helpOut.includes(`v${version}`), true);
  assert.equal(formatHelpText(version), helpOut);
});
