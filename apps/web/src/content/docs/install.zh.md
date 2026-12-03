---
title: "安装与运行环境"
description: "在 macOS、Windows 或 Linux 上安装 MkBoard 桌面端，一键校验内置 4K 渲染运行时与本机 CLI 连接。"
locale: "zh"
eyebrow: "第 2 章 · 安装与环境"
---

## 2. 各平台安装说明

- **macOS（Apple Silicon `arm64` 与 Intel `x64`）**：GitHub Releases 发布的官方 `.dmg` 安装包均已完成 **Apple Developer ID 官方签名、notarytool 公证与离线票据钉合（Stapled）**，拖入 `Applications` 后直接双击即可打开。
- **Windows 10/11（`x64`）**：运行 `MkBoard-Setup-*-win-x64.exe` 安装即可，安装包内已额外内置固定版本的 **Node.js 22** 运行时。
- **Linux（`x86_64`）**：为 `.AppImage` 赋予可执行权限（`chmod +x MkBoard-*.AppImage`）直接运行，或在 Ubuntu / Debian 系统安装 `.deb` 包。
- **Android（手机 / 折叠屏 `arm64`）**：在手机或折叠屏设备上安装 `MkBoard-Mobile-*-android-arm64.apk`，扫描桌面端 **Settings → Cloud Sync** 二维码即可配对审看分镜与旁白。

> **本地源码自编译说明**：仅当你从源码自行构建未签名的 macOS 测试包、首次启动遇到系统拦截时，才需在终端执行 `xattr -cr /Applications/MkBoard.app`。

## 3. 校验本机 CLI 与内置 4K 视频运行时

MkBoard 完整安装包已内置 **HyperFrames CLI、Chrome Headless Shell、FFmpeg 与 ffprobe**，无需自行安装 Node.js 或配置全局 `PATH`。

1. 点击左下角 **Settings（设置）**，进入 **General（通用 / 本地环境）**。
2. 点击右上角 **Rescan（重新扫描）**，自动识别电脑上已登录的 CLI Agent（`Codex CLI`、`Claude Code`、`Antigravity`、`Cursor Agent`、`OpenCode`、`Kimi CLI`）。
3. 在视频渲染组件栏点击 **HyperFrames** 右侧的 **Test（测试）**，确认内置 4K 渲染引擎状态就绪。

![MkBoard 设置页 — 本地 CLI Agent 扫描与内置 4K 运行时校验](/images/screenshots/08-settings-agents-runtime.webp)

## 4. 切换界面语言与主题外观

在 **Settings → Preferences（偏好设置）** 中，可随时切换 **English / 简体中文 / 繁體中文** 界面语言、切换 **浅色 / 深色 / 跟随系统** 外观主题，以及设置默认的 HyperFrames 动效导出分辨率（最高支持 `4K`）与并发数。

## 问题排查与反馈

如在安装或运行时检测中遇到异常，欢迎前往 [GitHub Issues](https://github.com/yihui-dev/mkboard.app/issues) 提交系统版本与设置页检测信息。
