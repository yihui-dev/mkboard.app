import { createHash } from "node:crypto";
import { chmodSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import {
  getSpokenTextFromCell,
  splitTextIntoSpeechSegments,
  type CloudSyncConfigSnapshot,
  type CloudSyncProgressEvent,
  type CloudSyncProjectRecord,
  type CloudSyncProjectResult,
  type CloudSyncSaveInput,
  type CloudSyncTestResult,
  type ProjectAsset,
  type ProjectDetail,
  type StoryboardRow
} from "../shared";
import { maskApiKey } from "./byok-store";
import { renderQrSvg } from "./qr-svg";

const MULTIPART_THRESHOLD_BYTES = 50 * 1024 * 1024; // 50 MB
const MULTIPART_CHUNK_BYTES = 20 * 1024 * 1024; // 20 MB per R2 part (>= 5MB required by R2)
const UPLOAD_CONCURRENCY = 3;
const AUTO_SYNC_DEBOUNCE_MS = 3000;

type StoredCloudSyncConfig = {
  version: 1;
  workerUrl?: string;
  autoSync?: boolean;
  lastSpeechVoiceId?: string;
  lastSyncedByProject?: Record<string, CloudSyncProjectRecord>;
};

type StoredCloudSyncSecret = {
  version: 1;
  syncToken?: string;
  updatedAt?: string;
};

type BlobUploadItem = {
  hash: string;
  filePath?: string;
  buffer?: Buffer;
  fileName: string;
  mimeType: string;
  fileSize: number;
};

type SyncedShotMedia = {
  kind: "image" | "video";
  hash: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  posterHash?: string | null;
  posterMimeType?: string | null;
  hasEmbeddedAudio?: boolean;
};

type SyncedShotAudio = {
  source: "elevenlabs-cache" | "project-asset";
  hash: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
};

type SyncedShot = {
  id: string;
  position: number;
  shotNumber: string;
  scene: string;
  duration: string;
  content: string;
  note: string;
  generationMethod?: string;
  media: SyncedShotMedia[];
  audio: SyncedShotAudio | null;
};

export interface CloudSyncStoreAdapter {
  getProject(projectId: string): ProjectDetail;
  resolveAssetPreviewPath(assetId: string): string | null;
  resolveAssetPosterPath(assetId: string): string | null;
  resolveProjectCoverPath(projectId: string): string | null;
}

export interface CloudSyncSpeechAdapter {
  getCachedSpeechFilePath(voiceId: string, text: string): string | null;
  synthesizeSpeechAudio?(
    input: { text: string; voiceId: string }
  ): Promise<
    | { ok: true; audio: Buffer; contentType: string; cached: boolean }
    | { ok: false; error: string; message?: string }
  >;
}

export type CloudSyncFetch = typeof fetch;

export class CloudSyncService {
  private readonly configPath: string;
  private readonly secretsDir: string;
  private readonly secretPath: string;
  private readonly store: CloudSyncStoreAdapter;
  private readonly speech: CloudSyncSpeechAdapter | null;
  private readonly emitProgress: (event: CloudSyncProgressEvent) => void;
  private readonly getDefaultSpeechVoiceId: () => string;
  private readonly fetchImpl: CloudSyncFetch;
  private readonly env: NodeJS.ProcessEnv;

  private readonly hashCache = new Map<string, { mtimeMs: number; size: number; hash: string }>();
  private readonly activeSyncs = new Map<string, Promise<CloudSyncProjectResult>>();
  private readonly pendingAutoSyncTimers = new Map<string, NodeJS.Timeout>();
  private readonly queuedResyncProjects = new Set<string>();

  constructor(options: {
    dataDir: string;
    store: CloudSyncStoreAdapter;
    speech?: CloudSyncSpeechAdapter | null;
    emitProgress?: (event: CloudSyncProgressEvent) => void;
    getDefaultSpeechVoiceId?: () => string;
    fetchImpl?: CloudSyncFetch;
    env?: NodeJS.ProcessEnv;
  }) {
    this.configPath = join(options.dataDir, "cloud-sync-config.json");
    this.secretsDir = join(options.dataDir, "secrets");
    this.secretPath = join(this.secretsDir, "cloud-sync-secret.json");
    this.store = options.store;
    this.speech = options.speech ?? null;
    this.emitProgress = options.emitProgress ?? (() => undefined);
    this.getDefaultSpeechVoiceId = options.getDefaultSpeechVoiceId ?? (() => "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.env = options.env ?? process.env;
  }

  private resolveCredentials(): { workerUrl: string; syncToken: string; source: "stored" | "env" | "none" } {
    const config = this.readConfig();
    const secret = this.readSecret();
    const storedUrl = normalizeWorkerUrl(config.workerUrl || "");
    const storedToken = (secret.syncToken || "").trim();
    if (storedUrl && storedToken) {
      return { workerUrl: storedUrl, syncToken: storedToken, source: "stored" };
    }
    const envUrl = normalizeWorkerUrl(this.env.MKBOARD_SYNC_URL || "");
    const envToken = (this.env.MKBOARD_SYNC_TOKEN || "").trim();
    if (envUrl && envToken) {
      return { workerUrl: envUrl, syncToken: envToken, source: "env" };
    }
    return { workerUrl: storedUrl || envUrl, syncToken: storedToken || envToken, source: "none" };
  }

  getSnapshot(): CloudSyncConfigSnapshot {
    const config = this.readConfig();
    const creds = this.resolveCredentials();
    const configured = Boolean(creds.workerUrl && creds.syncToken);
    const pairingUri = configured
      ? `mkboard-sync://pair?url=${encodeURIComponent(creds.workerUrl)}&token=${encodeURIComponent(creds.syncToken)}`
      : null;
    const qrSvg = pairingUri ? renderQrSvg(pairingUri) : null;
    return {
      configured,
      source: creds.source,
      workerUrl: creds.workerUrl,
      maskedToken: creds.syncToken ? maskApiKey(creds.syncToken) : null,
      autoSync: config.autoSync === true,
      pairingUri,
      qrSvg,
      lastSyncedByProject: config.lastSyncedByProject ?? {}
    };
  }

  saveConfig(input: CloudSyncSaveInput): CloudSyncConfigSnapshot {
    const config = this.readConfig();
    const nextUrl = normalizeWorkerUrl(input.workerUrl);
    config.workerUrl = nextUrl;
    if (typeof input.autoSync === "boolean") {
      config.autoSync = input.autoSync;
    }
    this.writeConfig(config);

    if (typeof input.syncToken === "string" && input.syncToken.trim()) {
      this.writeSecret({
        version: 1,
        syncToken: input.syncToken.trim(),
        updatedAt: new Date().toISOString()
      });
    }
    return this.getSnapshot();
  }

  clearConfig(): CloudSyncConfigSnapshot {
    const config = this.readConfig();
    config.workerUrl = "";
    config.autoSync = false;
    this.writeConfig(config);
    try {
      rmSync(this.secretPath, { force: true });
    } catch {
      // ignore
    }
    return this.getSnapshot();
  }

  async testConnection(candidate?: { workerUrl?: string; syncToken?: string }): Promise<CloudSyncTestResult> {
    const current = this.resolveCredentials();
    const rawCandidateUrl = (candidate?.workerUrl ?? current.workerUrl).trim();
    const workerUrl = normalizeWorkerUrl(rawCandidateUrl);
    const syncToken = (candidate?.syncToken || current.syncToken).trim();
    if (!workerUrl) {
      return {
        ok: false,
        message: rawCandidateUrl
          ? "Worker 地址无效或不安全（公网地址必须使用 HTTPS）。"
          : "请先填写 Cloudflare Worker 地址。"
      };
    }
    if (!syncToken) return { ok: false, message: "请先填写同步密钥 (SYNC_TOKEN)。" };

    try {
      const res = await this.fetchImpl(`${workerUrl}/v1/verify`, {
        method: "GET",
        headers: { Authorization: `Bearer ${syncToken}` },
        signal: AbortSignal.timeout(15_000)
      });
      if (res.status === 401) {
        return { ok: false, message: "密钥无效（401），请核对 Worker 的 SYNC_TOKEN。" };
      }
      if (!res.ok) {
        return { ok: false, message: `连接失败（HTTP ${res.status}）` };
      }
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; projectCount?: number };
      if (!data.ok) return { ok: false, message: "服务端响应格式异常。" };
      const count = typeof data.projectCount === "number" ? data.projectCount : 0;
      return {
        ok: true,
        projectCount: count,
        message: `连接成功 · 云端已有 ${count} 个项目`
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? `网络异常：${error.message}` : "网络连接失败"
      };
    }
  }

  scheduleAutoSync(projectId: string): void {
    const config = this.readConfig();
    if (!config.autoSync) return;
    const creds = this.resolveCredentials();
    if (!creds.workerUrl || !creds.syncToken) return;

    const existing = this.pendingAutoSyncTimers.get(projectId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.pendingAutoSyncTimers.delete(projectId);
      void this.syncProject(projectId, { synthesizeMissingSpeech: false }).catch(() => undefined);
    }, AUTO_SYNC_DEBOUNCE_MS);
    this.pendingAutoSyncTimers.set(projectId, timer);
  }

  dispose(): void {
    for (const timer of this.pendingAutoSyncTimers.values()) clearTimeout(timer);
    this.pendingAutoSyncTimers.clear();
  }

  async syncProject(
    projectId: string,
    options?: { speechVoiceId?: string; synthesizeMissingSpeech?: boolean }
  ): Promise<CloudSyncProjectResult> {
    const running = this.activeSyncs.get(projectId);
    if (running) {
      this.queuedResyncProjects.add(projectId);
      return running;
    }

    const task = this.runProjectSync(projectId, options?.speechVoiceId, options?.synthesizeMissingSpeech !== false)
      .finally(() => {
        this.activeSyncs.delete(projectId);
        if (this.queuedResyncProjects.delete(projectId)) {
          this.scheduleAutoSync(projectId);
        }
      });
    this.activeSyncs.set(projectId, task);
    return task;
  }

  async deleteProjectFromCloud(projectId: string): Promise<{ ok: boolean; error?: string }> {
    const creds = this.resolveCredentials();
    if (!creds.workerUrl || !creds.syncToken) {
      return { ok: false, error: "云同步尚未配置。" };
    }
    try {
      const res = await this.fetchImpl(`${creds.workerUrl}/v1/projects/${encodeURIComponent(projectId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${creds.syncToken}` },
        signal: AbortSignal.timeout(15_000)
      });
      if (!res.ok) return { ok: false, error: `删除失败（HTTP ${res.status}）` };
      const config = this.readConfig();
      if (config.lastSyncedByProject && config.lastSyncedByProject[projectId]) {
        delete config.lastSyncedByProject[projectId];
        this.writeConfig(config);
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  private async runProjectSync(
    projectId: string,
    explicitVoiceId?: string,
    synthesizeMissingSpeech = true
  ): Promise<CloudSyncProjectResult> {
    const creds = this.resolveCredentials();
    if (!creds.workerUrl || !creds.syncToken) {
      const msg = "请先在「设置 → 云同步」中配置 Cloudflare Worker 地址与密钥。";
      this.emitProgress({ projectId, status: "error", message: msg });
      return { ok: false, error: msg };
    }

    this.emitProgress({ projectId, status: "scanning", message: "正在整理分镜素材..." });

    try {
      const detail = this.store.getProject(projectId);
      const storedConfig = this.readConfig();
      const liveVoiceId = (explicitVoiceId || this.getDefaultSpeechVoiceId() || "").trim();
      const voiceId = liveVoiceId || (storedConfig.lastSpeechVoiceId || "").trim();
      if (liveVoiceId && liveVoiceId !== storedConfig.lastSpeechVoiceId) {
        storedConfig.lastSpeechVoiceId = liveVoiceId;
        this.writeConfig(storedConfig);
      }
      const assetsById = new Map<string, ProjectAsset>();
      const audioAssets: ProjectAsset[] = [];
      for (const asset of detail.assets) {
        assetsById.set(asset.id, asset);
        if (asset.kind === "audio") audioAssets.push(asset);
      }

      const audioByShotNumber = buildAudioLookupByShotNumber(audioAssets);
      const blobsMap = new Map<string, BlobUploadItem>();
      const syncedShots: SyncedShot[] = [];
      let speechSynthesisDisabled = !synthesizeMissingSpeech;
      let synthesizedShotsCount = 0;

      const registerBlob = async (filePath: string, fileName: string, fallbackMime?: string): Promise<BlobUploadItem | null> => {
        if (!filePath || !existsSync(filePath)) return null;
        let stats;
        try {
          stats = statSync(filePath);
        } catch {
          return null;
        }
        if (!stats.isFile() || stats.size <= 0) return null;
        const hash = await this.hashFile(filePath, stats.mtimeMs, stats.size);
        const mimeType = inferMimeType(fileName || filePath, fallbackMime);
        const item: BlobUploadItem = {
          hash,
          filePath,
          fileName: fileName || basename(filePath),
          mimeType,
          fileSize: stats.size
        };
        if (!blobsMap.has(hash)) blobsMap.set(hash, item);
        return item;
      };

      const registerBufferBlob = (buffer: Buffer, fileName: string, mimeType = "audio/mpeg"): BlobUploadItem | null => {
        if (!buffer || buffer.byteLength <= 0) return null;
        const hash = createHash("sha256").update(buffer).digest("hex");
        const item: BlobUploadItem = {
          hash,
          buffer,
          fileName,
          mimeType,
          fileSize: buffer.byteLength
        };
        if (!blobsMap.has(hash)) blobsMap.set(hash, item);
        return item;
      };

      let fallbackCoverHash: string | null = null;
      let fallbackCoverMime: string | null = null;

      for (let i = 0; i < detail.rows.length; i += 1) {
        const row = detail.rows[i];
        const shotNumber = (row.shot || String(i + 1)).trim();
        const selectedAssetIds = resolveSelectedShotAssetIds(row);
        const syncedMedia: SyncedShotMedia[] = [];

        for (const assetId of selectedAssetIds) {
          const asset = assetsById.get(assetId);
          if (!asset || (asset.kind !== "image" && asset.kind !== "video")) continue;
          const filePath = this.store.resolveAssetPreviewPath(asset.id) || asset.localPath;
          const mediaBlob = await registerBlob(filePath, asset.name, asset.kind === "video" ? "video/mp4" : "image/jpeg");
          if (!mediaBlob) continue;

          let posterHash: string | null = null;
          let posterMimeType: string | null = null;
          if (asset.kind === "video") {
            const posterPath = this.store.resolveAssetPosterPath(asset.id);
            if (posterPath) {
              const posterBlob = await registerBlob(posterPath, basename(posterPath), "image/jpeg");
              if (posterBlob) {
                posterHash = posterBlob.hash;
                posterMimeType = posterBlob.mimeType;
              }
            }
          }

          if (!fallbackCoverHash) {
            if (asset.kind === "image") {
              fallbackCoverHash = mediaBlob.hash;
              fallbackCoverMime = mediaBlob.mimeType;
            } else if (posterHash) {
              fallbackCoverHash = posterHash;
              fallbackCoverMime = posterMimeType;
            }
          }

          syncedMedia.push({
            kind: asset.kind,
            hash: mediaBlob.hash,
            fileName: mediaBlob.fileName,
            mimeType: mediaBlob.mimeType,
            fileSize: mediaBlob.fileSize,
            posterHash,
            posterMimeType,
            hasEmbeddedAudio: asset.kind === "video" ? detectEmbeddedAudioInVideo(filePath, asset.name) : false
          });
        }

        // Resolve per-shot voiceover audio in strict accuracy order:
        //   1. Audio asset explicitly linked to this exact shot (asset.linkedShotId === row.id)
        //   2. Exact ElevenLabs voiceover for row.content (cached or synthesized on demand), matching Desktop Presentation
        //   3. Fallback: unlinked audio asset matched by shot number (only when 1 & 2 are unavailable)
        let syncedAudio: SyncedShotAudio | null = null;
        const spoken = getSpokenTextFromCell(row.content || "");
        const silentCue = isSilentNarrationCue(spoken);

        const linkedAudioAsset = audioAssets.find((a) => a.linkedShotId === row.id) ?? null;
        if (linkedAudioAsset) {
          const audioPath = this.store.resolveAssetPreviewPath(linkedAudioAsset.id) || linkedAudioAsset.localPath;
          const audioBlob = await registerBlob(audioPath, linkedAudioAsset.name, "audio/mpeg");
          if (audioBlob) {
            syncedAudio = {
              source: "project-asset",
              hash: audioBlob.hash,
              fileName: audioBlob.fileName,
              mimeType: audioBlob.mimeType,
              fileSize: audioBlob.fileSize
            };
          }
        }

        if (!syncedAudio && !silentCue && this.speech && voiceId && spoken) {
          const segments = splitTextIntoSpeechSegments(spoken);
          if (segments.length === 1) {
            let cachedPath = this.speech.getCachedSpeechFilePath(voiceId, segments[0]);
            if (!cachedPath && !speechSynthesisDisabled && typeof this.speech.synthesizeSpeechAudio === "function") {
              this.emitProgress({
                projectId,
                status: "scanning",
                message: `正在补全第 ${i + 1}/${detail.rows.length} 镜配音...`
              });
              const synth = await this.speech.synthesizeSpeechAudio({ text: segments[0], voiceId });
              if (synth.ok) {
                synthesizedShotsCount += 1;
                cachedPath = this.speech.getCachedSpeechFilePath(voiceId, segments[0]);
                if (!cachedPath) {
                  const audioBlob = registerBufferBlob(synth.audio, `voiceover-shot-${shotNumber}.mp3`, synth.contentType || "audio/mpeg");
                  if (audioBlob) {
                    syncedAudio = {
                      source: "elevenlabs-cache",
                      hash: audioBlob.hash,
                      fileName: audioBlob.fileName,
                      mimeType: audioBlob.mimeType,
                      fileSize: audioBlob.fileSize
                    };
                  }
                }
              } else if (synth.error === "not_configured" || synth.error === "invalid_key" || synth.error === "quota_exceeded") {
                speechSynthesisDisabled = true;
              }
            }
            if (!syncedAudio && cachedPath) {
              const audioBlob = await registerBlob(cachedPath, `voiceover-shot-${shotNumber}.mp3`, "audio/mpeg");
              if (audioBlob) {
                syncedAudio = {
                  source: "elevenlabs-cache",
                  hash: audioBlob.hash,
                  fileName: audioBlob.fileName,
                  mimeType: audioBlob.mimeType,
                  fileSize: audioBlob.fileSize
                };
              }
            }
          } else if (segments.length > 1) {
            const segmentBuffers: Buffer[] = [];
            let allSegmentsReady = true;
            for (const segment of segments) {
              const cachedPath = this.speech.getCachedSpeechFilePath(voiceId, segment);
              if (cachedPath && existsSync(cachedPath)) {
                segmentBuffers.push(readFileSync(cachedPath));
                continue;
              }
              if (!speechSynthesisDisabled && typeof this.speech.synthesizeSpeechAudio === "function") {
                this.emitProgress({
                  projectId,
                  status: "scanning",
                  message: `正在补全第 ${i + 1}/${detail.rows.length} 镜配音...`
                });
                const synth = await this.speech.synthesizeSpeechAudio({ text: segment, voiceId });
                if (synth.ok) {
                  synthesizedShotsCount += 1;
                  segmentBuffers.push(synth.audio);
                  continue;
                }
                if (synth.error === "not_configured" || synth.error === "invalid_key" || synth.error === "quota_exceeded") {
                  speechSynthesisDisabled = true;
                }
              }
              allSegmentsReady = false;
              break;
            }
            if (allSegmentsReady && segmentBuffers.length > 0) {
              const joined = joinMp3Buffers(segmentBuffers);
              const audioBlob = registerBufferBlob(joined, `voiceover-shot-${shotNumber}.mp3`, "audio/mpeg");
              if (audioBlob) {
                syncedAudio = {
                  source: "elevenlabs-cache",
                  hash: audioBlob.hash,
                  fileName: audioBlob.fileName,
                  mimeType: audioBlob.mimeType,
                  fileSize: audioBlob.fileSize
                };
              }
            }
          }
        }

        if (!syncedAudio && !silentCue) {
          const matchedAudioAsset = findFilenameMatchedAudioAsset(shotNumber, audioByShotNumber);
          if (matchedAudioAsset) {
            const audioPath = this.store.resolveAssetPreviewPath(matchedAudioAsset.id) || matchedAudioAsset.localPath;
            const audioBlob = await registerBlob(audioPath, matchedAudioAsset.name, "audio/mpeg");
            if (audioBlob) {
              syncedAudio = {
                source: "project-asset",
                hash: audioBlob.hash,
                fileName: audioBlob.fileName,
                mimeType: audioBlob.mimeType,
                fileSize: audioBlob.fileSize
              };
            }
          }
        }

        syncedShots.push({
          id: row.id,
          position: i + 1,
          shotNumber,
          scene: row.scene || "",
          duration: row.duration || "",
          content: row.content || "",
          note: row.note || "",
          generationMethod: extractGenerationMethod(row),
          media: syncedMedia,
          audio: syncedAudio
        });
      }
      void synthesizedShotsCount;

      // Optional project cover image
      let coverHash: string | null = null;
      let coverMimeType: string | null = null;
      const customCoverPath = this.store.resolveProjectCoverPath(projectId);
      if (customCoverPath) {
        const coverBlob = await registerBlob(customCoverPath, basename(customCoverPath), "image/jpeg");
        if (coverBlob) {
          coverHash = coverBlob.hash;
          coverMimeType = coverBlob.mimeType;
        }
      }
      if (!coverHash) {
        coverHash = fallbackCoverHash;
        coverMimeType = fallbackCoverMime;
      }

      // Step 1: Check missing blobs in batches of 400
      const allHashes = Array.from(blobsMap.keys());
      const missingHashes = await this.checkMissingBlobs(creds.workerUrl, creds.syncToken, allHashes);
      const reusedBlobs = allHashes.length - missingHashes.length;

      // Step 2: Upload missing blobs with bounded concurrency
      let uploadedCount = 0;
      const totalUploads = missingHashes.length;
      if (totalUploads > 0) {
        this.emitProgress({
          projectId,
          status: "uploading",
          current: 0,
          total: totalUploads,
          message: `正在上传增量素材 0/${totalUploads}...`
        });
        await runWithConcurrency(missingHashes, UPLOAD_CONCURRENCY, async (hash) => {
          const blob = blobsMap.get(hash);
          if (!blob) return;
          await this.uploadBlob(creds.workerUrl, creds.syncToken, blob);
          uploadedCount += 1;
          this.emitProgress({
            projectId,
            status: "uploading",
            current: uploadedCount,
            total: totalUploads,
            message: `正在上传增量素材 ${uploadedCount}/${totalUploads}...`
          });
        });
      }

      // Step 3: Commit storyboard manifest
      this.emitProgress({ projectId, status: "finalizing", message: "正在更新云端分镜清单..." });
      const manifestRes = await this.fetchImpl(`${creds.workerUrl}/v1/projects/${encodeURIComponent(projectId)}/storyboard`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${creds.syncToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          name: detail.project.name,
          icon: detail.project.icon,
          imageRatio: detail.imageRatio,
          coverHash,
          coverMimeType,
          updatedAt: detail.project.updatedAt,
          shots: syncedShots
        }),
        signal: AbortSignal.timeout(30_000)
      });

      if (!manifestRes.ok) {
        const text = await manifestRes.text().catch(() => "");
        throw new Error(`提交分镜清单失败（HTTP ${manifestRes.status}）${text ? `: ${text.slice(0, 120)}` : ""}`);
      }
      const manifestResult = (await manifestRes.json()) as {
        ok?: boolean;
        revision?: number;
        syncedAt?: string;
        shotCount?: number;
      };
      const syncedAt = manifestResult.syncedAt || new Date().toISOString();
      const revision = typeof manifestResult.revision === "number" ? manifestResult.revision : 1;

      const config = this.readConfig();
      config.lastSyncedByProject = {
        ...(config.lastSyncedByProject ?? {}),
        [projectId]: {
          syncedAt,
          revision,
          shotCount: syncedShots.length,
          uploadedBlobs: uploadedCount
        }
      };
      this.writeConfig(config);

      this.emitProgress({
        projectId,
        status: "synced",
        syncedAt,
        revision,
        message: uploadedCount > 0 ? `已同步 ${syncedShots.length} 镜（新传 ${uploadedCount} 个素材）` : `已同步 ${syncedShots.length} 镜（素材无变化）`
      });

      return {
        ok: true,
        projectId,
        revision,
        syncedAt,
        shotCount: syncedShots.length,
        uploadedBlobs: uploadedCount,
        reusedBlobs
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.emitProgress({ projectId, status: "error", message: msg });
      return { ok: false, error: msg };
    }
  }

  private async checkMissingBlobs(workerUrl: string, syncToken: string, hashes: string[]): Promise<string[]> {
    if (hashes.length === 0) return [];
    const missing: string[] = [];
    for (let i = 0; i < hashes.length; i += 400) {
      const batch = hashes.slice(i, i + 400);
      const res = await this.fetchImpl(`${workerUrl}/v1/blobs/check`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${syncToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ hashes: batch }),
        signal: AbortSignal.timeout(20_000)
      });
      if (!res.ok) throw new Error(`校验云端素材失败（HTTP ${res.status}）`);
      const data = (await res.json()) as { missing?: string[] };
      if (Array.isArray(data.missing)) missing.push(...data.missing);
    }
    return missing;
  }

  private async uploadBlob(workerUrl: string, syncToken: string, blob: BlobUploadItem): Promise<void> {
    if (blob.buffer) {
      const res = await this.fetchImpl(`${workerUrl}/v1/blobs/${blob.hash}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${syncToken}`,
          "Content-Type": blob.mimeType,
          "X-Mkboard-Mime": blob.mimeType
        },
        body: new Uint8Array(blob.buffer),
        signal: AbortSignal.timeout(120_000)
      });
      if (!res.ok) throw new Error(`上传素材 ${blob.fileName} 失败（HTTP ${res.status}）`);
      return;
    }
    if (!blob.filePath) {
      throw new Error(`上传素材 ${blob.fileName} 失败（缺少本地路径）`);
    }
    if (blob.fileSize <= MULTIPART_THRESHOLD_BYTES) {
      const bytes = readFileSync(blob.filePath);
      const res = await this.fetchImpl(`${workerUrl}/v1/blobs/${blob.hash}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${syncToken}`,
          "Content-Type": blob.mimeType,
          "X-Mkboard-Mime": blob.mimeType
        },
        body: bytes,
        signal: AbortSignal.timeout(120_000)
      });
      if (!res.ok) throw new Error(`上传素材 ${blob.fileName} 失败（HTTP ${res.status}）`);
      return;
    }

    // Large file (>= 50MB): R2 multipart upload
    const initRes = await this.fetchImpl(`${workerUrl}/v1/blobs/${blob.hash}/multipart/init`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${syncToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ mimeType: blob.mimeType }),
      signal: AbortSignal.timeout(20_000)
    });
    if (!initRes.ok) throw new Error(`初始化分片上传 ${blob.fileName} 失败（HTTP ${initRes.status}）`);
    const { uploadId } = (await initRes.json()) as { uploadId: string };
    const encodedUploadId = encodeURIComponent(uploadId);
    const parts: Array<{ partNumber: number; etag: string }> = [];

    const fd = openSync(blob.filePath, "r");
    try {
      let offset = 0;
      let partNumber = 1;
      while (offset < blob.fileSize) {
        const chunkLen = Math.min(MULTIPART_CHUNK_BYTES, blob.fileSize - offset);
        const chunk = Buffer.allocUnsafe(chunkLen);
        let bytesReadTotal = 0;
        while (bytesReadTotal < chunkLen) {
          const n = readSync(fd, chunk, bytesReadTotal, chunkLen - bytesReadTotal, offset + bytesReadTotal);
          if (n <= 0) break;
          bytesReadTotal += n;
        }
        const payload = bytesReadTotal === chunkLen ? chunk : chunk.subarray(0, bytesReadTotal);
        const partRes = await this.fetchImpl(`${workerUrl}/v1/blobs/${blob.hash}/multipart/${encodedUploadId}/part/${partNumber}`, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${syncToken}`,
            "Content-Type": "application/octet-stream"
          },
          body: payload,
          signal: AbortSignal.timeout(120_000)
        });
        if (!partRes.ok) throw new Error(`分片 ${partNumber} 上传失败（HTTP ${partRes.status}）`);
        const partJson = (await partRes.json()) as { partNumber: number; etag: string };
        parts.push({ partNumber: partJson.partNumber, etag: partJson.etag });
        offset += bytesReadTotal;
        partNumber += 1;
      }

      const completeRes = await this.fetchImpl(`${workerUrl}/v1/blobs/${blob.hash}/multipart/${encodedUploadId}/complete`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${syncToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ parts }),
        signal: AbortSignal.timeout(30_000)
      });
      if (!completeRes.ok) throw new Error(`合并分片失败（HTTP ${completeRes.status}）`);
    } catch (error) {
      await this.fetchImpl(`${workerUrl}/v1/blobs/${blob.hash}/multipart/${encodedUploadId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${syncToken}` }
      }).catch(() => undefined);
      throw error;
    } finally {
      closeSync(fd);
    }
  }

  private async hashFile(filePath: string, mtimeMs: number, size: number): Promise<string> {
    const cached = this.hashCache.get(filePath);
    if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
      return cached.hash;
    }
    const hash = await new Promise<string>((resolve, reject) => {
      const hasher = createHash("sha256");
      const stream = createReadStream(filePath);
      stream.on("data", (chunk) => hasher.update(chunk));
      stream.on("error", reject);
      stream.on("end", () => resolve(hasher.digest("hex")));
    });
    this.hashCache.set(filePath, { mtimeMs, size, hash });
    return hash;
  }

  private readConfig(): StoredCloudSyncConfig {
    if (!existsSync(this.configPath)) return { version: 1 };
    try {
      const parsed = JSON.parse(readFileSync(this.configPath, "utf8")) as Partial<StoredCloudSyncConfig>;
      return {
        version: 1,
        workerUrl: typeof parsed.workerUrl === "string" ? parsed.workerUrl : "",
        autoSync: parsed.autoSync === true,
        lastSpeechVoiceId: typeof parsed.lastSpeechVoiceId === "string" ? parsed.lastSpeechVoiceId : "",
        lastSyncedByProject: parsed.lastSyncedByProject && typeof parsed.lastSyncedByProject === "object" ? parsed.lastSyncedByProject : {}
      };
    } catch {
      return { version: 1 };
    }
  }

  private writeConfig(config: StoredCloudSyncConfig): void {
    mkdirSync(dirname(this.configPath), { recursive: true });
    const tmp = `${this.configPath}.tmp`;
    writeFileSync(tmp, JSON.stringify(config, null, 2), "utf8");
    renameSync(tmp, this.configPath);
  }

  private readSecret(): StoredCloudSyncSecret {
    if (!existsSync(this.secretPath)) return { version: 1 };
    try {
      const parsed = JSON.parse(readFileSync(this.secretPath, "utf8")) as Partial<StoredCloudSyncSecret>;
      return {
        version: 1,
        syncToken: typeof parsed.syncToken === "string" ? parsed.syncToken : "",
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : undefined
      };
    } catch {
      return { version: 1 };
    }
  }

  private writeSecret(secret: StoredCloudSyncSecret): void {
    mkdirSync(this.secretsDir, { recursive: true });
    try {
      chmodSync(this.secretsDir, 0o700);
    } catch {
      // ignore on Windows
    }
    const tmp = `${this.secretPath}.tmp`;
    writeFileSync(tmp, JSON.stringify(secret, null, 2), { encoding: "utf8", mode: 0o600 });
    renameSync(tmp, this.secretPath);
    try {
      chmodSync(this.secretPath, 0o600);
    } catch {
      // ignore on Windows
    }
  }
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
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
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function normalizeWorkerUrl(raw: string): string {
  const trimmed = (raw || "").trim();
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

function resolveSelectedShotAssetIds(row: StoryboardRow): string[] {
  if (Array.isArray(row.imageAssetIds) && row.imageAssetIds.length > 0) {
    return Array.from(new Set(row.imageAssetIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)));
  }
  if (typeof row.imageAssetId === "string" && row.imageAssetId.trim()) {
    return [row.imageAssetId.trim()];
  }
  return [];
}

function extractGenerationMethod(row: StoryboardRow): string | undefined {
  const values = row.customValues;
  if (!values) return undefined;
  const candidate = values["custom-3"];
  return typeof candidate === "string" && candidate.trim() ? candidate.trim() : undefined;
}

function inferEmbeddedAudio(fileName: string): boolean {
  return /(?:含配音|带配音|with[-_\s]?audio|voiced|dubbed)/i.test(fileName);
}

/**
 * Stage-direction-only pause cues such as "〔停口播 7 秒〕伦敦街头拦车..." mean the shot
 * intentionally pauses voiceover (usually to let real embedded footage audio play).
 */
export function isSilentNarrationCue(text: string): boolean {
  return /^\s*(?:〔|\[|【|（|\()\s*(?:停口播|暂停口播|无口播|留白|mute\s*narration|pause\s*narration|no\s*narration)/iu.test(
    text || ""
  );
}

/**
 * Inspect top-level ISO-BMFF / QuickTime container boxes and check whether `moov` contains
 * an audio track handler (`hdlr` -> `soun`). Skips `mdat` payloads so even multi-GB 4K clips
 * are inspected in <1 ms with zero external binaries.
 */
export function detectEmbeddedAudioInVideo(filePath: string, fileName: string): boolean {
  if (inferEmbeddedAudio(fileName)) return true;
  if (!filePath || !existsSync(filePath)) return false;
  const ext = extname(filePath || fileName).toLowerCase();
  if (ext !== ".mp4" && ext !== ".m4v" && ext !== ".mov") return false;
  let fd: number | null = null;
  try {
    const fileSize = statSync(filePath).size;
    if (fileSize < 16) return false;
    fd = openSync(filePath, "r");
    const header = Buffer.allocUnsafe(16);
    let offset = 0;
    let guard = 0;
    while (offset + 8 <= fileSize && guard < 256) {
      guard += 1;
      const readBytes = readSync(fd, header, 0, Math.min(16, fileSize - offset), offset);
      if (readBytes < 8) break;
      let boxSize = header.readUInt32BE(0);
      const boxType = header.toString("latin1", 4, 8);
      let headerSize = 8;
      if (boxSize === 1) {
        if (readBytes < 16) break;
        const bigSize = Number(header.readBigUInt64BE(8));
        if (!Number.isFinite(bigSize) || bigSize < 16) break;
        boxSize = bigSize;
        headerSize = 16;
      } else if (boxSize === 0) {
        boxSize = fileSize - offset;
      }
      if (boxSize < headerSize) break;
      if (boxType === "moov") {
        const moovLen = Math.min(boxSize - headerSize, 8 * 1024 * 1024);
        if (moovLen <= 0) return false;
        const moovBuf = Buffer.allocUnsafe(moovLen);
        let loaded = 0;
        while (loaded < moovLen) {
          const n = readSync(fd, moovBuf, loaded, moovLen - loaded, offset + headerSize + loaded);
          if (n <= 0) break;
          loaded += n;
        }
        return moovHasAudioTrack(moovBuf.subarray(0, loaded));
      }
      offset += boxSize;
    }
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
  return false;
}

function moovHasAudioTrack(moov: Buffer): boolean {
  // Scan container boxes recursively for hdlr boxes whose handler_type === 'soun'
  const containers = new Set(["trak", "mdia", "edts", "udta"]);
  const stack: Array<{ start: number; end: number }> = [{ start: 0, end: moov.byteLength }];
  let guard = 0;
  while (stack.length > 0 && guard < 4096) {
    guard += 1;
    const range = stack.pop()!;
    let pos = range.start;
    while (pos + 8 <= range.end) {
      let size = moov.readUInt32BE(pos);
      const type = moov.toString("latin1", pos + 4, pos + 8);
      let headerSize = 8;
      if (size === 1) {
        if (pos + 16 > range.end) break;
        size = Number(moov.readBigUInt64BE(pos + 8));
        headerSize = 16;
      } else if (size === 0) {
        size = range.end - pos;
      }
      if (!Number.isFinite(size) || size < headerSize || pos + size > range.end) break;
      if (type === "hdlr") {
        // FullBox: 4-byte version/flags + 4-byte pre_defined + 4-byte handler_type
        const handlerOffset = pos + headerSize + 8;
        if (handlerOffset + 4 <= pos + size && moov.toString("latin1", handlerOffset, handlerOffset + 4) === "soun") {
          return true;
        }
      } else if (containers.has(type)) {
        stack.push({ start: pos + headerSize, end: pos + size });
      }
      pos += size;
    }
  }
  return false;
}

function joinMp3Buffers(chunks: Buffer[]): Buffer {
  if (chunks.length <= 1) return chunks[0] ?? Buffer.alloc(0);
  return Buffer.concat(
    chunks.map((chunk, index) => {
      let start = 0;
      let end = chunk.byteLength;
      if (index > 0 && chunk.byteLength >= 10 && chunk.toString("latin1", 0, 3) === "ID3") {
        const size = ((chunk[6] & 0x7f) << 21) | ((chunk[7] & 0x7f) << 14) | ((chunk[8] & 0x7f) << 7) | (chunk[9] & 0x7f);
        const footer = (chunk[5] & 0x10) !== 0 ? 10 : 0;
        start = Math.min(chunk.byteLength, 10 + size + footer);
      }
      if (index < chunks.length - 1 && end - start >= 128 && chunk.toString("latin1", end - 128, end - 125) === "TAG") {
        end -= 128;
      }
      return chunk.subarray(start, end);
    })
  );
}

/**
 * Extract numeric shot number and optional revision suffix from audio asset file names such as:
 *   配音-镜头03.mp3 -> { shotNum: 3, revision: 0 }
 *   配音-镜头15-2.mp3 -> { shotNum: 15, revision: 2 }
 *   shot_07-1.wav -> { shotNum: 7, revision: 1 }
 */
export function parseAudioShotKey(fileName: string): { shotNum: number; revision: number } | null {
  const stem = fileName.replace(/\.[^.]+$/, "");
  // Exclude full-film audio tracks (e.g. 全片配音-...)
  if (/全片|full[-_\s]?(?:audio|voiceover|film)/i.test(stem)) return null;
  const match = /(?:镜头|镜|shot|s|scene)[-_\s#]*0*(\d+)(?:[-_\s]+v?(\d+))?/i.exec(stem);
  if (!match) return null;
  const shotNum = Number.parseInt(match[1], 10);
  const revision = match[2] ? Number.parseInt(match[2], 10) : 0;
  if (!Number.isFinite(shotNum) || shotNum <= 0) return null;
  return { shotNum, revision: Number.isFinite(revision) ? revision : 0 };
}

function buildAudioLookupByShotNumber(audioAssets: ProjectAsset[]): Map<number, ProjectAsset> {
  const bestByShot = new Map<number, { asset: ProjectAsset; revision: number }>();
  for (const asset of audioAssets) {
    const parsed = parseAudioShotKey(asset.name);
    if (!parsed) continue;
    const prev = bestByShot.get(parsed.shotNum);
    if (
      !prev ||
      parsed.revision > prev.revision ||
      (parsed.revision === prev.revision && asset.importedAt.localeCompare(prev.asset.importedAt) > 0)
    ) {
      bestByShot.set(parsed.shotNum, { asset, revision: parsed.revision });
    }
  }
  const map = new Map<number, ProjectAsset>();
  for (const [num, entry] of bestByShot.entries()) map.set(num, entry.asset);
  return map;
}

function findFilenameMatchedAudioAsset(
  shotNumber: string,
  audioByShotNumber: Map<number, ProjectAsset>
): ProjectAsset | null {
  const parsedShotNum = Number.parseInt(shotNumber.replace(/[^\d]/g, ""), 10);
  if (Number.isFinite(parsedShotNum) && parsedShotNum > 0) {
    return audioByShotNumber.get(parsedShotNum) ?? null;
  }
  return null;
}

function inferMimeType(fileName: string, fallback = "application/octet-stream"): string {
  const ext = extname(fileName).toLowerCase();
  switch (ext) {
    case ".mp4":
    case ".m4v":
      return "video/mp4";
    case ".mov":
      return "video/quicktime";
    case ".webm":
      return "video/webm";
    case ".mkv":
      return "video/x-matroska";
    case ".mp3":
      return "audio/mpeg";
    case ".wav":
      return "audio/wav";
    case ".m4a":
    case ".aac":
      return "audio/mp4";
    case ".ogg":
      return "audio/ogg";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".avif":
      return "image/avif";
    default:
      return fallback;
  }
}

async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}
