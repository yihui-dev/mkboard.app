import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { fetchStoryboard, formatDurationLabel, parseAspectRatio, withAuthQuery } from "../api";
import { InlineVideoPlayer, type InlineVideoPlayerHandle } from "../components/InlineVideoPlayer";
import { SyncedAudioController, type SyncedAudioHandle } from "../components/VoiceoverBar";
import {
  DEFAULT_PLAYBACK_RATE,
  INITIAL_SHOT_STREAM_STATE,
  PLAYBACK_RATES,
  computeCombinedTimeline,
  computeSeekTargets,
  createInitialShotStreamState,
  fitMediaBox,
  formatClockSeconds,
  formatPlaybackRateLabel,
  isShotPlaybackComplete,
  resolveActiveShotStreamState,
  resolveFallbackShotDurationMs,
  resolveResumeAction,
  resolveShotPlaybackPlan,
  shouldAutoAdvanceAfterCompletion,
  shouldStreamsStartTogether,
  type PlaybackRate,
  type ShotStreamState
} from "../lib/playback-sync";
import { loadAutoAdvance, loadPlaybackRate, saveAutoAdvance, savePlaybackRate } from "../storage";
import { colors, radius } from "../theme";
import type { SyncConnection, SyncedProjectSummary, SyncedShot, SyncedStoryboard } from "../types";

interface StoryboardScreenProps {
  connection: SyncConnection;
  project: SyncedProjectSummary;
  onBack: () => void;
}

const STREAM_READY_TIMEOUT_MS = 4000;
const TIMED_CARD_TICK_MS = 100;

function buildShotKey(shot: SyncedShot | null, shotIndex = 0, mediaIndex = 0): string {
  if (!shot) return "empty";
  const media = shot.media[mediaIndex] ?? shot.media[0] ?? null;
  return `${shotIndex}:${shot.id}:${media?.hash ?? "nomedia"}:${shot.audio?.hash ?? "noaudio"}`;
}

export function StoryboardScreen({ connection, project, onBack }: StoryboardScreenProps) {
  const { width, height } = useWindowDimensions();
  // Foldable unfolded (~700-900dp wide) or landscape tablet -> split 2-column MkBoard layout
  const isWide = width >= 580 || (width > height && width >= 500);

  const [storyboard, setStoryboard] = useState<SyncedStoryboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [mediaIdx, setMediaIdx] = useState(0);

  // Unified playback state: isPlaying strictly controls BOTH video & audio
  const [isPlaying, setIsPlaying] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(DEFAULT_PLAYBACK_RATE);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [shotSheetOpen, setShotSheetOpen] = useState(false);
  const [scriptExpanded, setScriptExpanded] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const [streamState, setStreamState] = useState<ShotStreamState>(INITIAL_SHOT_STREAM_STATE);
  const [readyWaitTimedOut, setReadyWaitTimedOut] = useState(false);
  const [scrubberWidth, setScrubberWidth] = useState(0);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  const listRef = useRef<FlatList<SyncedShot>>(null);
  const stripRef = useRef<FlatList<SyncedShot>>(null);
  const videoRef = useRef<InlineVideoPlayerHandle>(null);
  const audioRef = useRef<SyncedAudioHandle>(null);
  const initialAutoStartedRef = useRef(false);
  const completionHandledShotKeyRef = useRef<string | null>(null);

  // Load persisted playback preferences once
  useEffect(() => {
    void loadPlaybackRate().then((rate) => setPlaybackRate(rate));
    void loadAutoAdvance().then((enabled) => setAutoAdvance(enabled));
  }, []);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const data = await fetchStoryboard(connection, project.projectId);
        setStoryboard(data);
        if (!initialAutoStartedRef.current && data.shots.length > 0) {
          initialAutoStartedRef.current = true;
          setSelectedIndex(0);
          setMediaIdx(0);
          setIsPlaying(true);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载失败");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [connection, project.projectId]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // Automatically pause playback if the app moves to background (screen lock / app switch)
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") {
        setIsPlaying(false);
        videoRef.current?.pause();
        audioRef.current?.pause();
      }
    });
    return () => sub.remove();
  }, []);

  const shots = storyboard?.shots ?? [];
  const safeIndex = shots.length > 0 ? Math.min(selectedIndex, shots.length - 1) : 0;
  const activeShot = shots[safeIndex] ?? null;

  const activeMediaList = activeShot?.media ?? [];
  const safeMediaIdx = mediaIdx < activeMediaList.length ? mediaIdx : 0;
  const activeMedia = activeMediaList[safeMediaIdx] ?? null;

  const mediaUrl = activeMedia ? withAuthQuery(activeMedia.url, connection) : null;
  const posterUrl = activeMedia?.posterUrl ? withAuthQuery(activeMedia.posterUrl, connection) : null;
  const audioUrl = activeShot?.audio ? withAuthQuery(activeShot.audio.url, connection) : null;
  const aspectRatio = parseAspectRatio(storyboard?.imageRatio || project.imageRatio);
  const isPortraitMedia = aspectRatio < 0.88;

  const hasVideo = Boolean(activeMedia?.kind === "video" && mediaUrl);
  const hasAudio = Boolean(activeShot?.audio && audioUrl);

  const plan = useMemo(() => resolveShotPlaybackPlan({ hasVideo, hasAudio }), [hasVideo, hasAudio]);

  // Compute exact pixel frame size so vertical (9:16) and horizontal (16:9) players always fill available space
  const fittedMediaBox = useMemo(
    () => fitMediaBox(canvasSize.width, canvasSize.height, aspectRatio),
    [canvasSize.width, canvasSize.height, aspectRatio]
  );

  // Unique identity for the currently mounted shot + media + audio combination
  const activeShotKey = buildShotKey(activeShot, safeIndex, safeMediaIdx);
  const fallbackDurationMs = resolveFallbackShotDurationMs(activeShot?.duration, playbackRate);

  const activeShotKeyRef = useRef(activeShotKey);
  activeShotKeyRef.current = activeShotKey;
  const fallbackDurationMsRef = useRef(fallbackDurationMs);
  fallbackDurationMsRef.current = fallbackDurationMs;

  // Always read shot-isolated stream state so stale flags from the previous shot can NEVER skip the next shot
  const activeStreamState = useMemo(
    () => resolveActiveShotStreamState(streamState, activeShotKey, fallbackDurationMs),
    [streamState, activeShotKey, fallbackDurationMs]
  );

  // Sync per-shot stream state cleanly whenever the active shot/media changes
  useEffect(() => {
    completionHandledShotKeyRef.current = null;
    setReadyWaitTimedOut(false);
    setScriptExpanded(false);
    setStreamState((prev) =>
      prev.shotKey === activeShotKey ? prev : createInitialShotStreamState(activeShotKey, fallbackDurationMs)
    );
  }, [activeShotKey]);

  // Recalculate timed-card duration when playback speed changes on a timed-card shot
  useEffect(() => {
    if (plan.mode !== "timed-card") return;
    const nextDurationMs = resolveFallbackShotDurationMs(activeShot?.duration, playbackRate);
    setStreamState((prev) => {
      if (prev.shotKey !== activeShotKey) return prev;
      const ratio = prev.timedCardDurationMs > 0 ? prev.timedCardElapsedMs / prev.timedCardDurationMs : 0;
      return {
        ...prev,
        timedCardDurationMs: nextDurationMs,
        timedCardElapsedMs: Math.min(nextDurationMs, Math.round(nextDurationMs * ratio))
      };
    });
  }, [plan.mode, activeShot?.duration, playbackRate, activeShotKey]);

  // Prefetch next shot's thumbnail/image so transitions feel instant
  useEffect(() => {
    const nextShot = shots[safeIndex + 1];
    if (!nextShot) return;
    const first = nextShot.media[0];
    if (!first) return;
    const nextImg = withAuthQuery(first.kind === "video" ? first.posterUrl : first.url, connection);
    if (nextImg) {
      void Image.prefetch(nextImg).catch(() => undefined);
    }
  }, [shots, safeIndex, connection]);

  // Safety timeout: if one stream takes >4s to buffer while the other is ready, don't hang forever
  useEffect(() => {
    if (!isPlaying || plan.mode === "timed-card") return;
    if (shouldStreamsStartTogether(plan, activeStreamState, false)) return;
    const timer = setTimeout(() => {
      setReadyWaitTimedOut(true);
    }, STREAM_READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [
    isPlaying,
    plan,
    activeStreamState.videoReady,
    activeStreamState.audioReady,
    activeStreamState.videoFailed,
    activeStreamState.audioFailed,
    activeShotKey
  ]);

  const streamsReadyToRun = shouldStreamsStartTogether(plan, activeStreamState, readyWaitTimedOut);
  const isBuffering =
    isPlaying && plan.mode !== "timed-card" && !streamsReadyToRun && !isShotPlaybackComplete(plan, activeStreamState);

  const videoShouldPlay =
    isPlaying && streamsReadyToRun && plan.requiresVideo && !activeStreamState.videoEnded && !activeStreamState.videoFailed;
  const audioShouldPlay =
    isPlaying && streamsReadyToRun && plan.requiresAudio && !activeStreamState.audioEnded && !activeStreamState.audioFailed;

  // Mute video whenever separate narration audio is actively providing the voiceover
  const effectiveVideoMuted = plan.videoMuted && !activeStreamState.audioFailed;

  // Timed-card (image-only or text-only shot without video/audio) progression loop
  useEffect(() => {
    if (!isPlaying || plan.mode !== "timed-card" || !activeShot) return;
    const currentKey = activeShotKey;
    const timer = setInterval(() => {
      setStreamState((prev) => {
        if (prev.shotKey !== currentKey) return prev;
        if (prev.timedCardElapsedMs >= prev.timedCardDurationMs) return prev;
        return {
          ...prev,
          timedCardElapsedMs: Math.min(prev.timedCardDurationMs, prev.timedCardElapsedMs + TIMED_CARD_TICK_MS)
        };
      });
    }, TIMED_CARD_TICK_MS);
    return () => clearInterval(timer);
  }, [isPlaying, plan.mode, activeShot?.id, activeShotKey]);

  const selectShot = useCallback(
    (nextIdx: number, playImmediately: boolean) => {
      if (shots.length === 0) return;
      const bounded = Math.max(0, Math.min(shots.length - 1, nextIdx));
      const targetShot = shots[bounded] ?? null;
      const nextKey = buildShotKey(targetShot, bounded, 0);
      const nextFallbackMs = resolveFallbackShotDurationMs(targetShot?.duration, playbackRate);

      if (bounded === safeIndex) {
        if (playImmediately) {
          completionHandledShotKeyRef.current = null;
          setStreamState((prev) => {
            const base = prev.shotKey === activeShotKey ? prev : createInitialShotStreamState(activeShotKey, nextFallbackMs);
            return {
              ...base,
              videoEnded: false,
              audioEnded: false,
              videoCurrentTime: 0,
              audioCurrentTime: 0,
              timedCardElapsedMs: 0
            };
          });
          videoRef.current?.restart(true);
          audioRef.current?.restart(true);
          setIsPlaying(true);
        }
        return;
      }
      void Haptics.selectionAsync();
      setSpeedMenuOpen(false);
      setReadyWaitTimedOut(false);
      setScriptExpanded(false);
      // Synchronously reset streamState to the next shotKey in the same React batch so shot N's ended flags can NEVER bleed into shot N+1
      setStreamState(createInitialShotStreamState(nextKey, nextFallbackMs));
      setSelectedIndex(bounded);
      setMediaIdx(0);
      setIsPlaying(playImmediately);

      try {
        listRef.current?.scrollToIndex({
          index: bounded,
          animated: true,
          viewPosition: 0.35
        });
      } catch {
        // ignore if list not measured yet
      }
      try {
        stripRef.current?.scrollToIndex({
          index: bounded,
          animated: true,
          viewPosition: 0.5
        });
      } catch {
        // ignore if horizontal filmstrip not measured yet
      }
    },
    [shots, safeIndex, activeShotKey, playbackRate]
  );

  // Dual-completion gate: advance ONLY when streamState matches activeShotKey AND ALL active streams finished AND isPlaying is true
  const shotComplete =
    activeShot !== null &&
    streamState.shotKey === activeShotKey &&
    isShotPlaybackComplete(plan, activeStreamState);
  useEffect(() => {
    if (!shotComplete || !activeShot) return;
    if (completionHandledShotKeyRef.current === activeShotKey) return;
    completionHandledShotKeyRef.current = activeShotKey;

    const decision = shouldAutoAdvanceAfterCompletion({
      isPlaying,
      autoAdvance,
      currentIndex: safeIndex,
      shotCount: shots.length
    });
    if (decision.nextIndex !== null) {
      selectShot(decision.nextIndex, true);
    } else {
      setIsPlaying(false);
    }
  }, [shotComplete, activeShot, activeShotKey, isPlaying, autoAdvance, safeIndex, shots.length, selectShot]);

  const pausePlayback = useCallback(() => {
    setIsPlaying(false);
    videoRef.current?.pause();
    audioRef.current?.pause();
  }, []);

  const restartCurrentShot = useCallback(() => {
    if (!activeShot) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    completionHandledShotKeyRef.current = null;
    setSpeedMenuOpen(false);
    setStreamState((prev) => {
      const base = prev.shotKey === activeShotKey ? prev : createInitialShotStreamState(activeShotKey, fallbackDurationMs);
      return {
        ...base,
        videoEnded: false,
        audioEnded: false,
        videoCurrentTime: 0,
        audioCurrentTime: 0,
        timedCardElapsedMs: 0
      };
    });
    videoRef.current?.restart(true);
    audioRef.current?.restart(true);
    setIsPlaying(true);
  }, [activeShot, activeShotKey, fallbackDurationMs]);

  const togglePlayPause = useCallback(() => {
    if (!activeShot) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSpeedMenuOpen(false);

    if (isPlaying) {
      pausePlayback();
      return;
    }

    const action = resolveResumeAction(plan, activeStreamState);
    if (action.restartFromZero) {
      completionHandledShotKeyRef.current = null;
      setStreamState((prev) => {
        const base = prev.shotKey === activeShotKey ? prev : createInitialShotStreamState(activeShotKey, fallbackDurationMs);
        return {
          ...base,
          videoEnded: false,
          audioEnded: false,
          videoCurrentTime: 0,
          audioCurrentTime: 0,
          timedCardElapsedMs: 0
        };
      });
      if (action.playVideo) videoRef.current?.restart(true);
      if (action.playAudio) audioRef.current?.restart(true);
      setIsPlaying(true);
      return;
    }

    setIsPlaying(true);
    if (action.playVideo && streamsReadyToRun) videoRef.current?.play();
    if (action.playAudio && streamsReadyToRun) audioRef.current?.play();
  }, [activeShot, activeShotKey, fallbackDurationMs, isPlaying, pausePlayback, plan, activeStreamState, streamsReadyToRun]);

  const handleToggleAutoAdvance = useCallback(() => {
    void Haptics.selectionAsync();
    setAutoAdvance((prev) => {
      const next = !prev;
      void saveAutoAdvance(next);
      return next;
    });
  }, []);

  const handleSelectPlaybackRate = useCallback((rate: PlaybackRate) => {
    void Haptics.selectionAsync();
    setPlaybackRate(rate);
    setSpeedMenuOpen(false);
    void savePlaybackRate(rate);
  }, []);

  // Combined timeline + unified seeking across video & audio
  const timeline = useMemo(() => computeCombinedTimeline(plan, activeStreamState), [plan, activeStreamState]);

  const handleScrubPress = useCallback(
    (event: GestureResponderEvent) => {
      if (!activeShot || scrubberWidth <= 0 || timeline.durationSec <= 0) return;
      const ratio = Math.min(1, Math.max(0, event.nativeEvent.locationX / scrubberWidth));
      const targetSec = ratio * timeline.durationSec;
      const targets = computeSeekTargets(plan, activeStreamState, targetSec);

      completionHandledShotKeyRef.current = null;
      void Haptics.selectionAsync();

      if (targets.videoSeekSec !== null) {
        videoRef.current?.seekTo(targets.videoSeekSec);
        if (targets.videoEnded) videoRef.current?.pause();
      }
      if (targets.audioSeekSec !== null) {
        audioRef.current?.seekTo(targets.audioSeekSec);
        if (targets.audioEnded) audioRef.current?.pause();
      }

      setStreamState((prev) => {
        const base = prev.shotKey === activeShotKey ? prev : createInitialShotStreamState(activeShotKey, fallbackDurationMs);
        return {
          ...base,
          videoEnded: targets.videoEnded,
          audioEnded: targets.audioEnded,
          videoCurrentTime: targets.videoSeekSec ?? base.videoCurrentTime,
          audioCurrentTime: targets.audioSeekSec ?? base.audioCurrentTime,
          timedCardElapsedMs: targets.timedCardElapsedMs
        };
      });
    },
    [activeShot, activeShotKey, fallbackDurationMs, scrubberWidth, timeline.durationSec, plan, activeStreamState]
  );

  // Horizontal swipe on stage switches previous / next shot naturally
  const swipeHandlersRef = useRef({
    safeIndex,
    shotCount: shots.length,
    isPlaying,
    selectShot
  });
  swipeHandlersRef.current = { safeIndex, shotCount: shots.length, isPlaying, selectShot };

  const stagePanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 22 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderRelease: (_evt, gesture) => {
          const { safeIndex: idx, shotCount, isPlaying: playing, selectShot: go } = swipeHandlersRef.current;
          if (gesture.dx < -48 && idx + 1 < shotCount) {
            go(idx + 1, playing);
          } else if (gesture.dx > 48 && idx > 0) {
            go(idx - 1, playing);
          }
        }
      }),
    []
  );

  // Shot-scoped Video & Audio event callbacks: strictly drop any late event from a previous shot!
  const updateShotStream = useCallback(
    (forShotKey: string, updater: (base: ShotStreamState) => ShotStreamState) => {
      if (activeShotKeyRef.current !== forShotKey) return;
      setStreamState((prev) => {
        if (activeShotKeyRef.current !== forShotKey) return prev;
        const base =
          prev.shotKey === forShotKey
            ? prev
            : createInitialShotStreamState(forShotKey, fallbackDurationMsRef.current);
        return updater(base);
      });
    },
    []
  );

  const handleVideoReady = useCallback(
    (forShotKey: string, durationSeconds: number) => {
      updateShotStream(forShotKey, (base) => ({
        ...base,
        videoReady: true,
        videoDuration: durationSeconds > 0 ? durationSeconds : base.videoDuration
      }));
    },
    [updateShotStream]
  );

  const handleVideoTimeUpdate = useCallback(
    (forShotKey: string, currentTime: number, durationSeconds: number) => {
      updateShotStream(forShotKey, (base) => ({
        ...base,
        videoCurrentTime: currentTime,
        videoDuration: durationSeconds > 0 ? durationSeconds : base.videoDuration
      }));
    },
    [updateShotStream]
  );

  const handleVideoEnded = useCallback(
    (forShotKey: string) => {
      updateShotStream(forShotKey, (base) => ({ ...base, videoEnded: true }));
    },
    [updateShotStream]
  );

  const handleVideoError = useCallback(
    (forShotKey: string) => {
      updateShotStream(forShotKey, (base) => ({ ...base, videoFailed: true, videoReady: true }));
    },
    [updateShotStream]
  );

  const handleAudioReady = useCallback(
    (forShotKey: string, durationSeconds: number) => {
      updateShotStream(forShotKey, (base) => ({
        ...base,
        audioReady: true,
        audioDuration: durationSeconds > 0 ? durationSeconds : base.audioDuration
      }));
    },
    [updateShotStream]
  );

  const handleAudioTimeUpdate = useCallback(
    (forShotKey: string, currentTime: number, durationSeconds: number) => {
      updateShotStream(forShotKey, (base) => ({
        ...base,
        audioCurrentTime: currentTime,
        audioDuration: durationSeconds > 0 ? durationSeconds : base.audioDuration
      }));
    },
    [updateShotStream]
  );

  const handleAudioEnded = useCallback(
    (forShotKey: string) => {
      updateShotStream(forShotKey, (base) => ({ ...base, audioEnded: true }));
    },
    [updateShotStream]
  );

  const handleAudioError = useCallback(
    (forShotKey: string) => {
      updateShotStream(forShotKey, (base) => ({ ...base, audioFailed: true, audioReady: true }));
    },
    [updateShotStream]
  );

  const modeBadgeLabel = useMemo(() => {
    if (plan.mode === "video+audio") return activeStreamState.audioFailed ? "原声视频" : "音画同步";
    if (plan.mode === "video-only") return activeMedia?.hasEmbeddedAudio ? "原声视频" : "无声画面";
    if (plan.mode === "audio-only") return "配音朗读";
    return "画面停留";
  }, [plan.mode, activeStreamState.audioFailed, activeMedia?.hasEmbeddedAudio]);

  function renderShotRow({ item, index }: { item: SyncedShot; index: number }) {
    const selected = index === safeIndex;
    const firstMedia = item.media[0] ?? null;
    const thumbUri = firstMedia
      ? withAuthQuery(firstMedia.kind === "video" ? firstMedia.posterUrl : firstMedia.url, connection)
      : null;
    const dur = formatDurationLabel(item.duration);
    const isARoll = /a-?roll|口播/i.test(item.scene);
    const rowHasVideo = item.media.some((m) => m.kind === "video");

    return (
      <Pressable
        onPress={() => {
          selectShot(index, true);
          if (shotSheetOpen) setShotSheetOpen(false);
        }}
        style={({ pressed }) => [
          styles.shotRow,
          selected && styles.shotRowSelected,
          pressed && !selected && { backgroundColor: colors.surfaceSoft }
        ]}
      >
        <View style={[styles.rowThumb, selected && styles.rowThumbSelected]}>
          {thumbUri ? (
            <Image source={{ uri: thumbUri }} style={styles.fillImg} contentFit="cover" transition={100} />
          ) : (
            <Ionicons
              name={isARoll ? "person-outline" : "film-outline"}
              size={16}
              color={selected ? colors.accent : colors.textMuted}
            />
          )}
          <View style={[styles.rowNumTag, selected && styles.rowNumTagSelected]}>
            <Text style={[styles.rowNumText, selected && styles.rowNumTextSelected]}>
              {item.shotNumber.padStart(2, "0")}
            </Text>
          </View>
          {selected && isPlaying ? (
            <View style={styles.rowPlayingBadge}>
              <Ionicons name="volume-high" size={10} color={colors.accentForeground} />
            </View>
          ) : null}
        </View>

        <View style={styles.rowBody}>
          <Text style={[styles.rowScript, selected && styles.rowScriptSelected]} numberOfLines={2}>
            {item.content.trim() || "无文案"}
          </Text>
          <View style={styles.rowMeta}>
            {dur ? <Text style={styles.rowMetaText}>{dur}</Text> : null}
            {rowHasVideo ? (
              <Ionicons name="videocam" size={11} color={selected ? colors.accent : colors.textMuted} />
            ) : null}
            {item.audio ? (
              <Ionicons name="mic" size={11} color={selected ? colors.accent : colors.textMuted} />
            ) : null}
            {isARoll ? <Text style={styles.rowARollDot}>口播</Text> : null}
          </View>
        </View>
      </Pressable>
    );
  }

  function renderFilmstripItem({ item, index }: { item: SyncedShot; index: number }) {
    const selected = index === safeIndex;
    const firstMedia = item.media[0] ?? null;
    const thumbUri = firstMedia
      ? withAuthQuery(firstMedia.kind === "video" ? firstMedia.posterUrl : firstMedia.url, connection)
      : null;
    const isARoll = /a-?roll|口播/i.test(item.scene);

    return (
      <Pressable
        onPress={() => selectShot(index, true)}
        style={[styles.stripThumb, selected && styles.stripThumbSelected]}
      >
        {thumbUri ? (
          <Image source={{ uri: thumbUri }} style={styles.fillImg} contentFit="cover" transition={80} />
        ) : (
          <Ionicons
            name={isARoll ? "person-outline" : "film-outline"}
            size={15}
            color={selected ? colors.accent : colors.textMuted}
          />
        )}
        <View style={[styles.stripNumTag, selected && styles.stripNumTagSelected]}>
          <Text style={[styles.stripNumText, selected && styles.stripNumTextSelected]}>
            {item.shotNumber.padStart(2, "0")}
          </Text>
        </View>
      </Pressable>
    );
  }

  function renderVideoStage(options: { showPortraitStrip?: boolean } = {}) {
    if (!activeShot) {
      return (
        <View style={styles.center}>
          <Text style={styles.mutedText}>暂无分镜</Text>
        </View>
      );
    }

    const isARoll = /a-?roll|口播/i.test(activeShot.scene);
    const dur = formatDurationLabel(activeShot.duration);
    // Use compact 1-line caption by default on short wide screens playing vertical video so the player gets maximum height
    const compactCaptionLines = isPortraitMedia && height < 720 ? 1 : 2;

    return (
      <View style={styles.stagePane}>
        {/* Synced Headless Audio Track (mounts whenever active shot has narration audio) */}
        {hasAudio && audioUrl ? (
          <SyncedAudioController
            key={`audio-${activeShotKey}`}
            ref={audioRef}
            uri={audioUrl}
            shouldPlay={audioShouldPlay}
            playbackRate={playbackRate}
            onReady={(durSec) => handleAudioReady(activeShotKey, durSec)}
            onTimeUpdate={(cur, durSec) => handleAudioTimeUpdate(activeShotKey, cur, durSec)}
            onEnded={() => handleAudioEnded(activeShotKey)}
            onError={() => handleAudioError(activeShotKey)}
          />
        ) : null}

        {/* Maximized Video / Image / A-Roll Canvas (fills ALL remaining height above the bottom dock) */}
        <View
          style={styles.canvasArea}
          onLayout={(e) => {
            const { width: cw, height: ch } = e.nativeEvent.layout;
            setCanvasSize((prev) =>
              Math.abs(prev.width - cw) < 1 && Math.abs(prev.height - ch) < 1 ? prev : { width: cw, height: ch }
            );
          }}
          {...stagePanResponder.panHandlers}
        >
          {activeMedia && mediaUrl ? (
            <Pressable
              onPress={togglePlayPause}
              style={[
                styles.mediaFrame,
                fittedMediaBox
                  ? { width: fittedMediaBox.width, height: fittedMediaBox.height }
                  : { width: "100%", height: "100%" }
              ]}
            >
              {activeMedia.kind === "video" ? (
                <InlineVideoPlayer
                  key={`video-${activeShotKey}`}
                  ref={videoRef}
                  uri={mediaUrl}
                  posterUrl={posterUrl}
                  shouldPlay={videoShouldPlay}
                  muted={effectiveVideoMuted}
                  playbackRate={playbackRate}
                  onReady={(durSec) => handleVideoReady(activeShotKey, durSec)}
                  onTimeUpdate={(cur, durSec) => handleVideoTimeUpdate(activeShotKey, cur, durSec)}
                  onEnded={() => handleVideoEnded(activeShotKey)}
                  onError={() => handleVideoError(activeShotKey)}
                />
              ) : (
                <Image source={{ uri: mediaUrl }} style={styles.fillImg} contentFit="contain" transition={120} />
              )}

              {/* Only show image zoom icon on static image shots; zero badges obstructing video playback */}
              {activeMedia.kind === "image" ? (
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    pausePlayback();
                    setPreviewImage(mediaUrl);
                  }}
                  style={styles.imageZoomBtn}
                  hitSlop={8}
                >
                  <Ionicons name="search-outline" size={14} color="#FFFFFF" />
                </Pressable>
              ) : null}

              {/* Center Play / Buffering Indicator (completely hidden while playing cleanly) */}
              {isBuffering ? (
                <View style={styles.centerOverlay} pointerEvents="none">
                  <View style={styles.bufferingPill}>
                    <ActivityIndicator size="small" color={colors.accent} />
                    <Text style={styles.bufferingText}>音画缓冲中</Text>
                  </View>
                </View>
              ) : !isPlaying ? (
                <View style={styles.centerOverlay} pointerEvents="none">
                  <View style={styles.playCircle}>
                    <Ionicons name="play" size={26} color={colors.accentForeground} style={{ marginLeft: 3 }} />
                  </View>
                </View>
              ) : null}
            </Pressable>
          ) : (
            <Pressable onPress={togglePlayPause} style={styles.aRollCanvas}>
              <View style={styles.aRollBadgeRow}>
                <View style={styles.inlineModeBadge}>
                  <Ionicons
                    name={isARoll ? "person-outline" : "document-text-outline"}
                    size={11}
                    color={colors.accent}
                  />
                  <Text style={styles.inlineModeText}>{isARoll ? "真人口播位" : modeBadgeLabel}</Text>
                </View>
                <Text style={styles.shotNumLabel}>#{activeShot.shotNumber.padStart(2, "0")}</Text>
              </View>

              <ScrollView
                style={styles.aRollScroll}
                contentContainerStyle={styles.aRollScrollContent}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.aRollTitle} selectable>
                  {activeShot.content.trim() || "无文案"}
                </Text>
              </ScrollView>

              <View style={styles.aRollStateRow}>
                {isBuffering ? (
                  <View style={styles.aRollStatusChip}>
                    <ActivityIndicator size="small" color={colors.accent} />
                    <Text style={styles.aRollStatusText}>配音加载中</Text>
                  </View>
                ) : (
                  <View style={styles.aRollStatusChip}>
                    <Ionicons
                      name={isPlaying ? "volume-high" : "pause-circle"}
                      size={14}
                      color={isPlaying ? colors.accent : colors.textSecondary}
                    />
                    <Text style={[styles.aRollStatusText, isPlaying && { color: colors.accent }]}>
                      {isPlaying ? "正在朗读" : "已暂停 · 点击继续"}
                    </Text>
                  </View>
                )}
              </View>
            </Pressable>
          )}
        </View>

        {activeMediaList.length > 1 ? (
          <View style={styles.multiDots}>
            {activeMediaList.map((m, idx) => (
              <Pressable
                key={m.hash + idx}
                onPress={() => {
                  void Haptics.selectionAsync();
                  completionHandledShotKeyRef.current = null;
                  setStreamState(createInitialShotStreamState(buildShotKey(activeShot, safeIndex, idx), fallbackDurationMs));
                  setMediaIdx(idx);
                }}
                style={[styles.dotPill, idx === safeMediaIdx && styles.dotPillActive]}
              />
            ))}
          </View>
        ) : null}

        {/* Bottom Dock: Compact Caption + Unified Scrubber + Primary Transport Controls */}
        <View style={styles.bottomDock}>
          {activeMedia ? (
            <Pressable onPress={() => setScriptExpanded((v) => !v)} style={styles.captionCard}>
              <View style={styles.captionHeader}>
                <Text style={styles.shotNumLabel}>#{activeShot.shotNumber.padStart(2, "0")}</Text>
                {activeShot.scene ? (
                  <View style={styles.sceneTagWrap}>
                    <Text style={styles.sceneTagText} numberOfLines={1}>
                      {activeShot.scene}
                    </Text>
                  </View>
                ) : null}
                {dur ? <Text style={styles.durTag}>{dur}</Text> : null}
                <View style={styles.inlineModeBadge}>
                  <Ionicons
                    name={
                      plan.mode === "video+audio"
                        ? "sync-outline"
                        : plan.mode === "audio-only"
                          ? "volume-high-outline"
                          : plan.mode === "video-only"
                            ? "film-outline"
                            : "time-outline"
                    }
                    size={10}
                    color={colors.accent}
                  />
                  <Text style={styles.inlineModeText}>{modeBadgeLabel}</Text>
                </View>
                <View style={styles.spacer} />
                <Text style={styles.expandHint}>{scriptExpanded ? "收起" : "展开"}</Text>
              </View>
              {scriptExpanded ? (
                <ScrollView style={styles.scriptScrollExpanded} showsVerticalScrollIndicator={false}>
                  <Text style={styles.scriptMain} selectable>
                    {activeShot.content.trim() || "无文案"}
                  </Text>
                </ScrollView>
              ) : (
                <Text style={styles.scriptMain} numberOfLines={compactCaptionLines}>
                  {activeShot.content.trim() || "无文案"}
                </Text>
              )}
            </Pressable>
          ) : null}

          {/* Unified Timeline Scrubber */}
          <View style={styles.scrubberWrap}>
            <Text style={styles.timeText}>{formatClockSeconds(timeline.currentSec)}</Text>
            <Pressable
              onLayout={(e) => setScrubberWidth(e.nativeEvent.layout.width)}
              onPress={handleScrubPress}
              style={styles.scrubberHitArea}
              hitSlop={10}
            >
              <View style={styles.scrubberTrack}>
                <View style={[styles.scrubberFill, { width: `${Math.round(timeline.progress * 100)}%` }]} />
              </View>
              <View
                style={[
                  styles.scrubberThumb,
                  { left: `${Math.min(100, Math.max(0, timeline.progress * 100))}%` }
                ]}
              />
            </Pressable>
            <Text style={styles.timeText}>{formatClockSeconds(timeline.durationSec)}</Text>
          </View>

          {/* Speed Selector Popover Row */}
          {speedMenuOpen ? (
            <View style={styles.speedPickerRow}>
              {PLAYBACK_RATES.map((rate) => {
                const active = rate === playbackRate;
                return (
                  <Pressable
                    key={rate}
                    onPress={() => handleSelectPlaybackRate(rate)}
                    style={[styles.speedOption, active && styles.speedOptionActive]}
                  >
                    <Text style={[styles.speedOptionText, active && styles.speedOptionTextActive]}>
                      {formatPlaybackRateLabel(rate)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Primary Unified Transport Controls */}
          <View style={styles.controlsBar}>
            <Pressable
              onPress={restartCurrentShot}
              style={({ pressed }) => [styles.ctrlBtn, pressed && { opacity: 0.7 }]}
              hitSlop={6}
              accessibilityLabel="重播本镜"
            >
              <Ionicons name="refresh" size={16} color={colors.textSecondary} />
            </Pressable>

            <Pressable
              disabled={safeIndex <= 0}
              onPress={() => selectShot(safeIndex - 1, isPlaying)}
              style={({ pressed }) => [
                styles.ctrlBtn,
                safeIndex <= 0 && styles.ctrlBtnDisabled,
                pressed && safeIndex > 0 && { opacity: 0.7 }
              ]}
              hitSlop={6}
              accessibilityLabel="上一镜"
            >
              <Ionicons name="play-skip-back" size={17} color={colors.text} />
            </Pressable>

            <Pressable
              onPress={togglePlayPause}
              style={({ pressed }) => [styles.primaryPlayBtn, pressed && { transform: [{ scale: 0.95 }] }]}
              hitSlop={6}
              accessibilityLabel={isPlaying ? "暂停" : "播放"}
            >
              <Ionicons
                name={isPlaying ? "pause" : "play"}
                size={21}
                color={colors.accentForeground}
                style={isPlaying ? undefined : { marginLeft: 2.5 }}
              />
            </Pressable>

            <Pressable
              disabled={safeIndex >= shots.length - 1}
              onPress={() => selectShot(safeIndex + 1, isPlaying)}
              style={({ pressed }) => [
                styles.ctrlBtn,
                safeIndex >= shots.length - 1 && styles.ctrlBtnDisabled,
                pressed && safeIndex < shots.length - 1 && { opacity: 0.7 }
              ]}
              hitSlop={6}
              accessibilityLabel="下一镜"
            >
              <Ionicons name="play-skip-forward" size={17} color={colors.text} />
            </Pressable>

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync();
                setSpeedMenuOpen((v) => !v);
              }}
              style={[styles.rateBtn, (speedMenuOpen || playbackRate !== 1) && styles.rateBtnActive]}
              hitSlop={6}
              accessibilityLabel="倍速切换"
            >
              <Text style={[styles.rateBtnText, (speedMenuOpen || playbackRate !== 1) && styles.rateBtnTextActive]}>
                {formatPlaybackRateLabel(playbackRate)}
              </Text>
            </Pressable>
          </View>

          {/* Portrait Phone Bottom Horizontal Shot Filmstrip (keeps 70%+ of portrait screen for the player!) */}
          {options.showPortraitStrip && shots.length > 1 ? (
            <View style={styles.stripRow}>
              <FlatList
                ref={stripRef}
                horizontal
                data={shots}
                keyExtractor={(item) => item.id}
                renderItem={renderFilmstripItem}
                contentContainerStyle={styles.stripContent}
                showsHorizontalScrollIndicator={false}
                onScrollToIndexFailed={() => undefined}
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom", "left", "right"]}>
      {/* Compact Header with Shot Counter, Dedicated Auto-Advance & Theater Toggle */}
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync();
            pausePlayback();
            onBack();
          }}
          style={styles.headerBtn}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={20} color={colors.text} />
        </Pressable>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {storyboard?.name || project.name}
          </Text>
          {shots.length > 0 ? (
            <Text style={styles.headerSub}>
              第 {safeIndex + 1} / {shots.length} 镜
            </Text>
          ) : null}
        </View>

        {!isWide ? (
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync();
              setShotSheetOpen(true);
            }}
            style={styles.headerBtn}
            hitSlop={8}
            accessibilityLabel="分镜列表"
          >
            <Ionicons name="list" size={17} color={colors.textSecondary} />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync();
              setTheaterMode((v) => !v);
            }}
            style={[styles.headerBtn, theaterMode && styles.headerBtnActive]}
            hitSlop={8}
            accessibilityLabel={theaterMode ? "显示分镜列表" : "全屏预览"}
          >
            <Ionicons
              name={theaterMode ? "contract-outline" : "expand-outline"}
              size={16}
              color={theaterMode ? colors.accent : colors.textSecondary}
            />
          </Pressable>
        )}

        <Pressable
          onPress={handleToggleAutoAdvance}
          style={[styles.autoTogglePill, autoAdvance && styles.autoTogglePillActive]}
          hitSlop={6}
        >
          <Ionicons
            name={autoAdvance ? "repeat" : "stop-circle-outline"}
            size={13}
            color={autoAdvance ? colors.accent : colors.textMuted}
          />
          <Text style={[styles.autoToggleText, autoAdvance && styles.autoToggleTextActive]}>
            {autoAdvance ? "连播" : "单镜"}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            void Haptics.selectionAsync();
            void load(true);
          }}
          style={styles.headerBtn}
          hitSlop={8}
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <Ionicons name="refresh" size={16} color={colors.textSecondary} />
          )}
        </Pressable>
      </View>

      {error ? (
        <View style={styles.errorRow}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void load(false)}>
            <Text style={styles.retryText}>重试</Text>
          </Pressable>
        </View>
      ) : null}

      {loading && !storyboard ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} size="large" />
        </View>
      ) : (
        <View style={styles.splitContainer}>
          {isWide && !theaterMode ? (
            <View style={[styles.leftColumn, { width: Math.min(280, Math.max(210, Math.round(width * 0.3))) }]}>
              <FlatList
                ref={listRef}
                data={shots}
                keyExtractor={(item) => item.id}
                renderItem={renderShotRow}
                contentContainerStyle={styles.listContent}
                showsVerticalScrollIndicator={false}
                onScrollToIndexFailed={() => undefined}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => void load(true)}
                    tintColor={colors.accent}
                    colors={[colors.accent]}
                  />
                }
              />
            </View>
          ) : null}
          <View style={styles.rightColumn}>
            {renderVideoStage({ showPortraitStrip: !isWide && !theaterMode })}
          </View>
        </View>
      )}

      {/* Portrait Full Shot List Bottom Sheet Modal */}
      <Modal visible={shotSheetOpen} animationType="slide" transparent onRequestClose={() => setShotSheetOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={styles.sheetDismissArea} onPress={() => setShotSheetOpen(false)} />
          <View style={styles.sheetPanel}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                全部分镜 ({safeIndex + 1} / {shots.length})
              </Text>
              <Pressable onPress={() => setShotSheetOpen(false)} style={styles.headerBtn} hitSlop={8}>
                <Ionicons name="close" size={18} color={colors.textSecondary} />
              </Pressable>
            </View>
            <FlatList
              data={shots}
              keyExtractor={(item) => item.id}
              renderItem={renderShotRow}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              initialScrollIndex={shots.length > 0 ? safeIndex : undefined}
              onScrollToIndexFailed={() => undefined}
            />
          </View>
        </View>
      </Modal>

      {/* Image Fullscreen Lightbox Modal */}
      <Modal visible={Boolean(previewImage)} transparent animationType="fade" onRequestClose={() => setPreviewImage(null)}>
        <Pressable style={styles.lightbox} onPress={() => setPreviewImage(null)}>
          {previewImage ? <Image source={{ uri: previewImage }} style={styles.fillImg} contentFit="contain" /> : null}
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg
  },
  header: {
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  headerBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center"
  },
  headerBtnActive: {
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder
  },
  headerCenter: {
    flex: 1,
    gap: 1
  },
  headerTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.text
  },
  headerSub: {
    fontSize: 11,
    color: colors.textMuted,
    fontVariant: ["tabular-nums"]
  },
  autoTogglePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    height: 29,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border
  },
  autoTogglePillActive: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentBorder
  },
  autoToggleText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: colors.textMuted
  },
  autoToggleTextActive: {
    color: colors.accent
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: colors.dangerSoft
  },
  errorText: {
    color: colors.danger,
    fontSize: 12.5
  },
  retryText: {
    color: colors.text,
    fontWeight: "700",
    fontSize: 12.5
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  mutedText: {
    color: colors.textMuted,
    fontSize: 13
  },
  // Layouts
  fullStageContainer: {
    flex: 1,
    backgroundColor: "#0D0F13"
  },
  splitContainer: {
    flex: 1,
    flexDirection: "row"
  },
  leftColumn: {
    borderRightWidth: 1,
    borderRightColor: colors.border,
    backgroundColor: colors.bg
  },
  rightColumn: {
    flex: 1,
    backgroundColor: "#0D0F13"
  },
  // Storyboard list row
  listContent: {
    padding: 8,
    gap: 6
  },
  shotRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 7,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: colors.surface
  },
  shotRowSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSoft
  },
  rowThumb: {
    width: 72,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceSoft,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center"
  },
  rowThumbSelected: {
    borderWidth: 1,
    borderColor: colors.accent
  },
  rowNumTag: {
    position: "absolute",
    left: 4,
    top: 4,
    backgroundColor: "rgba(17, 19, 23, 0.82)",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4
  },
  rowNumTagSelected: {
    backgroundColor: colors.accent
  },
  rowNumText: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.text,
    fontVariant: ["tabular-nums"]
  },
  rowNumTextSelected: {
    color: colors.accentForeground
  },
  rowPlayingBadge: {
    position: "absolute",
    right: 4,
    bottom: 4,
    width: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center"
  },
  rowBody: {
    flex: 1,
    gap: 3
  },
  rowScript: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.textSecondary
  },
  rowScriptSelected: {
    color: colors.text,
    fontWeight: "500"
  },
  rowMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  rowMetaText: {
    fontSize: 11,
    color: colors.textMuted,
    fontVariant: ["tabular-nums"],
    paddingRight: 2
  },
  rowARollDot: {
    fontSize: 10,
    color: colors.accent,
    fontWeight: "600"
  },
  // Stage: ALWAYS flex: 1 so player fills all available vertical room and dock stays pinned at bottom
  stagePane: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 7
  },
  canvasArea: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden"
  },
  mediaFrame: {
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: "#000000",
    borderWidth: 1,
    borderColor: colors.border
  },
  fillImg: {
    width: "100%",
    height: "100%"
  },
  imageZoomBtn: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(17, 19, 23, 0.76)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center"
  },
  centerOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.22)"
  },
  playCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center"
  },
  bufferingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(17, 19, 23, 0.88)",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full
  },
  bufferingText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.text
  },
  aRollCanvas: {
    flex: 1,
    width: "100%",
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: 14,
    justifyContent: "space-between",
    gap: 10
  },
  aRollBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  aRollScroll: {
    flex: 1
  },
  aRollScrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 6
  },
  aRollTitle: {
    color: colors.text,
    fontSize: 18,
    lineHeight: 29,
    textAlign: "center",
    fontWeight: "500"
  },
  aRollStateRow: {
    alignItems: "center"
  },
  aRollStatusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSoft
  },
  aRollStatusText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: colors.textSecondary
  },
  multiDots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6
  },
  dotPill: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.surfaceSoft
  },
  dotPillActive: {
    width: 18,
    backgroundColor: colors.accent
  },
  // Compact bottom dock pinned cleanly at bottom
  bottomDock: {
    gap: 6
  },
  captionCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 4
  },
  captionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "nowrap"
  },
  shotNumLabel: {
    fontSize: 11.5,
    fontWeight: "700",
    color: colors.accent,
    fontVariant: ["tabular-nums"],
    flexShrink: 0
  },
  sceneTagWrap: {
    backgroundColor: colors.surfaceSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    flexShrink: 0
  },
  sceneTagText: {
    fontSize: 10.5,
    fontWeight: "600",
    color: colors.textSecondary
  },
  durTag: {
    fontSize: 11,
    color: colors.textMuted,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
    paddingRight: 2
  },
  inlineModeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: radius.full,
    flexShrink: 0
  },
  inlineModeText: {
    fontSize: 10,
    fontWeight: "600",
    color: colors.accent
  },
  spacer: {
    flex: 1
  },
  expandHint: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: "600",
    flexShrink: 0
  },
  scriptScrollExpanded: {
    maxHeight: 130
  },
  scriptMain: {
    color: colors.text,
    fontSize: 13.5,
    lineHeight: 20
  },
  // Unified timeline scrubber
  scrubberWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  timeText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.textSecondary,
    fontVariant: ["tabular-nums"],
    minWidth: 32,
    textAlign: "center"
  },
  scrubberHitArea: {
    flex: 1,
    height: 18,
    justifyContent: "center"
  },
  scrubberTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    overflow: "hidden"
  },
  scrubberFill: {
    height: "100%",
    backgroundColor: colors.accent
  },
  scrubberThumb: {
    position: "absolute",
    width: 12,
    height: 12,
    marginLeft: -6,
    borderRadius: 6,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: "#111317"
  },
  // Speed picker popover
  speedPickerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong
  },
  speedOption: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radius.full
  },
  speedOptionActive: {
    backgroundColor: colors.accent
  },
  speedOptionText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textSecondary,
    fontVariant: ["tabular-nums"]
  },
  speedOptionTextActive: {
    color: colors.accentForeground
  },
  // Bottom transport controls
  controlsBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12
  },
  ctrlBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center"
  },
  ctrlBtnDisabled: {
    opacity: 0.3
  },
  primaryPlayBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center"
  },
  rateBtn: {
    minWidth: 46,
    height: 38,
    paddingHorizontal: 10,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center"
  },
  rateBtnActive: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentBorder
  },
  rateBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textSecondary,
    fontVariant: ["tabular-nums"]
  },
  rateBtnTextActive: {
    color: colors.accent
  },
  // Portrait horizontal shot filmstrip
  stripRow: {
    height: 48,
    marginTop: 2
  },
  stripContent: {
    gap: 6,
    paddingHorizontal: 2
  },
  stripThumb: {
    width: 66,
    height: 46,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center"
  },
  stripThumbSelected: {
    borderWidth: 2,
    borderColor: colors.accent
  },
  stripNumTag: {
    position: "absolute",
    left: 3,
    top: 3,
    backgroundColor: "rgba(17, 19, 23, 0.82)",
    paddingHorizontal: 4,
    paddingVertical: 0.5,
    borderRadius: 4
  },
  stripNumTagSelected: {
    backgroundColor: colors.accent
  },
  stripNumText: {
    fontSize: 9.5,
    fontWeight: "700",
    color: colors.text,
    fontVariant: ["tabular-nums"]
  },
  stripNumTextSelected: {
    color: colors.accentForeground
  },
  // Portrait shot list bottom sheet
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.56)",
    justifyContent: "flex-end"
  },
  sheetDismissArea: {
    flex: 1
  },
  sheetPanel: {
    height: "68%",
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
    overflow: "hidden"
  },
  sheetHeader: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  sheetTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: colors.text
  },
  lightbox: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.96)",
    justifyContent: "center"
  }
});
