---
title: "Synced Preview, Mobile Sync & Export"
description: "Configure ElevenLabs v4 voiceovers, review frame-accurate presentations, sync storyboards to your phone via LAN or Cloudflare R2, and export to NLEs."
locale: "en"
eyebrow: "Chapter 5 · Preview, Sync & Export"
---

<video class="docs-video" src="/videos/demo-preview-export.mp4" poster="/images/screenshots/06-presentation-preview.webp" autoplay loop muted playsinline controls></video>

## 1. ElevenLabs `eleven_v4` Voiceover Studio

Open **Settings → Voiceover** and enter your `ELEVENLABS_API_KEY` to unlock synced narration across every storyboard project:

- **Default `eleven_v4` engine**: Automatically uses ElevenLabs `eleven_v4` with per-model local audio caching so unchanged lines play instantly without spending extra characters.
- **Voice browsing & filters**: Filter voices by language, accent, gender, and use case, audition samples, and pin your default narration voice.

![Settings Voiceover — ElevenLabs v4 Voice Studio](/images/screenshots/10-settings-voice-studio.webp)

## 2. Full-Screen Synced Presentation Playback

Click **Present** inside any project workspace to review your storyboard like a finished animatic:

- **Zero-jump cross-shot advance**: When **Auto play** advances to the next shot, the main stage starts directly on **frame 0** of the video instead of flashing a static poster image.
- **Pause & resume anywhere**: Scrub to any timestamp, press `Space` or click the stage to pause/resume cleanly, and switch between `1x` and `2x` review speeds.

![Full-Screen Synced Presentation Stage](/images/screenshots/06-presentation-preview.webp)

## 3. Mobile & Foldable Review (Android App + Cloudflare R2 Sync + LAN Companion)

MkBoard gives you two zero-lock-in ways to review storyboards away from your desk:

1. **Android Companion App + Self-Hosted Cloudflare R2 Sync**:
   - Deploy your own zero-database sync Worker in one command: `./apps/sync-worker/scripts/setup-cloudflare.sh` (creates your `mkboard-sync` R2 bucket, generates a `SYNC_TOKEN`, and deploys the Worker).
   - Paste your Worker URL and `SYNC_TOKEN` in **MkBoard Desktop → Settings → Cloud Sync** (enable **Auto-sync** or click **Sync** in the workspace top bar for incremental `sha256` deduped uploads).
   - Install `MkBoard-Mobile-*-android-arm64.apk` from [GitHub Releases](https://github.com/yihui-dev/mkboard.app/releases) on your Android phone or foldable (supports landscape & foldable split-view!) and scan the pairing QR code.
2. **LAN / Tailscale Web Companion**: Expose your live desktop workspace over local Wi-Fi (`192.168.x.x`) or Tailscale (`100.x.y.z`) protected by a 256-bit random `#token=` QR code for any mobile or iPad browser.

![Settings Cloud Sync — Self-Hosted Cloudflare R2 Mobile Review](/images/screenshots/11-settings-cloud-sync.webp)

## 4. Exporting Storyboards & Media Assets

When your shots are locked:

- Use the **Assets** tab to filter by **Images / Videos / Audio** and batch-download selected media files.
- Or click **Download** in the top-right workspace bar to export structured project packages ready for **ChatCut, CapCut, Adobe Premiere Pro, DaVinci Resolve, or Final Cut Pro**.
