---
title: "产品概览"
description: "了解开源、本地优先的 MkBoard 如何把文稿拆解为可控的 A-Roll / B-Roll 分镜表，并串联 4K 动效渲染、BYOK 多模型生成与配音审片。"
locale: "zh"
eyebrow: "第 1 章 · 产品概览"
ctaLabel: "进入五步实战教程"
ctaHref: "/docs/start"
---

<video class="docs-video" src="/videos/hero-studio-tour.mp4" poster="/images/screenshots/05-storyboard-table.webp" autoplay loop muted playsinline controls></video>

## MkBoard 是什么

**MkBoard** 是一款基于 **Apache-2.0 协议开源、100% 本地优先**的桌面端 AI 视频分镜与动态图形工作台，专为口播创作者、课程讲师、产品团队与视觉短片团队打造。

不同于一次成片的黑盒抽卡网站或需要反复充值积分的封闭平台，MkBoard 将所有脚本、分镜表、SQLite 数据库与音视频资产完整保存在你的电脑本地（默认 `~/Documents/MkBoard Projects`），直接复用你本机已有的 **CLI Agent** 与 **自有模型 API Key（BYOK）**。

![MkBoard 桌面端项目首页](/images/screenshots/01-home-dashboard.webp)

## 五大核心工作区

每一个 MkBoard 本地工程都由五个紧密衔接的视图组成：

| 核心模块 | 功能定位 |
| --- | --- |
| **项目首页（Projects）** | 管理全部本地视频工程，支持默认 B-Roll 动态预览或上传 `16:9`、`4:3`、`3:4`、`9:16`、`1:1` 多比例自定义封面。 |
| **脚本与 Agent 侧栏（Script）** | 编写或粘贴口播稿、课程讲义与宣传片脚本，右侧常驻本机 CLI Agent（`Codex CLI`、`Claude Code`、`Antigravity`、`Cursor Agent`、`OpenCode`、`Kimi CLI`）协同改稿。 |
| **结构化分镜表（Storyboard）** | 清晰管理每一镜的 `A-ROLL` / `B-ROLL` 分类、画面提示词、内置 **HyperFrames** 4K 动态图形及 BYOK 生图生视频结果。 |
| **全屏连播舞台（Present）** | 结合 **ElevenLabs `eleven_v4`** 配音实现逐镜音画同轴自动连播，支持 `1x–2x` 倍速与零跳帧跨镜切换。 |
| **资产导出与手机同步（Assets / Sync）** | 支持通过局域网或自托管 **Cloudflare R2** 扫码在手机端审片；定稿素材按类型一键导出至 ChatCut、剪映 / CapCut、Premiere 或 Final Cut Pro。 |

## 为什么采用本地优先与 BYOK？

- **零账号、零订阅、零积分抽成**：遵循 Apache-2.0 免费开源，模型密钥仅以 `0600` 权限保存在本机或读取环境变量，直接请求上游官方接口。
- **开箱内置 4K 渲染运行时**：完整安装包自带 **HyperFrames CLI**、**Chrome Headless Shell** 与 **FFmpeg / ffprobe**，免装 Node.js 与免配 `PATH` 即可渲染 4K 动态图形。
- **单镜级精细返工**：任意一镜改词、换动效或重抽视频都互不干扰，始终保持分镜编号与剪辑时间线严格对齐。
