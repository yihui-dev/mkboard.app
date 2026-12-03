---
title: "Overview"
description: "See how MkBoard turns raw scripts into structured A-Roll & B-Roll storyboards, 4K motion graphics, BYOK media assets, and synced voiceover previews."
locale: "en"
eyebrow: "Chapter 1 · Overview"
ctaLabel: "Start 5-Step Tutorial"
ctaHref: "/docs/start"
---

<video class="docs-video" src="/videos/hero-studio-tour.mp4" poster="/images/screenshots/05-storyboard-table.webp" autoplay loop muted playsinline controls></video>

## What MkBoard Is

**MkBoard** is an **Apache-2.0 open-source, 100% local-first** AI storyboard and motion video studio for creators, educators, product teams, and visual storytellers.

Instead of locking your work inside a cloud black-box prompt tool or credit subscription, MkBoard keeps your scripts, shot tables, SQLite database, and media files right on your machine (`~/Documents/MkBoard Projects`) while connecting directly to the **local CLI Agents** and **BYOK model keys** you already use.

![MkBoard English Home Dashboard](/images/screenshots/01-home-dashboard.webp)

## Core Workspace Architecture

Every MkBoard project brings five tightly connected views into one studio window:

| Surface | What You Do Here |
| --- | --- |
| **Projects Home** | Manage local projects with dynamic B-Roll hover previews or custom multi-ratio cover art (`16:9`, `4:3`, `3:4`, `9:16`, `1:1`). |
| **Script + Agent Sidebar** | Draft or paste talking-head, course, or launch scripts while collaborating with local CLI Agents (`Codex CLI`, `Claude Code`, `Antigravity`, `Cursor Agent`, `OpenCode`, `Kimi CLI`). |
| **Storyboard Table** | Organize `A-ROLL` and `B-ROLL` shots, visual prompts, custom columns, 4K **HyperFrames** motion cards, and BYOK image/video generations. |
| **Presentation Stage** | Review the entire board full-screen with **ElevenLabs `eleven_v4`** synced voiceovers, `1x–2x` speed control, and zero-jump cross-shot playback. |
| **Assets & Cloud Sync** | Sync storyboards incrementally to your phone via LAN or self-hosted **Cloudflare R2**, then export approved clips straight to ChatCut, CapCut, Premiere, or Final Cut Pro. |

## Why Local-First + BYOK?

- **Zero Accounts or Credit Markups**: Free forever under Apache-2.0. Bring your own keys (`OpenAI`, `Google Gemini`, `KIE / Seedance`, `ElevenLabs`) stored locally with `0600` permissions.
- **Bundled 4K Rendering Engine**: Full installers ship with **HyperFrames CLI**, **Chrome Headless Shell**, and **FFmpeg / ffprobe**—render editable 4K motion graphics with zero `Node.js` or `PATH` setup.
- **Controllable Shot-by-Shot Iteration**: Regenerate a single frame, swap a shot from static image to 4K motion graphic, or tweak narration without redoing your whole video.
