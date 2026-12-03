<div align="center">
  <img src="apps/web/public/images/brand/mkboard-icon.png" alt="MkBoard Logo" width="84" height="84" />

  # MkBoard

  **Open-Source, Local-First AI Storyboard & Motion Video Studio**

  [![Release](https://img.shields.io/github/v/release/yihui-dev/mkboard.app?style=flat-square&color=09090b&label=Release)](https://github.com/yihui-dev/mkboard.app/releases/latest)
  [![License](https://img.shields.io/badge/License-Apache--2.0-09090b?style=flat-square)](./LICENSE)
  [![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Android-52525b?style=flat-square)](https://github.com/yihui-dev/mkboard.app/releases)
  [![Architecture](https://img.shields.io/badge/100%25%20Local--First-BYOK-eab308?style=flat-square&labelColor=09090b)](https://mkboard.app/docs)

  [**Download Installers & APK**](https://github.com/yihui-dev/mkboard.app/releases) · [**Website**](https://mkboard.app) · [**Documentation**](https://mkboard.app/docs) · [**Quickstart Guide**](https://mkboard.app/docs/start) · [**简体中文 README**](./README.zh-CN.md)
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
- **Bundled 4K Motion Runtime** — Official desktop installers ship with **HyperFrames CLI**, **Chrome Headless Shell**, and **FFmpeg / ffprobe** out of the box (plus Node.js 22 on Windows). Render crisp, editable 4K motion graphics without installing Node or touching `PATH`.
- **Bring Your Own Key (BYOK)** — Plug in your own **OpenAI (GPT Image)**, **Google Gemini**, **KIE (Seedance)**, and **ElevenLabs (`eleven_v4`)** keys stored locally with `0600` permissions.
- **Mobile Companion & Self-Hosted Cloud Sync** — Review full-screen animatics with frame-accurate ElevenLabs `eleven_v4` voiceovers (`1x–2x`), pair over LAN/Tailscale, or sync incrementally to the native **Android phone & foldable app** via your own **Cloudflare R2** bucket.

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

| 5. Local CLI Scanner & Bundled 4K Runtime | 6. Local BYOK Keys & Voice Studio |
| --- | --- |
| ![Settings Runtime](docs/media/08-settings-agents-runtime.webp) | ![Settings BYOK Keys](docs/media/09-settings-byok-keys.webp) |
| Auto-detect installed CLI tools, toggle MCP Bridge, and verify bundled 4K rendering tools in one click. | Keep API keys strictly local (`0600` permissions) or pass them via environment variables. |

---

## Download & Install

Grab the latest verified desktop installers and Android APK from [**GitHub Releases**](https://github.com/yihui-dev/mkboard.app/releases):

| Platform | Architecture | Package | Signing / Runtime Notes |
| --- | --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) | `MkBoard-*-mac-arm64.dmg` | Apple Developer ID signed, notarized & stapled |
| **macOS** | Intel (`x64`) | `MkBoard-*-mac-x64.dmg` | Apple Developer ID signed, notarized & stapled |
| **Windows** | Windows 10/11 (`x64`) | `MkBoard-Setup-*-win-x64.exe` | Includes pinned Node.js 22 + HyperFrames + FFmpeg |
| **Linux** | `x86_64` / `amd64` | `.AppImage` / `.deb` | Standalone desktop bundle |
| **Android** | Phone & Foldable (`arm64`) | `MkBoard-Mobile-*-android-arm64.apk` | Native mobile storyboard & voiceover review app |

---

## Mobile App Connection & Cloud Sync

MkBoard supports **two zero-lock-in ways** to connect your phone, foldable, or tablet to your desktop projects—without relying on any MkBoard cloud server:

![Mobile Cloud Sync & QR Pairing](docs/media/11-settings-cloud-sync.webp)

### Mode A: Native Android App + Self-Hosted Cloudflare R2 Sync (Review Anywhere)
Sync active storyboard frames, videos, scripts, and ElevenLabs `eleven_v4` voiceovers incrementally (`sha256` content-addressed dedup + R2 multipart upload + HTTP `206` Range video streaming) to your own Cloudflare account:

1. **Deploy your self-hosted Sync Worker (`apps/sync-worker`)** in one command:
   ```bash
   ./apps/sync-worker/scripts/setup-cloudflare.sh
   ```
   *(Automatically creates the `mkboard-sync` R2 bucket, generates a random `SYNC_TOKEN` secret, and deploys your Cloudflare Worker.)*
2. **Connect MkBoard Desktop**: Open **Settings → Cloud Sync**, paste your Worker URL and `SYNC_TOKEN`, and click **Save**. Enable **Auto-sync** or click **Sync** in the workspace header to push changes incrementally.
3. **Pair the Android App**: Install `MkBoard-Mobile-*-android-arm64.apk` from [GitHub Releases](https://github.com/yihui-dev/mkboard.app/releases) on your Android phone or foldable (supports split-view layout on foldables & tablets), tap **Scan QR Code**, and scan the QR shown in **Settings → Cloud Sync**.

### Mode B: Local Wi-Fi / Tailscale Web Companion (Instant Live Workspace)
Need full read/write studio access from an iPad or phone on the same network?
```bash
pnpm --filter @mkboard/desktop start:web --lan
```
Scan the generated `#token=<256-bit-secret>` pairing QR code on any mobile/tablet browser over LAN (`192.168.x.x`) or Tailscale (`100.x.y.z`).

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
- **Mobile Review Sync (Optional)**: Self-hosted Cloudflare Worker + R2 bucket (`apps/sync-worker`)

---

## Run from Source

### Prerequisites
- **Node.js** `>= 22` and **pnpm** `>= 9`

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Launch MkBoard Desktop (Electron + Vite HMR)
pnpm --filter @mkboard/desktop dev

# 3. Launch Standalone Headless + Browser Web Companion
pnpm --filter @mkboard/desktop start:web

# 4. Launch Mobile Companion (Expo / React Native)
npm --prefix apps/mobile install && npm --prefix apps/mobile run start
```

### Build Unsigned Community Installers (Zero Secrets Required)

```bash
# macOS (.dmg)
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @mkboard/desktop run dist:mac:oss

# Windows (.exe NSIS)
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @mkboard/desktop run dist:win:oss

# Linux (.AppImage + .deb)
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @mkboard/desktop run dist:linux

# Android (.apk arm64, requires Java 21 + Android SDK)
npm --prefix apps/mobile run apk:arm64
```

> **Note for self-built unsigned macOS binaries**: Official builds on [GitHub Releases](https://github.com/yihui-dev/mkboard.app/releases) are signed and notarized by Apple. If you compile an unsigned build locally without an Apple Developer certificate, run `xattr -cr /Applications/MkBoard.app` on first launch.

---

## Repository Structure

```text
mkboard.app/
├── apps/
│   ├── desktop/      # Electron + React local-first studio, SQLite store, MCP server & Web Companion
│   ├── mobile/       # Native Android & iOS storyboard review app (phone & foldable split-view)
│   ├── sync-worker/  # Self-hosted Cloudflare Worker + R2 incremental storyboard sync service
│   └── web/          # Official website & bilingual documentation (Astro)
├── docs/
│   └── media/        # Product screenshots & walkthrough media
└── LICENSE           # Apache-2.0 License
```

## Security & License

- **Security Policy**: Local-first BYOK isolation, pairing boundaries, and vulnerability reporting are documented in [`SECURITY.md`](./SECURITY.md).
- **License**: Licensed under the [Apache License 2.0](./LICENSE). Standalone runtime binaries in release installers (`HyperFrames`, `Chrome Headless Shell`, `FFmpeg`) are governed by their respective open-source licenses—see [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
