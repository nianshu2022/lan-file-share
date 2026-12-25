'use strict';

function splitFlagValue(arg) {
  const eqIdx = arg.indexOf('=');
  if (eqIdx === -1) return { flag: arg, inlineValue: undefined };
  return { flag: arg.slice(0, eqIdx), inlineValue: arg.slice(eqIdx + 1) };
}

function parsePortNumber(raw) {
  if (!/^\d+$/.test(String(raw || '').trim())) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

function parseCliArgs(argv = []) {
  const result = {
    defaultPort: undefined,
    uploadDir: undefined,
    mountPaths: [],
    pinCode: undefined,
    allowGuestUpload: undefined,
    adminKey: undefined,
    openBrowser: false,
    mdnsEnabled: undefined,
    showHelp: false,
    showVersion: false,
    error: null
  };

  for (let i = 0; i < argv.length; i++) {
    const rawArg = String(argv[i] ?? '');
    if (!rawArg) continue;

    if (rawArg === '--') {
      for (let j = i + 1; j < argv.length; j++) {
        if (argv[j]) result.mountPaths.push(argv[j]);
      }
      break;
    }

    if (rawArg === '-h' || rawArg === '--help') {
      result.showHelp = true;
      continue;
    }

    if (rawArg === '-v' || rawArg === '--version') {
      result.showVersion = true;
      continue;
    }

    if (rawArg === '--open') {
      result.openBrowser = true;
      continue;
    }

    if (rawArg === '--guest-upload') {
      result.allowGuestUpload = true;
      continue;
    }

    if (rawArg === '--no-mdns') {
      result.mdnsEnabled = false;
      continue;
    }

    if (rawArg.startsWith('-')) {
      const { flag, inlineValue } = splitFlagValue(rawArg);
      const readNextValue = () => {
        if (inlineValue !== undefined) return inlineValue;
        if (i + 1 >= argv.length) return undefined;
        i += 1;
        return argv[i];
      };

      if (flag === '-p' || flag === '--port') {
        const val = readNextValue();
        const port = parsePortNumber(val);
        if (port === null) {
          result.error = `Invalid port: ${val ?? '(missing)'} (expected 1-65535)`;
          return result;
        }
        result.defaultPort = port;
        continue;
      }

      if (flag === '-d' || flag === '--dir') {
        const val = readNextValue();
        if (!val || !val.trim()) {
          result.error = 'Missing directory path for --dir';
          return result;
        }
        result.uploadDir = val.trim();
        continue;
      }

      if (flag === '-m' || flag === '--mount') {
        const val = readNextValue();
        if (!val || !val.trim()) {
          result.error = 'Missing file or directory path for --mount';
          return result;
        }
        result.mountPaths.push(val.trim());
        continue;
      }

      if (flag === '--pin') {
        const val = String(readNextValue() ?? '').trim();
        if (!/^\d{4,8}$/.test(val)) {
          result.error = `Invalid PIN code: ${val || '(missing)'} (expected 4-8 digits)`;
          return result;
        }
        result.pinCode = val;
        continue;
      }

      if (flag === '--admin-key') {
        const val = readNextValue();
        if (val === undefined || !String(val).trim()) {
          result.error = 'Missing value for --admin-key';
          return result;
        }
        result.adminKey = String(val).trim();
        continue;
      }

      result.error = `Unknown option: ${rawArg}`;
      return result;
    }

    // Positional integer (1..65535) sets port if not already set; otherwise treat as mount path
    const maybePort = parsePortNumber(rawArg);
    if (maybePort !== null && result.defaultPort === undefined) {
      result.defaultPort = maybePort;
    } else {
      result.mountPaths.push(rawArg);
    }
  }

  return result;
}

function formatHelpText(version = '1.4.0') {
  return `
LAN File Share v${version}
Zero-CDN offline LAN file transfer & clipboard workbench.

Usage:
  lan-file-share [port] [path...] [options]
  npx lan-file-share [path...] [options]

Examples:
  lan-file-share                              Start on port 8080
  lan-file-share 9000 --open                  Start on port 9000 and open browser
  lan-file-share ./dist ./demo.mp4 --open     Zero-copy mount local files/folders
  lan-file-share -p 8888 --pin 2580 --guest-upload

Options:
  -p, --port <num>      Port to listen on (default: 8080, auto-fallback if busy)
  -d, --dir <path>      Directory to store uploaded files (default: ./uploads)
  -m, --mount <path>    Zero-copy mount a local file or folder (repeatable)
      --pin <digits>    Enable access PIN protection (4-8 digits)
      --guest-upload    Allow LAN guests to upload files & post clipboard text
      --admin-key <key> Admin key header/cookie for remote management
      --open            Automatically open the local management UI in browser
      --no-mdns         Disable UDP 5353 mDNS responder (.local domain)
  -v, --version         Show version number
  -h, --help            Show this help message
`.trimStart();
}

module.exports = {
  parseCliArgs,
  formatHelpText
};
