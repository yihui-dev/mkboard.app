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

## 3. 手机与 iPad 多端审片（局域网协同 + Cloudflare R2 云同步）

离开电脑桌时，MkBoard 提供两种完全自主可控的移动端审片方式：

1. **局域网 / Tailscale Web Companion**：开启本地协同服务后生成带 256-bit 随机令牌的配对二维码，同一 Wi-Fi 或 Tailscale 内网下的手机与 iPad 扫码即可实时浏览完整工作台。
2. **自托管 Cloudflare R2 手机增量同步**：在 **Settings → Cloud Sync（云同步）** 填入你自己的 Cloudflare Worker 地址与同步令牌，点击项目顶部的 **Sync** 按钮（或开启自动同步），即可将最新分镜画面与旁白增量推送到手机端随时审阅。

![设置页 Cloud Sync — 自托管 Cloudflare R2 手机端分镜同步](/images/screenshots/11-settings-cloud-sync.webp)

## 4. 导出工程与剪辑素材

分镜审阅定稿后：

- 在项目 **Assets（素材库）** 标签页按 **Images / Videos / Audio** 筛选并批量导出媒体原片；
- 或点击工作区右上角 **Download** 按钮导出结构化分镜资产包，直接导入 **ChatCut、剪映 / CapCut、Premiere Pro、DaVinci Resolve 或 Final Cut Pro** 完成最终精剪出片。
