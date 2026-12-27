<div align="center">

# LAN File Share

**Zero-CDN, offline-first LAN file transfer & clipboard workbench.**
Zero-copy local mounting · Resumable 4 MB chunked uploads · Streaming ZIP64 (>4 GB) · UDP 5353 mDNS · Bilingual (`EN` / `中文`) PWA

[![CI](https://github.com/nianshu2022/lan-file-share/actions/workflows/ci.yml/badge.svg)](https://github.com/nianshu2022/lan-file-share/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/nianshu2022/lan-file-share?include_prereleases&label=release)](https://github.com/nianshu2022/lan-file-share/releases)
[![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**English** | [简体中文](./README_ZH.md)

</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshot-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/screenshot-light.png" />
    <img src="./docs/screenshot-light.png" alt="LAN File Share Workbench Preview" width="92%" />
  </picture>
</p>

## Why LAN File Share?

Most LAN transfer tools either rely on external signaling servers, break offline, or force you to copy multi-gigabyte files before sharing them. **LAN File Share** is built for real-world office Wi-Fi, hotspots, and air-gapped intranets:

| Feature | LAN File Share | Typical Web/P2P Tools |
| :--- | :--- | :--- |
| **Pure offline / Zero CDN** | Works with zero internet access; only `qrcode` runtime dep | Often loads fonts/icons/WebRTC STUN from internet |
| **Zero-copy local mount** | Stream huge local files/folders straight from disk without duplicating | Copies or re-buffers entire file first |
| **Streaming ZIP64 (>4 GB)** | On-the-fly ZIP64 streaming for entire shares or sub-folders | Fails above 4 GB or loads whole archive into RAM |
| **Resumable large uploads** | Automatic 4 MB chunked upload with retry & resume | Restarts from 0% on brief Wi-Fi drops |
| **Live clipboard + Screenshot annotator** | Shared text/URL/QR clipboard + `Ctrl + V` mosaic redaction & drawing | File-only or requires external screenshot tools |
| **No-IP access** | Built-in zero-dep UDP 5353 mDNS responder (`*.local` / `lan-share.local`) | Must type raw IP every time |

## Highlights

- **Bilingual Offline UI (`中文` / `EN`)** — Instant toggle in the header with automatic browser language detection (`localStorage` persisted).
- **Host / Guest Separation** — Host console on `127.0.0.1` manages adapters, QR code, mounting, guest-upload toggle, and **4–8 digit PIN protection** (one-click PIN rotation to sign out old guests, remembered gate input mode, brute-force lockout & `429 Retry-After`), plus optional member nicknames.
- **3D Folder Tree, Grid & List Views** — Breadcrumb navigation, one-click sub-folder ZIP download, drag-to-paint multi-select, inline notes, pinning, undoable soft delete, plus image zoom preview and one-click code copy.
- **Refined Local-First Interactions** — Floating liquid-glass island navbar, View Transitions circular theme switch, `Ctrl + K` command palette, Dynamic Island transfer pill, Slosh Gauge disk monitor, Hold-to-Confirm clear, and depth-stacked swipe-dismiss toasts.
- **Download Controls & Disk Guards** — Burn-after-N-downloads, auto-expiry sweeps, startup orphan temp cleanup, chunk upload client IP ownership checks, `X-Content-Type-Options: nosniff`, max upload size limit, and minimum free-disk guard.
- **Offline PWA** — Installable manifest & service worker shell cache.

## Quick Start

### 1. Run via `npx` (requires Node.js >= 18)

```bash
# Start immediately on port 8080 and open the host console
npx lan-file-share --open

# Zero-copy mount local files or folders without copying them into uploads/
npx lan-file-share ./dist ./demo.mp4 --open

# Custom port, upload dir, 4-digit PIN, and guest upload enabled
npx lan-file-share -p 9000 -d ./shared --pin 2580 --guest-upload
```

> Or run directly from a cloned checkout with `node bin/lan-file-share.js [options]`.

### 2. Standalone Executables (No Node.js Required)

Download a prebuilt single-file binary from [GitHub Releases](https://github.com/nianshu2022/lan-file-share/releases):

- `lan-file-share-win-x64.exe` (~84 MB, Node.js 22 SEA bundle)
- `lan-file-share-linux-x64` (~120 MB, Node.js 22 SEA bundle)

> **Windows SmartScreen note**: Unsigned open-source binaries may trigger a SmartScreen prompt on first run. Click **More info → Run anyway** (or build locally from source).

### 3. Docker Compose

```bash
docker compose up -d --build
```

The default `docker-compose.yml` mounts `./uploads` and supports `network_mode: host` on Linux for automatic LAN IP & mDNS discovery.

### 4. From Source & Platform Scripts

```bash
git clone https://github.com/nianshu2022/lan-file-share.git
cd lan-file-share
npm install
npm start
```

- **Windows**: Scripts under `scripts/` include one-click start/stop, silent `.vbs` launcher, and firewall rule helper (`scripts/放行防火墙端口.bat`, allows TCP port & UDP `5353` mDNS).
- **Linux / macOS**: `scripts/start.sh`, `scripts/stop.sh`, and `scripts/allow-firewall.sh`.

## CLI Options

| Flag | Description | Default |
| :--- | :--- | :--- |
| `[port]` / `-p, --port <num>` | Listening port (`1-65535`, auto-falls back if busy) | `8080` |
| `-d, --dir <path>` | Directory to store uploaded files | `./uploads` |
| `-m, --mount <path>` / `[path...]` | Zero-copy mount a local file or folder (repeatable) | — |
| `--pin <digits>` | Enable access PIN protection (`4-8` digits) | Off |
| `--guest-upload` | Allow LAN guests to upload files & post clipboard text | Off |
| `--admin-key <key>` | Admin key for remote management | — |
| `--open` | Open the host console in your default browser | Off |
| `--no-mdns` | Disable built-in UDP `5353` mDNS responder | Enabled |
| `-v, --version` | Print version number | — |
| `-h, --help` | Print help message | — |

## Environment Variables

See [`.env.example`](./.env.example):

| Variable | Description | Default |
| :--- | :--- | :--- |
| `PORT` | Listening port | `8080` |
| `UPLOAD_DIR` | Upload storage directory | `./uploads` |
| `ADMIN_KEY` | Optional remote admin key | `""` |
| `MAX_UPLOAD_SIZE_BYTES` | Max single file upload size (`0` = unlimited) | `0` |
| `MIN_FREE_DISK_BYTES` | Minimum free disk buffer before rejecting uploads | `268435456` (256 MB) |
| `MDNS_DISABLED` | Set to `1` to disable mDNS responder | `0` |

## Project Structure

```text
lan-file-share/
├── bin/
│   └── lan-file-share.js      # npx / global CLI executable
├── src/
│   ├── cli/parseArgs.js       # Zero-dependency CLI parser
│   ├── config/                # Env & SEA runtime config
│   ├── store/                 # Persistent state & orphan temp cleanup
│   ├── services/              # Auth, disk guard, mDNS, mount, SSE, upload, ZIP64
│   ├── routes/                # HTTP router & static asset handler
│   ├── utils/                 # File & path helpers
│   ├── app.js                 # App factory (used by CLI & tests)
│   └── index.js               # Server entry point
├── public/                    # Zero-build frontend (6 CSS modules + 17 ES modules)
│   ├── css/
│   ├── js/ui/                 # i18n, theme, toast, tabs, modals, effects, cmd palette
│   ├── js/features/           # Files, upload, clips, screenshot annotator
│   ├── manifest.webmanifest
│   └── sw.js
├── scripts/                   # Platform launch, firewall & SEA bundle scripts
├── tests/                     # node:test unit, CLI & API integration suites
└── docs/                      # HD light & dark screenshots
```

## Troubleshooting

- **Peers can't reach the URL on the same Wi-Fi**: Switch the network adapter dropdown away from VPN/virtual adapters (e.g. `198.18.x.x`) to your real Wi-Fi/Ethernet IP (`192.168.x.x`).
- **Windows Firewall blocking LAN access**: Run `scripts/放行防火墙端口.bat` as Administrator (allows TCP port and UDP `5353`).
- **Office Wi-Fi AP isolation**: Enable your OS Mobile Hotspot and connect peers directly (`192.168.137.1` on Windows).
- **`.local` domain not resolving**: Use the IP URL shown on the host panel or scan the inline QR code; some corporate VLANs drop multicast UDP `5353`.

## Development & Tests

```bash
npm test            # Run utils, CLI & API integration tests (node:test)
npm run dev         # Start with Node --watch
npm run build:bundle # Bundle single-file CJS + SEA config into dist/
```

## Contributing

Issues and pull requests are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a PR.

## License

[MIT](./LICENSE) © [nianshu2022](https://github.com/nianshu2022)
