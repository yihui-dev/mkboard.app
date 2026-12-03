---
title: "音画连播、手机同步与导出"
description: "配置 ElevenLabs v4 音色工坊，体验零跳帧全屏连播，通过局域网或自托管 Cloudflare R2 在手机审片并导出成片资产。"
locale: "zh"
eyebrow: "第 5 章 · 连播、同步与导出"
---

<video class="docs-video" src="/videos/demo-preview-export.mp4" poster="/images/screenshots/06-presentation-preview.webp" autoplay loop muted playsinline controls></video>

## 1. ElevenLabs `eleven_v4` 配音工坊

打开 **Settings → Voiceover（配音设置）**，填入你自己的 `ELEVENLABS_API_KEY` 即可为任意分镜工程开启逐镜语音合成：

- **默认搭载 `eleven_v4` 模型**：自动采用最新 `eleven_v4` 语音模型，并按文本与模型哈希在本地缓存音频，未改动的台词重播零等待、不重复消耗字符额度。
- **多维音色筛选与试听**：支持按语种、口音、性别与场景筛选音色库，一键试听并设为工程默认旁白音色。

![设置页 Voiceover — ElevenLabs v4 配音音色管理](/images/screenshots/10-settings-voice-studio.webp)

## 2. 零跳帧全屏音画同轴连播

在项目工作区右上角点击 **Present（演示）** 即可进入全屏动态故事板审片：

- **跨镜首帧无缝衔接**：开启 **Auto play（自动连播）** 切换到下一镜视频时，主舞台直接从视频真实首帧起播，不会闪现静态封面图导致画面跳变。
- **任意时间点精准暂续**：支持拖动进度条、点击画面或按空格键随时暂停与原位音画续播，并支持 `1x / 2x` 高效审片倍速。

![全屏分镜演示舞台](/images/screenshots/06-presentation-preview.webp)

## 3. Android 手机 / 折叠屏审片端与 Cloudflare R2 同步

离开电脑桌时，MkBoard 提供两种完全自主可控的移动端连接与审片方式：

1. **Android 原生审片 App + 自托管 Cloudflare R2 增量云同步**：
   - **一键部署自有同步服务**：运行仓库内置脚本 `./apps/sync-worker/scripts/setup-cloudflare.sh`，自动创建你自己的 `mkboard-sync` R2 存储桶、生成随机 `SYNC_TOKEN` 并部署 Worker（零数据库、支持 `sha256` 增量去重与大文件分片上传）。
   - **桌面端绑定同步**：在桌面端 **Settings → Cloud Sync** 填入 Worker 地址与 `SYNC_TOKEN`，开启自动增量同步或点击工作区顶部的 **Sync** 按钮。
   - **手机扫码即连**：从 [GitHub Releases](https://github.com/yihui-dev/mkboard.app/releases) 下载安装 `MkBoard-Mobile-*-android-arm64.apk`（原生适配直板手机与折叠屏双栏分屏视图），打开相机扫描桌面端二维码即可随时随地同步审看分镜画面与配音。
2. **局域网 / Tailscale Web Companion**：开启本地协同服务后生成带 256-bit 随机令牌的配对二维码，同一 Wi-Fi 或 Tailscale 内网下的手机与 iPad 浏览器扫码即可直接访问完整工作台。

![设置页 Cloud Sync — 自托管 Cloudflare R2 手机端分镜同步](/images/screenshots/11-settings-cloud-sync.webp)

## 4. 导出工程与剪辑素材

分镜审阅定稿后：

- 在项目 **Assets（素材库）** 标签页按 **Images / Videos / Audio** 筛选并批量导出媒体原片；
- 或点击工作区右上角 **Download** 按钮导出结构化分镜资产包，直接导入 **ChatCut、剪映 / CapCut、Premiere Pro、DaVinci Resolve 或 Final Cut Pro** 完成最终精剪出片。
