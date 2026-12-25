# Contributing to LAN File Share

Thanks for considering contributing to **LAN File Share**!

## Design Principles

To keep the app truly offline-ready, lightweight, and easy to audit, please follow these principles:

1. **Zero external CDN dependencies** — Do not add remote fonts, icons, stylesheets, or runtime scripts.
2. **Zero frontend build step** — Keep `public/` using plain CSS and native ES modules.
3. **Minimal runtime dependencies** — Currently `qrcode` is the only npm runtime dependency. Avoid adding new packages unless strictly necessary.
4. **Offline bilingual UI** — When adding user-facing UI strings, update both `zh` and `en` tables in `public/js/ui/i18n.js` and keep `public/sw.js` `SHELL_ASSETS` in sync if adding new static files.
5. **Privacy & safety first** — Never commit real files from `uploads/`. Use temporary directories for tests and demos.

## Local Development

```bash
git clone https://github.com/nianshu2022/lan-file-share.git
cd lan-file-share
npm install
npm run dev
```

## Verification Checklist

Before opening a pull request, please make sure these checks pass:

```bash
npm test
npm run build:bundle
```

- New backend routes or services should include tests in `tests/`.
- Keep `bin/*.js` and `scripts/*.sh` with LF line endings and executable permissions.
- Keep Windows `.bat` / `.vbs` scripts with CRLF line endings.

## Pull Request Process

1. Fork the repository and create a feature/fix branch from `main`.
2. Keep commits focused and descriptive (Conventional Commits style preferred).
3. Include screenshots when modifying UI layout or motion.
4. Open a PR describing the problem, solution, and test results.
