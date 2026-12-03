---
title: "CLI Agents, BYOK & MCP"
description: "Connect Codex CLI, Claude Code, Antigravity, Cursor Agent, local BYOK model keys, and MkBoard's built-in MCP server."
locale: "en"
eyebrow: "Chapter 4 · Agents & Keys"
---

## 1. Supported Local CLI Agents

MkBoard delegates script analysis, shot breakdown, and iterative storyboard edits directly to the CLI coding agents installed on your computer:

| Local Agent | CLI Binary | Notes |
| --- | --- | --- |
| **Codex CLI** | `codex` | Official OpenAI CLI; supports GPT-5 / reasoning effort levels. |
| **Claude Code** | `claude` | Official Anthropic CLI; supports Sonnet / Opus models. |
| **Antigravity** | `agy` | Native ACP integration for multi-step storyboard planning. |
| **Cursor Agent** | `cursor-agent` | Reuses your local Cursor CLI authentication. |
| **OpenCode / Kimi CLI** | `opencode` / `kimi` | Auto-detected when installed on `PATH`. |
| **Custom Agents** | `~/.mkboard/agents.local.json` | Register any custom local CLI wrapper declaratively. |

Open **Settings → General** and click **Rescan** after installing or signing into any CLI tool in your terminal.

![Settings General — Local CLI Agents & MCP Bridge](/images/screenshots/08-settings-agents-runtime.webp)

## 2. Two-Pane Agent & Model Switcher

Inside any project's right-hand AI chat composer, click the provider/model pill to open MkBoard's minimalist two-pane switcher:

- **Left rail**: Switch instantly between installed CLI providers (`Codex CLI`, `Claude Code`, `Antigravity`, `Cursor`, etc.).
- **Right pane**: Filter models by keyword and adjust **Reasoning Effort** (`Low` / `Medium` / `High`).
- **Write mode**: Choose **Supervised** (confirm proposed storyboard operations before applying) or **Auto-Apply** for hands-free batch breakdowns.

## 3. Local BYOK Media API Keys

Open **Settings → API Keys** to configure your own upstream media generation credentials:

- **OpenAI (`OPENAI_API_KEY`)** — Generates high-consistency storyboard frames and assets with GPT Image models.
- **Google Gemini (`GEMINI_API_KEY`)** — Multimodal image and visual generation directly via Google's API.
- **KIE (`KIE_API_KEY`)** — Video and image generation across Seedance and supported video models.

All keys are saved locally with `0600` file permissions inside your MkBoard data folder (or read dynamically from environment variables without touching disk) and connect straight from your machine to the upstream provider.

![Settings API Keys — Local BYOK Providers](/images/screenshots/09-settings-byok-keys.webp)

## 4. Built-in MCP Server (`stdio` + HTTP `/mcp`)

MkBoard includes a two-way **Model Context Protocol (MCP)** server so external agents, scripts, and custom skills can read and update your projects programmatically:

- **Desktop Bridge (`stdio`)**: Toggle **MCP Bridge** in **Settings → General** to expose `mkboard` tools to Codex, Claude Code, and Antigravity.
- **Streamable HTTP (`/mcp`)**: When running the standalone Web Companion (`pnpm --filter @mkboard/desktop start:web`), MkBoard also serves authenticated Streamable HTTP `/mcp` with Bearer token security.
