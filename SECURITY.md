# Security Policy

MkBoard is a **100% local-first, Bring-Your-Own-Key (BYOK) open-source AI storyboard studio** licensed under Apache-2.0. There is no centralized MkBoard account database, cloud proxy, or telemetry collector.

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.3.x` (latest release) | Yes |
| `< 0.3.0` | No |

## Security Architecture

1. **Local-Only Project Data**
   - Scripts, storyboard rows, custom covers, SQLite metadata (`mkboard.sqlite`), and media files stay locally on your device (`~/Documents/MkBoard Projects` by default).

2. **Local BYOK Credential Isolation**
   - Provider API keys (`KIE`, `OpenAI`, `Google Gemini`, `ElevenLabs`) and optional `Cloudflare R2` sync tokens are stored locally inside owner-only files (`0600` permissions on POSIX) or read at runtime from environment variables.
   - Requests are sent directly from your machine to the official upstream API endpoints without passing through any MkBoard backend.

3. **LAN Web Companion & MCP Bridge**
   - `CompanionServer` binds to loopback (`127.0.0.1`) by default and only listens on LAN / Tailscale interfaces when explicitly switched to `network-accessible`.
   - Protected by a 192-bit random session token exchanged via `POST /api/pair` (URL fragment `#token=` never enters query logs) into an `HttpOnly; SameSite=Strict` cookie.
   - Enforces `Host` header validation (DNS-rebinding defense), `Origin` verification on mutating `/api/*` and `/mcp` requests (cross-site CSRF defense), constant-time SHA-256 token verification, and per-IP brute-force rate limiting (`429 Too Many Requests`).

4. **Mobile Companion & Self-Hosted Cloudflare R2 Sync**
   - Mobile sync connects exclusively to **your own self-hosted Cloudflare Worker + R2 bucket**.
   - Public Worker URLs strictly enforce `https://` transport (allowing `http://` only for private RFC1918 LAN, loopback, and Tailscale `100.64.0.0/10` addresses).
   - Media Range-streaming query tokens (`?token=`) are strictly origin-pinned to the paired Worker origin so credentials can never leak to third-party URLs.
   - Sync Worker enforces constant-time SHA-256 token checks, media MIME allowlisting (`X-Content-Type-Options: nosniff` + sandboxed `Content-Security-Policy`), and SHA-256 blob hash validation.
   - MkBoard Mobile requests **only** `INTERNET` and `CAMERA` (QR pairing) permissions—microphone (`RECORD_AUDIO`) and legacy external storage permissions are explicitly blocked.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report security findings privately via **GitHub Private Vulnerability Reporting**:
- <https://github.com/yihui-dev/mkboard.app/security/advisories/new>

Include reproduction steps, affected component (`apps/desktop`, `apps/mobile`, `apps/sync-worker`, or `apps/web`), and impact assessment. Maintainers aim to acknowledge reports within 72 hours.
