<div align="center">
  <img src="apps/web/public/images/brand/mkboard-icon.png" alt="MkBoard Logo" width="84" height="84" />

  # MkBoard

  **Open-Source, Local-First AI Storyboard & Motion Video Studio**

  [![Release](https://img.shields.io/github/v/release/yihui-dev/mkboard.app?style=flat-square&color=09090b&label=Release)](https://github.com/yihui-dev/mkboard.app/releases/latest)
  [![License](https://img.shields.io/badge/License-Apache--2.0-09090b?style=flat-square)](./LICENSE)
  [![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-52525b?style=flat-square)](https://github.com/yihui-dev/mkboard.app/releases)
  [![Architecture](https://img.shields.io/badge/100%25%20Local--First-BYOK-eab308?style=flat-square&labelColor=09090b)](https://mkboard.app/docs)

  [**Download Installers**](https://github.com/yihui-dev/mkboard.app/releases) · [**Website**](https://mkboard.app) · [**Documentation**](https://mkboard.app/docs) · [**Quickstart Guide**](https://mkboard.app/docs/start) · [**简体中文 README**](./README.zh-CN.md)
</div>

<br />

<div align="center">
  <img src="docs/media/mkboard-studio-demo.gif" alt="MkBoard Studio Product Walkthrough" width="100%" />
</div>

---

## Why MkBoard?

Going from a written script to timeline-ready B-roll usually means juggling separate prompt notes, cloud video generators, motion graphic templates, and voiceover tools—while paying recurring credit markups.

**MkBoard** brings the entire pre-edit production layer onto **one local storyboard workspace**:

- **100% Local-First & Zero Lock-In** — Scripts, shot tables, custom covers, SQLite databases, and media files live strictly in `~/Documents/MkBoard Projects` on your own machine. Zero cloud accounts, zero subscriptions, zero credit packs.
- **Native Multi-CLI Agent & MCP Bridge** — Connect the local coding agents you already use (**Codex CLI**, **Claude Code**, **Antigravity**, **Cursor Agent**, **OpenCode**, **Kimi CLI**) plus two-way **MCP** (`stdio` + Streamable HTTP `/mcp`).
- **Bundled 4K Motion Runtime** — Official installers ship with **HyperFrames CLI**, **Chrome Headless Shell**, and **FFmpeg / ffprobe** out of the box (plus Node.js 22 on Windows). Render crisp, editable 4K motion graphics without installing Node or touching `PATH`.
- **Bring Your Own Key (BYOK)** — Plug in your own **OpenAI (GPT Image)**, **Google Gemini**, **KIE (Seedance)**, and **ElevenLabs (`eleven_v4`)** keys stored locally with `0600` permissions.
- **Zero-Jump Synced Review & Mobile Sync** — Review full-screen animatics with frame-accurate ElevenLabs `eleven_v4` voiceovers (`1x–2x`), share over LAN/Tailscale via Web Companion, or sync incrementally to your phone via self-hosted **Cloudflare R2**.

---

## Product Tour

| 1. Create Project & Multi-Ratio Cover | 2. Script + Two-Pane CLI Agent Switcher |
| --- | --- |
| ![Create Project Dialog](docs/media/02-create-project.webp) | ![Script & Agent Model Switcher](docs/media/04-agent-model-switcher.webp) |
| Choose from 4 core storyboard templates and upload custom `16:9`, `4:3`, `3:4`, `9:16`, or `1:1` covers. | Draft scripts alongside local CLI Agents with instant provider, model, and reasoning-effort switching. |

| 3. Structured A-Roll & B-Roll Storyboard | 4. Full-Screen Synced Presentation Stage |
| --- | --- |
| ![Storyboard Table](docs/media/05-storyboard-table.webp) | ![Presentation Stage](docs/media/06-presentation-preview.webp) |
| Manage shot categories, prompts, 4K HyperFrames motion graphics, and BYOK image/video takes in one table. | Preview synced ElevenLabs `eleven_v4` narration with zero-jump frame-0 cross-shot auto-advance. |

| 5. Local CLI Scanner & Bundled 4K Runtime | 6. Local BYOK Keys & R2 Mobile Sync |
| --- | --- |
| ![Settings Runtime](docs/media/08-settings-agents-runtime.webp) | ![Settings BYOK Keys](docs/media/09-settings-byok-keys.webp) |
| Auto-detect installed CLI tools, toggle MCP Bridge, and verify bundled 4K rendering tools in one click. | Keep API keys strictly local (`0600` permissions) or pass them via environment variables. |

---

## Download & Install

Grab the latest verified installer from [**GitHub Releases**](https://github.com/yihui-dev/mkboard.app/releases):

| Platform | Architecture | Package | Signing / Runtime Notes |
| --- | --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) | `MkBoard-*-mac-arm64.dmg` | Apple Developer ID signed, notarized & stapled |
| **macOS** | Intel (`x64`) | `MkBoard-*-mac-x64.dmg` | Apple Developer ID signed, notarized & stapled |
| **Windows** | Windows 10/11 (`x64`) | `MkBoard-Setup-*-win-x64.exe` | Includes pinned Node.js 22 + HyperFrames + FFmpeg |
| **Linux** | `x86_64` / `amd64` | `.AppImage` / `.deb` | Standalone desktop bundle |

---

## Supported Agents & BYOK Providers

### Local CLI Agents
- **Codex CLI** (`codex`)
- **Claude Code** (`claude`)
- **Antigravity** (`agy`)
- **Cursor Agent** (`cursor-agent`)
- **OpenCode** (`opencode`) & **Kimi CLI** (`kimi`)
- Custom declarative agents via `~/.mkboard/agents.local.json`

### BYOK Media, Voice & Sync
- **Image & Video Generation**: `OPENAI_API_KEY` (GPT Image), `GEMINI_API_KEY` (Google Gemini), `KIE_API_KEY` (Seedance & video models)
- **Synced Voiceover**: `ELEVENLABS_API_KEY` (defaults to `eleven_v4` with local audio caching)
- **Mobile Review Sync (Optional)**: Self-hosted Cloudflare Worker + R2 bucket with QR pairing

---

## Run from Source

### Prerequisites
- **Node.js** `>= 22` and **pnpm** `>= 9`

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Launch MkBoard Desktop (Electron + Vite HMR)
pnpm --filter @mkboard/desktop dev

# 3. Or launch Standalone Headless + Browser Web Companion (no Electron window needed)
pnpm --filter @mkboard/desktop start:web
```

### Build Unsigned Community Installers (Zero Secrets Required)

```bash
# macOS (.dmg)
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @mkboard/desktop run dist:mac:oss

# Windows (.exe NSIS)
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @mkboard/desktop run dist:win:oss

# Linux (.AppImage + .deb)
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @mkboard/desktop run dist:linux
```

> **Note for self-built unsigned macOS binaries**: Official builds on [GitHub Releases](https://github.com/yihui-dev/mkboard.app/releases) are signed and notarized by Apple. If you compile an unsigned build locally without an Apple Developer certificate, run `xattr -cr /Applications/MkBoard.app` on first launch.

---

## Repository Structure

```text
mkboard.app/
├── apps/
│   ├── desktop/     # Electron + React local-first studio, SQLite store, MCP server & Web Companion
│   └── web/         # Official website & bilingual documentation (Astro)
├── docs/
│   └── media/       # Product screenshots & walkthrough media
└── LICENSE          # Apache-2.0 License
```

## License

Licensed under the [Apache License 2.0](./LICENSE). Bundled standalone runtime binaries in release installers (`HyperFrames`, `Chrome Headless Shell`, `FFmpeg`) are governed by their respective open-source licenses.
