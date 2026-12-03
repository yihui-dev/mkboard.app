---
title: "Installation & Runtime"
description: "Install MkBoard Desktop on macOS, Windows, or Linux, verify the bundled 4K video runtime, and switch your preferred UI language."
locale: "en"
eyebrow: "Chapter 2 · Installation"
---

## 2. Platform Installation Notes

- **macOS (Apple Silicon `arm64` & Intel `x64`)**: Official `.dmg` installers on GitHub Releases are **Apple Developer ID signed, notarized, and stapled**. Drag `MkBoard.app` into `/Applications` and open directly—no Gatekeeper workarounds required.
- **Windows 10/11 (`x64`)**: Run `MkBoard-Setup-*-win-x64.exe`. The installer bundles a pinned **Node.js 22** runtime alongside FFmpeg and Chrome Headless Shell.
- **Linux (`x86_64`)**: Make the `.AppImage` executable (`chmod +x MkBoard-*.AppImage`) or install the `.deb` package on Ubuntu/Debian.
- **Android (`arm64`)**: Install `MkBoard-Mobile-*-android-arm64.apk` on your Android phone or foldable device to scan the QR code from **Settings → Cloud Sync** and review synced storyboards & voiceovers on the go.

> **Building from source?** Community builds compiled locally without an Apple Developer certificate are unsigned by default (`identity: null`). Only for self-built unsigned macOS binaries, run `xattr -cr /Applications/MkBoard.app` if Gatekeeper prompts on first launch.

## 3. Verify Bundled 4K Video Runtime & CLI Detection

MkBoard full installers ship with **HyperFrames CLI**, **Chrome Headless Shell**, **FFmpeg**, and **ffprobe** pre-packaged inside the app bundle—you never need to install Node.js, npm, or FFmpeg globally.

1. Click **Settings** in the bottom-left sidebar and open **General**.
2. Click **Rescan** at the top to detect installed CLI Agents (`Codex CLI`, `Claude Code`, `Antigravity`, `Cursor Agent`, `OpenCode`, `Kimi CLI`).
3. Under Video Tools, click **Test** on **HyperFrames** to confirm bundled 4K rendering readiness.

![MkBoard Settings General — Local CLI Agents & Bundled 4K Runtime](/images/screenshots/08-settings-agents-runtime.webp)

## 4. Language & Appearance Preferences

Open **Settings → Preferences** anytime to switch the interface between **English**, **简体中文**, and **繁體中文**, choose **Light / Dark / System** appearance, and set your default storyboard template and video resolution (`1080p` / `2K` / `4K`).

## Troubleshooting & Feedback

If you encounter an installation or runtime issue, open a ticket on [GitHub Issues](https://github.com/yihui-dev/mkboard.app/issues) with your OS version and the runtime check message from **Settings → General**.
