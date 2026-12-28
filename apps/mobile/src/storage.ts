import * as SecureStore from "expo-secure-store";
import { DEFAULT_PLAYBACK_RATE, normalizePlaybackRate, type PlaybackRate } from "./lib/playback-sync";
import type { SyncConnection } from "./types";

const KEY_WORKER_URL = "mkboard_sync_worker_url";
const KEY_SYNC_TOKEN = "mkboard_sync_token";
const KEY_PLAYBACK_RATE = "mkboard_playback_rate";
const KEY_AUTO_ADVANCE = "mkboard_auto_advance";

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".ts.net")
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  // Tailscale CGNAT range 100.64.0.0/10
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function normalizeWorkerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    if (parsed.username || parsed.password) return "";
    if (parsed.protocol === "http:" && !isPrivateOrLoopbackHost(parsed.hostname)) {
      return "";
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
}

export function parsePairingInput(raw: string): SyncConnection | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    // Handles mkboard-sync://pair?url=...&token=... or https://.../?url=...&token=...
    const normalized = trimmed.startsWith("mkboard-sync://")
      ? trimmed.replace("mkboard-sync://", "https://mkboard.local/")
      : trimmed;
    const url = new URL(normalized);
    const workerUrl = url.searchParams.get("url");
    const syncToken = url.searchParams.get("token");
    if (workerUrl && syncToken) {
      const cleanUrl = normalizeWorkerUrl(workerUrl);
      const cleanToken = syncToken.trim();
      if (!cleanUrl || cleanToken.length < 8) return null;
      return {
        workerUrl: cleanUrl,
        syncToken: cleanToken
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export async function loadConnection(): Promise<SyncConnection | null> {
  try {
    const [workerUrl, syncToken] = await Promise.all([
      SecureStore.getItemAsync(KEY_WORKER_URL),
      SecureStore.getItemAsync(KEY_SYNC_TOKEN)
    ]);
    if (workerUrl && syncToken) {
      return { workerUrl: normalizeWorkerUrl(workerUrl), syncToken: syncToken.trim() };
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveConnection(conn: SyncConnection): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(KEY_WORKER_URL, normalizeWorkerUrl(conn.workerUrl)),
    SecureStore.setItemAsync(KEY_SYNC_TOKEN, conn.syncToken.trim())
  ]);
}

export async function clearConnection(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_WORKER_URL),
    SecureStore.deleteItemAsync(KEY_SYNC_TOKEN)
  ]);
}

export async function loadPlaybackRate(): Promise<PlaybackRate> {
  try {
    const raw = await SecureStore.getItemAsync(KEY_PLAYBACK_RATE);
    return normalizePlaybackRate(raw);
  } catch {
    return DEFAULT_PLAYBACK_RATE;
  }
}

export async function savePlaybackRate(rate: PlaybackRate): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY_PLAYBACK_RATE, String(rate));
  } catch {
    // ignore
  }
}

export async function loadAutoAdvance(): Promise<boolean> {
  try {
    const raw = await SecureStore.getItemAsync(KEY_AUTO_ADVANCE);
    return raw === "false" ? false : true;
  } catch {
    return true;
  }
}

export async function saveAutoAdvance(enabled: boolean): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY_AUTO_ADVANCE, enabled ? "true" : "false");
  } catch {
    // ignore
  }
}
