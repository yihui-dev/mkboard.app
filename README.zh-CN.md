<div align="center">
  <img src="apps/web/public/images/brand/mkboard-icon.png" alt="MkBoard Logo" width="84" height="84" />

  # MkBoard

  **开源、本地优先的 AI 视频分镜与动态图形工作台**

  [![Release](https://img.shields.io/github/v/release/yihui-dev/mkboard.app?style=flat-square&color=09090b&label=Release)](https://github.com/yihui-dev/mkboard.app/releases/latest)
  [![License](https://img.shields.io/badge/License-Apache--2.0-09090b?style=flat-square)](./LICENSE)
  [![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Android-52525b?style=flat-square)](https://github.com/yihui-dev/mkboard.app/releases)
  [![Architecture](https://img.shields.io/badge/100%25%20Local--First-BYOK-eab308?style=flat-square&labelColor=09090b)](https://mkboard.app/zh/docs)

  [**下载桌面端与 Android 安装包**](https://github.com/yihui-dev/mkboard.app/releases) · [**官方网站**](https://mkboard.app/zh) · [**中文文档**](https://mkboard.app/zh/docs) · [**五步实战教程**](https://mkboard.app/zh/docs/start) · [**English README**](./README.md)
</div>

<br />

<div align="center">
  <img src="docs/media/mkboard-studio-demo.gif" alt="MkBoard 实机工作流演示" width="100%" />
</div>

---

## 为什么做 MkBoard？

把一篇口播、课程讲义或产品发布脚本做成成片素材时，创作者往往要在「拆镜头文档、提示词笔记、生图生视频平台、动态字卡工具、配音网站」之间来回切换，还要为各种封闭平台的积分包买单。

**MkBoard** 将剪辑前的整套视觉生产流程收拢进**一张 100% 本地优先的分镜工作台**：

- **纯本地存储、零云端绑定** — 脚本、分镜表、多比例自定义封面、SQLite 数据库与音视频素材全部保存在你电脑本地（默认 `~/Documents/MkBoard Projects`），无云账号、无订阅墙、无积分抽成。
- **多 CLI Agent 与双向 MCP 协同** — 原生对接本机已安装的 **Codex CLI**、**Claude Code**、**Antigravity**、**Cursor Agent**、**OpenCode**、**Kimi CLI**，并内置 `stdio` 与 Streamable HTTP `/mcp` 服务。
- **开箱内置 4K 动效渲染引擎** — 桌面端完整安装包自带 **HyperFrames CLI**、**Chrome Headless Shell** 与 **FFmpeg / ffprobe**（Windows 额外内置 Node.js 22），免装 Node 与免配 `PATH` 即可直出 4K 可编辑动态图形。
- **自带密钥直连（BYOK）** — 在本机以 `0600` 权限配置你自己的 **OpenAI（GPT Image）**、**Google Gemini**、**KIE（Seedance）** 与 **ElevenLabs（`eleven_v4`）** 密钥，直接请求上游官方接口。
- **原生 Android 审片端与自托管云同步** — 结合 ElevenLabs `eleven_v4` 逐镜音画同轴连播，支持局域网扫码或通过你自托管的 **Cloudflare R2** 将分镜增量同步到 **Android 手机 / 折叠屏审片 App**。

---

## 核心界面实拍

| 1. 新建项目与多比例自定义封面 | 2. 脚本编辑与双栏 CLI Agent 切换器 |
| --- | --- |
| ![新建项目弹窗](docs/media/02-create-project.webp) | ![脚本与双栏模型切换器](docs/media/04-agent-model-switcher.webp) |
| 内置 4 套高频核心分镜模板，支持上传 `16:9`、`4:3`、`3:4`、`9:16`、`1:1` 封面图。 | 右侧常驻 AI 侧栏，支持一键切换 CLI 工具、搜索模型与调节推理强度。 |

| 3. 结构化 A-Roll / B-Roll 分镜表 | 4. 全屏音画同轴演示舞台 |
| --- | --- |
| ![分镜表视图](docs/media/05-storyboard-table.webp) | ![全屏演示舞台](docs/media/06-presentation-preview.webp) |
| 按镜管理画面类别、提示词、4K HyperFrames 动效与 BYOK 生图生视频结果。 | 结合 ElevenLabs `eleven_v4` 配音零跳帧连播审片，定稿后从 Assets 一键导出至剪辑软件。 |

| 5. 本机 CLI 扫描与内置 4K 运行时 | 6. 本地 BYOK 模型密钥管理 |
| --- | --- |
| ![本地环境与运行时设置](docs/media/08-settings-agents-runtime.webp) | ![BYOK 密钥设置](docs/media/09-settings-byok-keys.webp) |
| 一键扫描已安装 CLI Agent、开启 MCP 桥接并校验内置 4K 渲染组件。 | 密钥仅保存在本机或读取环境变量，绝不经过任何第三方中转服务器。 |

---

## 下载安装

前往 [**GitHub Releases**](https://github.com/yihui-dev/mkboard.app/releases) 获取最新桌面端与手机端安装包：

| 平台 | 架构 / 设备 | 安装包文件 | 说明 |
| --- | --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) | `MkBoard-*-mac-arm64.dmg` | Apple Developer ID 官方签名、公证与离线钉合 |
| **macOS** | Intel (`x64`) | `MkBoard-*-mac-x64.dmg` | Apple Developer ID 官方签名、公证与离线钉合 |
| **Windows** | Windows 10/11 (`x64`) | `MkBoard-Setup-*-win-x64.exe` | 内置 Node.js 22 + HyperFrames + FFmpeg |
| **Linux** | `x86_64` / `amd64` | `.AppImage` / `.deb` | 独立桌面端安装包 |
| **Android** | 手机 & 折叠屏 (`arm64`) | `MkBoard-Mobile-*-android-arm64.apk` | 原生分镜与配音连播审片端（支持折叠屏分屏布局） |

---

## 手机端连接与同步说明（Android App & Cloudflare R2）

MkBoard 提供**两种零中心化绑定的手机连接方案**，数据完全掌握在你自己手里：

![手机端 Cloudflare R2 同步与扫码配对](docs/media/11-settings-cloud-sync.webp)

### 方式一：Android 原生 App + 自托管 Cloudflare R2 增量云同步（随时随地外网审片）
将当前项目的分镜画面、视频、台词与 ElevenLabs `eleven_v4` 配音增量同步到你自己的 Cloudflare R2 存储桶（零数据库架构，支持 `sha256` 内容去重、大文件分片上传与 HTTP `206` 视频流式秒播）：

1. **一行命令部署自有同步 Worker（`apps/sync-worker`）**：
   ```bash
   ./apps/sync-worker/scripts/setup-cloudflare.sh
   ```
   *（脚本会自动创建 `mkboard-sync` R2 存储桶、生成随机 `SYNC_TOKEN` 密钥并完成 Cloudflare Worker 部署。）*
2. **在桌面端填写配置**：打开桌面端 **Settings → Cloud Sync**，填入你的 Worker 地址与 `SYNC_TOKEN` 并点击 **Save**。可勾选自动增量同步，或点击项目工作区顶部的 **Sync** 按钮手动推送。
3. **Android 手机扫码连接**：在手机或折叠屏上安装 [GitHub Releases](https://github.com/yihui-dev/mkboard.app/releases) 中的 `MkBoard-Mobile-*-android-arm64.apk`，点击扫码按钮扫描桌面端 **Settings → Cloud Sync** 面板里的二维码即可连接审片。

### 方式二：局域网 / Tailscale Web Companion（内网实时协同）
在同一 Wi-Fi 或 Tailscale 内网下，也可直接启动内置 Web 协同服务，供手机或 iPad 浏览器扫码实时操作完整工作台：
```bash
pnpm --filter @mkboard/desktop start:web --lan
```

---

## 本地源码开发

```bash
# 1. 安装依赖（需 Node.js >= 22, pnpm >= 9）
pnpm install

# 2. 启动桌面端开发环境
pnpm --filter @mkboard/desktop dev

# 3. 启动无头 Web Companion 协同模式
pnpm --filter @mkboard/desktop start:web

# 4. 启动移动端开发环境（Expo / React Native）
npm --prefix apps/mobile install && npm --prefix apps/mobile run start
```

## 开源许可

本项目基于 [Apache License 2.0](./LICENSE) 协议开源。完整安装包内置的独立开源组件（`HyperFrames`、`Chrome Headless Shell`、`FFmpeg`）遵循各自对应的开源许可证。
