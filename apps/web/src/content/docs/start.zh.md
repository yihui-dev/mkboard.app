---
title: "五步实战教程"
description: "从创建项目、脚本打磨、AI 拆镜生视频，到全屏配音连播与导出剪辑素材，完整跑通一条真实分镜工程。"
locale: "zh"
eyebrow: "第 3 章 · 实战教程"
---

下面以英文界面实机演示为例，带你五步把一篇原始脚本推进为可审片、可剪辑的完整分镜工程。

<video class="docs-video" src="/videos/demo-storyboard-agent.mp4" poster="/images/screenshots/02-create-project.webp" autoplay loop muted playsinline controls></video>

## 第 1 步：创建项目与自定义多比例封面

在首页点击 **Create new project（创建新项目）**，完成工程初始化：

- **项目名称与图标**：输入项目标题，可选配识别图标。
- **上传多比例封面（可选）**：支持上传 **`16:9`、`4:3`、`3:4`、`9:16`、`1:1`** 封面图。上传后首页项目卡片将直接展示该封面（不再默认截取首条 B-Roll），且工作区顶部栏也会同步显示小封面预览。
- **核心模板、分镜 SKILL 与视觉风格**：从精简后的 **4 套核心分镜模板**中选择结构，设定默认拆镜技能与整体视觉调性。

![MkBoard 新建项目弹窗](/images/screenshots/02-create-project.webp)

## 第 2 步：输入脚本并与本机 Agent 协同改稿

进入工程后默认停留在 **Script（脚本）** 标签页，直接编写或粘贴口播逐字稿、产品发布词或课程讲义。

右侧常驻 **AI Agent 对话侧栏**，自动挂载当前工程上下文——你可以直接让 `Codex CLI`、`Claude Code` 或 `Antigravity` 帮你优化黄金前 3 秒钩子、收紧段落节奏或提前规划视觉重点。

![脚本编辑器与右侧本机 Agent 对话侧栏](/images/screenshots/03-script-editor-agent.webp)

## 第 3 步：拆解分镜并生成 4K 动效 / B-Roll

切换到 **Storyboard（分镜表）** 标签页，点击顶部工具栏的 **AI Generate**（支持 `Parse` 拆解分镜、批量补齐 `Images` 图片或 `Videos` 视频），或直接在右侧对话栏下达自然语言指令：

1. **智能划分 A-Roll / B-Roll**：按语义与节奏拆出独立镜号，明确区分真人主讲镜头（`A-ROLL`）与视觉辅助画面（`B-ROLL`）。
2. **混合渲染引擎**：既可调用内置 **HyperFrames** 本地直出 4K 可编辑动态图形，也可通过本地 BYOK 密钥调用 `OpenAI`、`Gemini`、`KIE / Seedance` 生成图像与视频。
3. **单镜精准微调**：直接在表格内编辑任意字段，或点名让 Agent 重写某一镜提示词并单独重新生成。

![结构化 A-Roll 与 B-Roll 分镜表格视图](/images/screenshots/05-storyboard-table.webp)

## 第 4 步：全屏音画连播审片

点击工作区右上角的 **Present（演示）** 按钮（或直接点击任意镜头画面）进入全屏审片舞台：

- 支持一键开启 **Auto play（自动连播）** 与 **`1x / 2x` 倍速切换**。
- 点击 **Read this shot** 结合 **ElevenLabs `eleven_v4`** 配音进行音画同轴连播——自动切入下一镜时直接从视频首帧起播，彻底消除封面闪跳，暂停后点击任意位置均可原位续播。
- 通过底部缩略图胶片条或键盘方向键快速跳镜检视整体叙事流畅度。

![全屏分镜演示模式与底部镜头胶片条](/images/screenshots/06-presentation-preview.webp)

## 第 5 步：按类型筛选并导出剪辑资产

打开 **Assets（素材资产）** 标签页（或点击右上角 **Download** 导出菜单），工程内产出的全部图片、4K 动效视频、AI 视频与配音文件均按时间自动归档。

支持按 **All / Images / Videos / Audio** 快速筛选，选中定稿素材即可一键导出到本地，无缝拖入 **ChatCut、剪映 / CapCut、Premiere Pro 或 Final Cut Pro** 完成最终合成。

![项目素材库筛选与导出面板](/images/screenshots/07-assets-export.webp)
