import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  CloudSyncService,
  detectEmbeddedAudioInVideo,
  isSilentNarrationCue,
  normalizeWorkerUrl,
  parseAudioShotKey
} from "../src/main/cloud-sync.ts";

class InMemorySyncServer {
  constructor(token) {
    this.token = token;
    this.blobs = new Map();
    this.manifests = new Map();
    this.revisions = new Map();
    this.uploadCalls = 0;
  }

  fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const headers = new Headers(init.headers || {});
    if (headers.get("Authorization") !== `Bearer ${this.token}`) {
      return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), { status: 401 });
    }
    const method = (init.method || "GET").toUpperCase();
    const path = url.pathname;

    if (method === "GET" && path === "/v1/verify") {
      return new Response(JSON.stringify({ ok: true, projectCount: this.manifests.size }), { status: 200 });
    }
    if (method === "POST" && path === "/v1/blobs/check") {
      const { hashes } = JSON.parse(String(init.body || "{}"));
      const existing = hashes.filter((h) => this.blobs.has(h));
      const missing = hashes.filter((h) => !this.blobs.has(h));
      return new Response(JSON.stringify({ ok: true, existing, missing }), { status: 200 });
    }
    const blobPut = /^\/v1\/blobs\/([a-f0-9]{64})$/.exec(path);
    if (method === "PUT" && blobPut) {
      this.uploadCalls += 1;
      const bytes = Buffer.from(init.body);
      this.blobs.set(blobPut[1], {
        bytes,
        mimeType: headers.get("Content-Type") || "application/octet-stream"
      });
      return new Response(JSON.stringify({ ok: true, hash: blobPut[1], size: bytes.byteLength }), { status: 200 });
    }
    const manifestPut = /^\/v1\/projects\/([^/]+)\/storyboard$/.exec(path);
    if (method === "PUT" && manifestPut) {
      const projectId = decodeURIComponent(manifestPut[1]);
      const body = JSON.parse(String(init.body || "{}"));
      const rev = (this.revisions.get(projectId) ?? 0) + 1;
      this.revisions.set(projectId, rev);
      this.manifests.set(projectId, body);
      return new Response(
        JSON.stringify({ ok: true, projectId, revision: rev, syncedAt: new Date().toISOString(), shotCount: body.shots.length }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ ok: false, error: "not_found" }), { status: 404 });
  };
}

test("parseAudioShotKey parses Chinese/English shot audio names and ignores full-film audio", () => {
  assert.deepEqual(parseAudioShotKey("配音-镜头03.mp3"), { shotNum: 3, revision: 0 });
  assert.deepEqual(parseAudioShotKey("配音-镜头15-2.mp3"), { shotNum: 15, revision: 2 });
  assert.deepEqual(parseAudioShotKey("shot_07-1.wav"), { shotNum: 7, revision: 1 });
  assert.equal(parseAudioShotKey("全片配音-Jerry-eleven_v4-4.mp3"), null);
});

test("normalizeWorkerUrl enforces HTTPS for public domains and strips embedded credentials", () => {
  assert.equal(normalizeWorkerUrl("https://sync.example.com/"), "https://sync.example.com");
  assert.equal(normalizeWorkerUrl("sync.example.com/v1/"), "https://sync.example.com/v1");
  assert.equal(normalizeWorkerUrl("http://sync.example.com"), "");
  assert.equal(normalizeWorkerUrl("https://user:pass@sync.example.com"), "");
  assert.equal(normalizeWorkerUrl("http://127.0.0.1:8787/"), "http://127.0.0.1:8787");
  assert.equal(normalizeWorkerUrl("http://192.168.1.20:8787"), "http://192.168.1.20:8787");
  assert.equal(normalizeWorkerUrl("http://100.88.1.2:8787"), "http://100.88.1.2:8787");
});

test("CloudSyncService syncs only active shot media, posters, matched audio & ElevenLabs cache, and deduplicates on resync", async () => {
  const root = mkdtempSync(join(tmpdir(), "mkboard-cloud-sync-test-"));
  try {
    const dataDir = join(root, "userData");
    const assetsDir = join(root, "assets");
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(assetsDir, { recursive: true });

    const video1Path = join(assetsDir, "B-ROLL-镜头01-含配音-3.mp4");
    const poster1Path = join(assetsDir, "B-ROLL-镜头01-poster.jpg");
    const unusedOldVideoPath = join(assetsDir, "B-ROLL-镜头01-含配音-1.mp4");
    const audio1OldPath = join(assetsDir, "配音-镜头01.mp3");
    const audio1NewPath = join(assetsDir, "配音-镜头01-2.mp3");
    const elCachedPath = join(assetsDir, "el-cache-shot2.mp3");

    writeFileSync(video1Path, Buffer.from("fake-mp4-v3-content"));
    writeFileSync(poster1Path, Buffer.from("fake-jpg-poster"));
    writeFileSync(unusedOldVideoPath, Buffer.from("OLD-UNUSED-TAKE-SHOULD-NOT-UPLOAD"));
    writeFileSync(audio1OldPath, Buffer.from("old-audio-take"));
    writeFileSync(audio1NewPath, Buffer.from("new-audio-take-v2"));
    writeFileSync(elCachedPath, Buffer.from("elevenlabs-cached-mp3-shot2"));

    const server = new InMemorySyncServer("secret-token-xyz");
    const storeAdapter = {
      getProject: () => ({
        project: {
          id: "proj-1",
          kind: "user",
          name: "测试分镜项目",
          icon: "film",
          templateId: "t1",
          tasteId: "",
          imageRatio: "16:9",
          localPath: root,
          createdAt: "2026-11-23T00:00:00Z",
          updatedAt: "2026-11-23T01:00:00Z"
        },
        scriptHtml: "<p>script</p>",
        imageRatio: "16:9",
        columns: [],
        rows: [
          {
            id: "shot-1",
            shot: "1",
            scene: "B-ROLL",
            duration: "10.5",
            content: "第一镜口播台词",
            note: "4K 实录",
            imageAssetIds: ["asset-video-v3"],
            customValues: { "custom-3": "自定义" }
          },
          {
            id: "shot-2",
            shot: "2",
            scene: "A-ROLL",
            duration: "5.0",
            content: "第二镜真人出镜台词",
            note: "留空口播位",
            imageAssetIds: [],
            customValues: {}
          }
        ],
        assets: [
          { id: "asset-video-v3", name: "B-ROLL-镜头01-含配音-3.mp4", kind: "video", sizeLabel: "1KB", localPath: video1Path, indexedPath: "", previewUrl: "", linkedShot: "1", importedAt: "2026-11-23T01:00:00Z" },
          { id: "asset-video-old", name: "B-ROLL-镜头01-含配音-1.mp4", kind: "video", sizeLabel: "1KB", localPath: unusedOldVideoPath, indexedPath: "", previewUrl: "", linkedShot: "", importedAt: "2026-11-23T00:10:00Z" },
          { id: "asset-audio-old", name: "配音-镜头01.mp3", kind: "audio", sizeLabel: "1KB", localPath: audio1OldPath, indexedPath: "", previewUrl: "", linkedShot: "", importedAt: "2026-11-23T00:10:00Z" },
          { id: "asset-audio-new", name: "配音-镜头01-2.mp3", kind: "audio", sizeLabel: "1KB", localPath: audio1NewPath, indexedPath: "", previewUrl: "", linkedShot: "", importedAt: "2026-11-23T00:20:00Z" }
        ],
        storyboardSkill: null,
        taste: null,
        agentConversations: [],
        activeAgentConversationId: "",
        agentMessages: []
      }),
      resolveAssetPreviewPath: (id) =>
        ({
          "asset-video-v3": video1Path,
          "asset-video-old": unusedOldVideoPath,
          "asset-audio-old": audio1OldPath,
          "asset-audio-new": audio1NewPath
        })[id] || null,
      resolveAssetPosterPath: (id) => (id === "asset-video-v3" ? poster1Path : null),
      resolveProjectCoverPath: () => null
    };

    const speechAdapter = {
      getCachedSpeechFilePath: (voiceId, text) => (voiceId === "voice-1" && text === "第二镜真人出镜台词" ? elCachedPath : null)
    };

    const service = new CloudSyncService({
      dataDir,
      store: storeAdapter,
      speech: speechAdapter,
      getDefaultSpeechVoiceId: () => "voice-1",
      fetchImpl: server.fetch,
      env: {}
    });

    const snap = service.saveConfig({ workerUrl: "https://sync.test.workers.dev/", syncToken: "secret-token-xyz", autoSync: true });
    assert.equal(snap.configured, true);
    assert.equal(snap.workerUrl, "https://sync.test.workers.dev");
    assert.ok(snap.pairingUri?.startsWith("mkboard-sync://pair?"));
    assert.ok(snap.qrSvg?.includes("<svg"));

    const testRes = await service.testConnection();
    assert.equal(testRes.ok, true);

    // First sync: uploads video v3 + poster + audio v2 + elevenlabs cache = 4 blobs (skips unused old video & old audio!)
    const first = await service.syncProject("proj-1");
    assert.equal(first.ok, true);
    assert.equal(first.uploadedBlobs, 4);
    assert.equal(first.reusedBlobs, 0);
    assert.equal(server.uploadCalls, 4);

    const unusedHash = createHash("sha256").update("OLD-UNUSED-TAKE-SHOULD-NOT-UPLOAD").digest("hex");
    assert.equal(server.blobs.has(unusedHash), false, "Unused historical takes must NOT be uploaded");

    const savedManifest = server.manifests.get("proj-1");
    assert.equal(savedManifest.shots.length, 2);
    assert.equal(savedManifest.shots[0].media[0].hasEmbeddedAudio, true);
    assert.equal(savedManifest.shots[0].audio.fileName, "配音-镜头01-2.mp3");
    assert.equal(savedManifest.shots[1].audio.source, "elevenlabs-cache");

    // Second sync with unchanged media: 0 uploads, 4 reused!
    const second = await service.syncProject("proj-1");
    assert.equal(second.ok, true);
    assert.equal(second.uploadedBlobs, 0);
    assert.equal(second.reusedBlobs, 4);
    assert.equal(second.revision, 2);
    assert.equal(server.uploadCalls, 4);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("CloudSyncService prioritizes linked asset > exact ElevenLabs speech (auto-synthesizing missing) > unlinked filename match, and skips silent cues", async () => {
  const root = mkdtempSync(join(tmpdir(), "mkboard-cloud-sync-priority-"));
  try {
    const dataDir = join(root, "userData");
    const assetsDir = join(root, "assets");
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(assetsDir, { recursive: true });

    const staleShot1Path = join(assetsDir, "shot01.wav");
    const staleShot2Path = join(assetsDir, "shot02.wav");
    const linkedShot3Path = join(assetsDir, "custom-linked-voice.mp3");
    const elCachedShot1Path = join(assetsDir, "el-shot1.mp3");

    writeFileSync(staleShot1Path, Buffer.from("stale-unlinked-shot01-from-old-draft"));
    writeFileSync(staleShot2Path, Buffer.from("stale-unlinked-shot02-from-old-draft"));
    writeFileSync(linkedShot3Path, Buffer.from("explicitly-linked-shot3-audio"));
    writeFileSync(elCachedShot1Path, Buffer.from("exact-elevenlabs-shot1-audio"));

    const server = new InMemorySyncServer("secret-token-priority");
    const synthCalls = [];
    const storeAdapter = {
      getProject: () => ({
        project: {
          id: "proj-priority",
          kind: "user",
          name: "音画对齐测试项目",
          icon: "film",
          templateId: "t1",
          tasteId: "",
          imageRatio: "9:16",
          localPath: root,
          createdAt: "2026-12-28T00:00:00Z",
          updatedAt: "2026-12-28T01:00:00Z"
        },
        scriptHtml: "<p>script</p>",
        imageRatio: "9:16",
        columns: [],
        rows: [
          {
            id: "shot-1",
            shot: "1",
            scene: "B-ROLL",
            duration: "8",
            content: "第一镜最新脚本台词",
            note: "",
            imageAssetIds: [],
            customValues: {}
          },
          {
            id: "shot-2",
            shot: "2",
            scene: "B-ROLL",
            duration: "6",
            content: "第二镜尚未缓存的台词",
            note: "",
            imageAssetIds: [],
            customValues: {}
          },
          {
            id: "shot-3",
            shot: "3",
            scene: "A-ROLL",
            duration: "5",
            content: "第三镜绑定了自定义录音",
            note: "",
            imageAssetIds: [],
            customValues: {}
          },
          {
            id: "shot-4",
            shot: "4",
            scene: "B-ROLL",
            duration: "7",
            content: "〔停口播 7 秒〕伦敦街头拦车，听原声对话",
            note: "",
            imageAssetIds: [],
            customValues: {}
          }
        ],
        assets: [
          { id: "a-stale-1", name: "shot01.wav", kind: "audio", sizeLabel: "1KB", localPath: staleShot1Path, indexedPath: "", previewUrl: "", linkedShot: "", linkedShotId: null, importedAt: "2026-12-19T00:00:00Z" },
          { id: "a-stale-2", name: "shot02.wav", kind: "audio", sizeLabel: "1KB", localPath: staleShot2Path, indexedPath: "", previewUrl: "", linkedShot: "", linkedShotId: null, importedAt: "2026-12-19T00:00:00Z" },
          { id: "a-linked-3", name: "custom-linked-voice.mp3", kind: "audio", sizeLabel: "1KB", localPath: linkedShot3Path, indexedPath: "", previewUrl: "", linkedShot: "3", linkedShotId: "shot-3", importedAt: "2026-12-28T00:00:00Z" }
        ],
        storyboardSkill: null,
        taste: null,
        agentConversations: [],
        activeAgentConversationId: "",
        agentMessages: []
      }),
      resolveAssetPreviewPath: (id) =>
        ({
          "a-stale-1": staleShot1Path,
          "a-stale-2": staleShot2Path,
          "a-linked-3": linkedShot3Path
        })[id] || null,
      resolveAssetPosterPath: () => null,
      resolveProjectCoverPath: () => null
    };

    const speechAdapter = {
      getCachedSpeechFilePath: (voiceId, text) =>
        voiceId === "voice-yihui" && text === "第一镜最新脚本台词" ? elCachedShot1Path : null,
      synthesizeSpeechAudio: async ({ voiceId, text }) => {
        synthCalls.push({ voiceId, text });
        return {
          ok: true,
          audio: Buffer.from(`synthesized:${voiceId}:${text}`),
          contentType: "audio/mpeg",
          cached: false
        };
      }
    };

    const service = new CloudSyncService({
      dataDir,
      store: storeAdapter,
      speech: speechAdapter,
      getDefaultSpeechVoiceId: () => "voice-yihui",
      fetchImpl: server.fetch,
      env: {}
    });

    service.saveConfig({ workerUrl: "https://sync.test.workers.dev", syncToken: "secret-token-priority" });
    const res = await service.syncProject("proj-priority");
    assert.equal(res.ok, true);

    const manifest = server.manifests.get("proj-priority");
    // Shot 1: exact ElevenLabs cache wins over stale unlinked shot01.wav!
    assert.equal(manifest.shots[0].audio.source, "elevenlabs-cache");
    assert.equal(manifest.shots[0].audio.fileName, "voiceover-shot-1.mp3");
    // Shot 2: missing cache gets auto-synthesized and beats stale unlinked shot02.wav!
    assert.equal(manifest.shots[1].audio.source, "elevenlabs-cache");
    assert.equal(manifest.shots[1].audio.fileName, "voiceover-shot-2.mp3");
    assert.deepEqual(synthCalls, [{ voiceId: "voice-yihui", text: "第二镜尚未缓存的台词" }]);
    // Shot 3: explicitly linked asset wins over ElevenLabs!
    assert.equal(manifest.shots[2].audio.source, "project-asset");
    assert.equal(manifest.shots[2].audio.fileName, "custom-linked-voice.mp3");
    // Shot 4: silent narration cue skips TTS so embedded footage audio plays!
    assert.equal(manifest.shots[3].audio, null);
    assert.equal(isSilentNarrationCue("〔停口播 7 秒〕伦敦街头拦车"), true);
    assert.equal(isSilentNarrationCue("正常口播内容"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("detectEmbeddedAudioInVideo detects MP4 moov/soun audio tracks without external binaries", () => {
  const root = mkdtempSync(join(tmpdir(), "mkboard-mp4-probe-"));
  try {
    const makeBox = (type, payload) => {
      const buf = Buffer.alloc(8 + payload.byteLength);
      buf.writeUInt32BE(buf.byteLength, 0);
      buf.write(type, 4, 4, "latin1");
      payload.copy(buf, 8);
      return buf;
    };
    const makeHdlr = (handlerType) => {
      const payload = Buffer.alloc(16);
      payload.write(handlerType, 8, 4, "latin1");
      return makeBox("hdlr", payload);
    };
    const videoOnlyMp4 = join(root, "silent-broll.mp4");
    const withAudioMp4 = join(root, "street-clip.mp4");
    writeFileSync(
      videoOnlyMp4,
      Buffer.concat([
        makeBox("ftyp", Buffer.from("isom")),
        makeBox("mdat", Buffer.alloc(32)),
        makeBox("moov", makeBox("trak", makeBox("mdia", makeHdlr("vide"))))
      ])
    );
    writeFileSync(
      withAudioMp4,
      Buffer.concat([
        makeBox("ftyp", Buffer.from("isom")),
        makeBox("mdat", Buffer.alloc(32)),
        makeBox(
          "moov",
          Buffer.concat([
            makeBox("trak", makeBox("mdia", makeHdlr("vide"))),
            makeBox("trak", makeBox("mdia", makeHdlr("soun")))
          ])
        )
      ])
    );
    assert.equal(detectEmbeddedAudioInVideo(videoOnlyMp4, "silent-broll.mp4"), false);
    assert.equal(detectEmbeddedAudioInVideo(withAudioMp4, "street-clip.mp4"), true);
    assert.equal(detectEmbeddedAudioInVideo("", "clip-含配音.mp4"), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
