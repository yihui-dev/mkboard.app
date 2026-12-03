---
title: "本地 Agent、BYOK 密钥与 MCP"
description: "连接 Codex CLI、Claude Code、Antigravity 等本机 Agent，配置本地 BYOK 模型密钥与双向 MCP 服务。"
locale: "zh"
eyebrow: "第 4 章 · Agent 与密钥"
---

## 1. 支持的本机 CLI Agent

MkBoard 直接调用你电脑终端里已安装并登录的命令行 Agent 来读取工程上下文、拆解分镜与执行单镜修改：

| 本地 Agent | 命令行程序 | 说明 |
| --- | --- | --- |
| **Codex CLI** | `codex` | OpenAI 官方 CLI，支持模型选择与推理强度（Reasoning Effort）调节。 |
| **Claude Code** | `claude` | Anthropic 官方 CLI，支持 Sonnet / Opus 等模型深度编排分镜。 |
| **Antigravity** | `agy` | 原生对接本地 ACP 协议，适合长脚本与多轮视觉规划。 |
| **Cursor Agent** | `cursor-agent` | 直接复用本机已登录的 Cursor CLI 环境。 |
| **OpenCode / Kimi CLI** | `opencode` / `kimi` | 安装到系统 `PATH` 后可自动扫描识别。 |
| **自定义 Agent** | `~/.mkboard/agents.local.json` | 支持通过本地 JSON 声明式接入任意自定义 CLI。 |

在终端完成 CLI 登录验证后，打开 **Settings → General** 点击顶部 **Rescan（重新扫描）** 即可点亮连接状态。

![设置页 General — 本地 CLI Agent 扫描与 MCP 桥接](/images/screenshots/08-settings-agents-runtime.webp)

## 2. 极简双栏模型切换器与写入权限

在任意项目右侧的 AI 对话输入框下方，点击当前模型胶囊即可呼出双栏切换面板：

- **左侧品牌轨**：在已安装的 `Codex CLI`、`Claude Code`、`Antigravity`、`Cursor` 等工具间一键切换。
- **右侧模型列表**：支持关键词秒搜具体模型，并按需设定 **低 / 中 / 高** 推理强度。
- **受控或自动写入**：可自由切换 **Supervised（每次写入分镜表前先预览确认）** 或 **Auto-Apply（Agent 直接落盘改镜）**。

## 3. 本地 BYOK 多模态 API Key

打开 **Settings → API Keys**，填入你自己的上游官方密钥即可解锁生图与生视频能力：

- **OpenAI（`OPENAI_API_KEY`）**：调用 GPT Image 系列模型生成高一致性分镜参考图与字卡素材。
- **Google Gemini（`GEMINI_API_KEY`）**：直连 Google 官方多模态生图与视觉生成接口。
- **KIE（`KIE_API_KEY`）**：调用 Seedance 等主流视频生成模型产出动态 B-Roll 镜头。

所有密钥仅以受限权限（`0600`）存储在你本机目录（或直接从系统环境变量读取而不落盘），由本机直连上游服务商，绝不经过任何第三方中转服务器。

![设置页 API Keys — 本地 BYOK 模型密钥管理](/images/screenshots/09-settings-byok-keys.webp)

## 4. 内置双向 MCP 服务（`stdio` + HTTP `/mcp`）

MkBoard 内置完整的 **Model Context Protocol（MCP）** 服务端，方便你在外部终端会话或自动化工作流中直接读写分镜项目：

- **桌面端 MCP 桥接（`stdio`）**：在 **Settings → General** 开启 MCP Bridge，即可将分镜增删改查、素材导入与配音合成工具暴露给外部 CLI Agent。
- **Streamable HTTP（`/mcp`）**：使用独立 Web 模式（`pnpm --filter @mkboard/desktop start:web`）时，自动提供带 Bearer Token 鉴权的 `/mcp` HTTP 接口。
