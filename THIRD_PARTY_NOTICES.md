# Third-Party Open-Source Notices

MkBoard source code in this repository is licensed under the **Apache License, Version 2.0** (see [`LICENSE`](./LICENSE)).

---

## 1. Standalone Runtime Binaries in Binary Releases

Full desktop installers (`DMG`, `NSIS .exe`, `AppImage`, `.deb`) may optionally bundle standalone third-party command-line tools inside a separate `runtime/` directory for local video rendering and frame extraction.

MkBoard invokes these tools **strictly as separate operating-system child processes** (`child_process.spawn`) over standard CLI arguments and file paths, without static or dynamic library linking into MkBoard's Apache-2.0 application code:

- **FFmpeg & FFprobe** (including optional `libx264` codec builds when present in full platform installers)
  - Website: <https://ffmpeg.org/> · Source: <https://git.ffmpeg.org/ffmpeg.git>
  - `x264` Source: <https://code.videolan.org/videolan/x264>
  - License: **GNU General Public License v2.0 or later (GPLv2+)** (or LGPLv2.1+ depending on build flags; inspect `ffmpeg -buildconf` and `runtime/` license files inside your installed package).
  - You are free to redistribute, replace, or rebuild the standalone `ffmpeg` / `ffprobe` binaries under the terms of the GNU GPLv2+.

- **Chrome Headless Shell / Chromium**
  - Website: <https://www.chromium.org/>
  - License: **BSD-3-Clause** and Chromium third-party open-source licenses (`chrome://credits`).

- **HyperFrames CLI**
  - Package: `hyperframes` (<https://www.npmjs.com/package/hyperframes>)
  - License: Governed by the upstream package license included in its npm distribution.

---

## 2. Core Open-Source Libraries

MkBoard builds upon open-source software across its desktop, mobile, sync-worker, and documentation packages, including:

| Package | License | Upstream |
| --- | --- | --- |
| Electron | MIT | <https://github.com/electron/electron> |
| React / React Native | MIT | <https://github.com/facebook/react> |
| Expo (`expo`, `expo-camera`, `expo-video`, `expo-audio`, `expo-secure-store`, `expo-image`) | MIT | <https://github.com/expo/expo> |
| Astro | MIT | <https://github.com/withastro/astro> |
| better-sqlite3 | MIT | <https://github.com/WiseLibs/better-sqlite3> |
| Tiptap | MIT | <https://github.com/ueberdosis/tiptap> |
| HeroUI | MIT | <https://github.com/heroui-inc/heroui> |
| Lucide Icons | ISC | <https://github.com/lucide-icons/lucide> |
| Tailwind CSS | MIT | <https://github.com/tailwindlabs/tailwindcss> |
| fflate | MIT | <https://github.com/101arrowz/fflate> |

Full license texts for npm dependencies can be inspected in each package's `node_modules` directory.
