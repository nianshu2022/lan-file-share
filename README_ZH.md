<div align="center">

# 局域网快传 · LAN File Share

**零外部 CDN 依赖、纯离线可用的局域网大文件与剪贴板协作台。**
零拷贝本地挂载 · 4 MB 分片断点续传 · ZIP64 流式打包 (>4 GB) · UDP 5353 mDNS 域名 · 中英双语 PWA

[![CI](https://github.com/nianshu2022/lan-file-share/actions/workflows/ci.yml/badge.svg)](https://github.com/nianshu2022/lan-file-share/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/nianshu2022/lan-file-share?include_prereleases&label=release)](https://github.com/nianshu2022/lan-file-share/releases)
[![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

[English](./README.md) | **简体中文**

</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshot-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/screenshot-light.png" />
    <img src="./docs/screenshot-light.png" alt="局域网快传界面预览" width="92%" />
  </picture>
</p>

## 为什么选择局域网快传？

市面上不少局域网传输工具依赖外网信令服务器、断网不可用，或者必须把几十 GB 的文件先复制一遍才能分享。**局域网快传**专为真实办公 Wi-Fi、电脑热点和纯内网环境设计：

| 特性 | 局域网快传 | 常见 Web / P2P 工具 |
| :--- | :--- | :--- |
| **纯离线 / 零 CDN** | 完全无需外网；运行时仅依赖 `qrcode` | 常依赖外网字体、图标或 STUN 服务器 |
| **零拷贝本地挂载** | 直接流式读取本机文件/文件夹，不占用双倍磁盘 | 需先上传或拷贝完整文件 |
| **ZIP64 流式打包 (>4 GB)** | 支持全部文件或子文件夹边读边压，突破 4 GB 上限 | 超 4 GB 易损坏或内存爆满 |
| **大文件分片断点续传** | 自动 4 MB 分片传输，Wi-Fi 抖动自动重连续传 | 断连后需从 0% 重新开始 |
| **剪贴板 + 截图圈点打码** | 共享文本/链接/二维码 + `Ctrl + V` 马赛克打码标注 | 仅支持文件或依赖外部截图工具 |
| **免输 IP 域名** | 内置零依赖 UDP 5353 mDNS（`lan-share.local`） | 每次都需要手动输入一串 IP |

## 核心亮点

- **零依赖离线中英双语（`中文` / `EN`）** — 顶部一键切换，自动识别浏览器语言并持久化到 `localStorage`。
- **房主 / 访客双视角分离** — 本机 `127.0.0.1` 管理台可切换网卡、扫码分享、零拷贝挂载、控制双向回传与 **4–8 位提取码**（支持一键刷新踢出旧访客、记住门禁输入模式、防爆破锁定及 `429 Retry-After`），并支持可选成员昵称标记。
- **3D 文件夹目录树、网格与列表视图** — 支持面包屑层级导航、单夹流式打包下载、勾选框按住上下一划连刷勾选、行内备注、置顶、可撤销软删除，以及图片滚轮/双击缩放预览与代码一键复制。
- **精致交互细节** — 悬浮液态玻璃岛顶栏、点阵液态玻璃表面、View Transitions 圆形扩散深浅主题切换、`Ctrl + K` 全局命令与跨区秒搜面板、灵动传输岛、液体水位磁盘监控、长按蓄力防误删与堆叠手势 Toast。
- **安全与磁盘保护** — 阅后即焚（限次下载）、定时自动清理、启动清理孤儿临时文件、分片上传会话归属校验、`X-Content-Type-Options: nosniff`、单文件大小上限与剩余磁盘空间保护。
- **离线 PWA** — 内置 `manifest.webmanifest` 与 Service Worker 壳缓存。

## 快速开始

### 1. 通过 `npx` 一键启动（需要 Node.js >= 18）

```bash
# 默认 8080 端口启动并自动打开本机管理台
npx lan-file-share --open

# 零拷贝直接挂载本地文件或文件夹（不复制到 uploads/）
npx lan-file-share ./dist ./demo.mp4 --open

# 自定义端口、保存目录、提取码并开启同事双向回传
npx lan-file-share -p 9000 -d ./shared --pin 2580 --guest-upload
```

> 本地仓库也可以直接运行 `node bin/lan-file-share.js [参数]`。

### 2. 免安装单文件可执行程序（无需 Node.js）

前往 [GitHub Releases](https://github.com/nianshu2022/lan-file-share/releases) 下载对应平台产物：

- `lan-file-share-win-x64.exe`（约 84 MB，基于 Node.js 22 SEA 构建）
- `lan-file-share-linux-x64`（约 120 MB，基于 Node.js 22 SEA 构建）

> **Windows SmartScreen 提示**：未签名的开源单文件程序首次运行时可能弹出提示，点击「更多信息 → 仍要运行」即可。

### 3. Docker Compose 部署

```bash
docker compose up -d --build
```

默认挂载 `./uploads` 目录，Linux 下可使用 `network_mode: host` 自动探测局域网 IP 与 mDNS。

### 4. 源码运行与平台脚本

```bash
git clone https://github.com/nianshu2022/lan-file-share.git
cd lan-file-share
npm install
npm start
```

- **Windows**：`scripts/` 目录提供启停脚本、无黑框 `.vbs` 启动器，以及防火墙一键放行脚本 `scripts/放行防火墙端口.bat`（放行 TCP 端口与 UDP `5353` mDNS）。
- **Linux / macOS**：`scripts/start.sh`、`scripts/stop.sh`、`scripts/allow-firewall.sh`。

## CLI 参数说明

| 参数 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `[port]` / `-p, --port <num>` | 监听端口（`1-65535`，被占用自动顺延） | `8080` |
| `-d, --dir <path>` | 上传文件保存目录 | `./uploads` |
| `-m, --mount <path>` / `[path...]` | 零拷贝挂载本地文件或文件夹（可重复传入） | — |
| `--pin <digits>` | 开启访问提取码保护（`4-8` 位数字） | 关闭 |
| `--guest-upload` | 允许局域网访客上传文件与发布剪贴板 | 关闭 |
| `--admin-key <key>` | 远程管理密钥 | — |
| `--open` | 启动后自动打开默认浏览器 | 关闭 |
| `--no-mdns` | 关闭内置 UDP `5353` mDNS 服务 | 开启 |
| `-v, --version` | 查看版本号 | — |
| `-h, --help` | 查看帮助信息 | — |

## 环境变量

参考 [`.env.example`](./.env.example)：

| 变量名 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `PORT` | 服务监听端口 | `8080` |
| `UPLOAD_DIR` | 上传文件存储目录 | `./uploads` |
| `ADMIN_KEY` | 可选远程管理密钥 | `""` |
| `MAX_UPLOAD_SIZE_BYTES` | 单文件上传大小上限（`0` 表示不限制） | `0` |
| `MIN_FREE_DISK_BYTES` | 磁盘最小预留剩余空间 | `268435456`（256 MB） |
| `MDNS_DISABLED` | 设为 `1` 关闭 mDNS 响应 | `0` |

## 项目结构

```text
lan-file-share/
├── bin/
│   └── lan-file-share.js      # npx / 全局 CLI 入口
├── src/
│   ├── cli/parseArgs.js       # 零依赖 CLI 参数解析器
│   ├── config/                # 环境变量与 SEA 运行时配置
│   ├── store/                 # 状态持久化与启动孤儿临时文件清理
│   ├── services/              # 鉴权、磁盘保护、mDNS、挂载、SSE、续传、ZIP64
│   ├── routes/                # HTTP 路由与静态资源服务
│   ├── utils/                 # 文件与路径工具函数
│   ├── app.js                 # 应用工厂（供 CLI 与集成测试复用）
│   └── index.js               # 启动入口
├── public/                    # 零构建前端（6 个 CSS 模块 + 17 个 ES 模块）
│   ├── css/
│   ├── js/ui/                 # 双语、主题、Toast、标签、弹窗、动效、命令面板
│   ├── js/features/           # 文件列表、上传、剪贴板、截图标注画板
│   ├── manifest.webmanifest
│   └── sw.js
├── scripts/                   # 跨平台启停、防火墙放行与 SEA 打包脚本
├── tests/                     # node:test 单元、CLI 与 API 集成测试
└── docs/                      # 高清浅色与深色模式截图
```

## 常见问题排查

- **同一 Wi-Fi 下同事打不开网页**：在管理台网卡下拉框中避开 `198.18.x.x` 等代理/虚拟网卡，选择 `192.168.x.x` 真实物理网卡。
- **Windows 防火墙拦截**：以管理员身份运行 `scripts/放行防火墙端口.bat`。
- **公司路由器开启了 AP 隔离**：开启系统「移动热点」，让同事直接连接电脑热点（Windows 默认 `192.168.137.1`）。
- **`.local` 域名无法解析**：部分企业网会拦截 UDP `5353` 组播，请直接使用管理台显示的 IP 地址或手机扫码访问。

## 开发与测试

```bash
npm test             # 运行工具函数、CLI 与 API 集成测试（node:test）
npm run dev          # 使用 Node --watch 热重载开发
npm run build:bundle # 生成 dist/ 单文件 CJS 与 SEA 配置
```

## 参与贡献

欢迎提交 Issue 与 Pull Request，参与前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 开源协议

[MIT](./LICENSE) © [nianshu2022](https://github.com/nianshu2022)
