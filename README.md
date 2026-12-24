# 局域网快传 Pro (LAN File Share)

[![CI](https://github.com/nianshu2022/lan-file-share/actions/workflows/ci.yml/badge.svg)](https://github.com/nianshu2022/lan-file-share/actions/workflows/ci.yml)
[![Build Single-File Executables](https://github.com/nianshu2022/lan-file-share/actions/workflows/release.yml/badge.svg)](https://github.com/nianshu2022/lan-file-share/actions/workflows/release.yml)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18.0.0-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-2563eb.svg)](./LICENSE)

**零外部 CDN 依赖、纯离线可用**的局域网大文件与文本剪贴板协作台。在你的电脑、NAS 或服务器上启动后，同事连接同一 Wi-Fi（或直接连接电脑开启的移动热点），扫码或打开 `.local` 域名即可满速收发超大文件、按目录树浏览并流式打包下载 ZIP、同步共享文本剪贴板。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/preview-dark.svg" />
  <img src="./docs/preview-light.svg" alt="局域网快传 Pro 界面预览" width="100%" />
</picture>

---

## 核心亮点

- **大文件分片断点续传 & HTTP Range 下载**：大文件（`>= 8MB`）自动启用 `4MB` 分片流式续传与网络抖动自动重连，手机锁屏或 Wi-Fi 波动不丢进度；下载与音视频预览完整支持 `206 Partial Content`。
- **零拷贝挂载本地路径（免复制直传）**：分享本机现成的几十 GB 视频、镜像或项目目录时，直接粘贴路径即可流式直读原磁盘文件，**零双倍硬盘占用、移除共享绝不误删原文件**。
- **超 4GB `ZIP64` 零依赖流式打包 & 文件夹目录树**：支持「平铺列表 ⇄ 网格卡片 ⇄ 文件夹目录树」三视图（带面包屑导航与 FLIP 动画），既可全量打包也可**单独一键打包任意子文件夹**，超过 `4GB` 自动切换 `ZIP64` 扩展头且中文文件名不乱码。
- **免输 IP 局域网 mDNS 域名 & 在线设备实时感知**：内置零依赖 UDP `5353` mDNS 响应器（支持 `http://lan-share.local:8080` 或 `http://<主机名>.local:8080`），顶栏基于 SSE 实时显示在线设备型号与 IP，智能识别物理 Wi-Fi / 热点并预警代理虚拟网卡。
- **安全门禁加固 & 磁盘防爆满保护**：
  - 4 位数字提取码内置按 IP 滑动窗口防暴力破解锁定（`429 Retry-After`）。
  - 实时展示主机磁盘可用空间，支持最低剩余空间保护阈值（默认保留 `256MB`）与单文件体积上限拦截，启动时自动清理异常中断残留的孤立临时文件。
  - 支持文件置顶、就地备注、「限次下载阅后即焚」、「定时自动清理」以及 **6 秒倒计时防误删一键撤销**。
- **剪贴板扫码直取 & 离线桌面 PWA**：每条剪贴板文本/口令支持**一键生成二维码**（手机相机直接扫出文字或链接）与长代码折叠；内置 SVG 图标、Web App Manifest 与离线 Service Worker，支持手机浏览器「添加到主屏幕」全屏运行。
- **高质感液态玻璃与微交互动效（v1.3）**：
  - **视觉与动效**：参考 Glisse、BeUI、Arc UI、DawnUI、React Bits 等组件库规范，融合点阵光晕背景、液态毛玻璃表面、指针跟随聚光灯、View Transitions 圆形扩散深浅色切换、磁盘卡片物理液体晃动水位计（Slosh Gauge）、二维码激光扫掠显影与关键完成时刻单层 Canvas 星火粒子（Click Spark）。
  - **交互与效率**：支持 **`Ctrl + K` 全局命令与跨区秒搜面板**（跨文件/剪贴板/快捷指令）、**PicRope 灵感截图圈点与马赛克打码快传画板**（`Ctrl + V` 粘贴截图即开）、**可拖拽液态水滴透镜标签栏**、**顶部灵动传输岛（Dynamic Island）**、**按住勾选框上下一划连刷批量勾选（Swipe Check）**、**长按蓄力防误删按钮（Hold to Confirm）** 以及 **纵深堆叠手势 Toast 通知栈**。

---

## 项目工程结构

```text
lan-file-share/
├── .github/workflows/
│   ├── ci.yml                  # 跨平台 (Windows / Ubuntu × Node 20/22) 自动化测试
│   └── release.yml             # 自动构建 Win / macOS / Linux 免安装单文件可执行程序
├── docs/                       # 亮色 / 深色双主题高保真界面预览图
├── public/                     # 前端静态资源（原生 ES Modules + 模块化 CSS + PWA）
│   ├── css/                    # 设计令牌、响应式布局、组件、目录树、剪贴板与弹窗样式
│   ├── js/                     # 状态管理、API、SSE、分片续传、目录树、剪贴板与 UI 模块
│   ├── favicon.svg             # 矢量应用图标
│   ├── index.html              # 单页应用入口视图
│   ├── manifest.webmanifest    # PWA 桌面安装清单
│   └── sw.js                   # 离线 App Shell Service Worker
├── scripts/                    # 跨平台快捷运维与单文件构建脚本
│   ├── 启动服务.bat / 后台静默启动.vbs / 停止后台服务.bat / 放行防火墙端口.bat (Windows)
│   ├── start.sh / stop.sh / allow-firewall.sh (macOS / Linux)
│   └── bundle-sea.js           # 零第三方依赖 CJS 内联打包器与 Node SEA 资源清单生成器
├── src/                        # Node.js 后端分层源码
│   ├── config/                 # 环境变量、容量限制与 Node SEA 运行态路径解析
│   ├── routes/                 # HTTP 路由控制器
│   ├── services/               # 鉴权与防爆破、网卡评分、磁盘保护、mDNS、分片续传、本地挂载、ZIP64
│   ├── store/                  # .meta.json 原子持久化、孤立临时文件清理与软删除回收站
│   ├── utils/                  # MIME/分类/路径防穿越清洗与 ETag/SEA 静态文件响应工具
│   ├── app.js                  # HTTP 应用组装工厂
│   └── index.js                # 服务进程启动入口与端口顺延监听
├── tests/                      # 自动化单元测试与全链路 HTTP 集成测试 (node:test)
├── uploads/                    # 运行时文件与元数据目录（内容已被 Git 忽略）
├── Dockerfile                  # 容器镜像构建文件
├── docker-compose.yml          # Docker Compose 一键编排文件
└── package.json
```

---

## 快速开始

### 方式一：免安装单文件可执行程序（零 Node 环境开箱即用）

前往仓库右侧 **[Releases](https://github.com/nianshu2022/lan-file-share/releases)** 下载对应系统的单文件程序（基于 Node.js 22 原生 SEA 构建，已内嵌全部前端静态资源）：

- **Windows**：双击 `lan-file-share-win-x64.exe` 即可启动（同级目录自动生成 `uploads/`）。
- **macOS / Linux**：赋予执行权限 `chmod +x lan-file-share-*` 后直接运行。

### 方式二：命令行或快捷脚本启动（源码运行）

环境要求：**Node.js >= 18.0.0**（推荐 Node.js 20 / 22 LTS）

```bash
# 1. 安装依赖
npm install

# 2. 启动服务（默认 8080，端口被占用会自动顺延至 8081...）
npm start

# 开发热重载模式 / 运行测试套件
npm run dev
npm test
```

- **Windows 快捷脚本**：双击 [`scripts/启动服务.bat`](./scripts/启动服务.bat)（常规窗口）或 [`scripts/后台静默启动.vbs`](./scripts/后台静默启动.vbs)（无黑框后台常驻，用 [`scripts/停止后台服务.bat`](./scripts/停止后台服务.bat) 停止）。
- **macOS / Linux 快捷脚本**：执行 `bash scripts/start.sh`（前台）或 `bash scripts/start.sh --daemon`（后台常驻，用 `bash scripts/stop.sh` 停止）。

### 方式三：Docker Compose 部署（NAS / 家用服务器）

```bash
# 一键后台构建并启动
ADMIN_KEY=your-secret-key docker compose up -d
```

> 容器或远程服务器部署时，在浏览器访问 `http://<服务器IP>:8080/?admin=your-secret-key` 即可种下 HttpOnly 管理员凭证，获得完整房主管理台权限。

---

## 环境变量配置

可参考 [`.env.example`](./.env.example) 按需配置环境变量：

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `PORT` | `8080` | 首选监听端口（被占用时自动顺延尝试后续 10 个端口） |
| `UPLOAD_DIR` | `./uploads` | 上传文件与 `.meta.json` 元数据的持久化目录 |
| `ADMIN_KEY` | 空 | 远程管理员登录密钥（访问 `/?admin=密钥` 获取房主权限） |
| `MAX_UPLOAD_SIZE_BYTES` | `0`（不限） | 单文件最大允许上传字节数，超出返回 `413` |
| `MIN_FREE_DISK_BYTES` | `268435456`（256MB） | 主机磁盘最低剩余空间保护线，低于该值自动拒绝写入返回 `507` |
| `MDNS_DISABLED` | `0` | 设为 `1` 可关闭 UDP `5353` `.local` 局域网域名广播 |

---

## 常见问题排查

1. **同事连上同一 Wi-Fi，但手机/电脑打不开地址？**
   - **Windows**：双击 [`scripts/放行防火墙端口.bat`](./scripts/放行防火墙端口.bat) 自动提权放行 `TCP 8080-8085` 与 `UDP 5353`。
   - **Linux / macOS**：运行 `bash scripts/allow-firewall.sh` 自动配置 `ufw` / `firewalld` / macOS 应用防火墙。
   - 检查本机管理台左栏网卡下拉框，避免选中 `198.18.x.x` 等代理虚拟网卡，优先选择 `192.168.x.x` 物理网卡。
2. **公司路由器开启了「AP 隔离」禁止设备互访？**
   - 打开电脑系统的 **移动热点**，让同事连接你电脑发射的 Wi-Fi 热点（Windows 通常为 `192.168.137.1`），即可绕过路由器限制实现点对点满速直传。

## License

[MIT](./LICENSE)
