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
  formatClockSeconds,
  formatPlaybackRateLabel,
  isShotPlaybackComplete,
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

export function StoryboardScreen({ connection, project, onBack }: StoryboardScreenProps) {
  const { width, height } = useWindowDimensions();
  // Foldable unfolded (~700-900dp square/wide) or landscape phone -> split 2-column MkBoard layout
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
  const [scriptExpanded, setScriptExpanded] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const [streamState, setStreamState] = useState<ShotStreamState>(INITIAL_SHOT_STREAM_STATE);
  const [readyWaitTimedOut, setReadyWaitTimedOut] = useState(false);
  const [scrubberWidth, setScrubberWidth] = useState(0);

  const listRef = useRef<FlatList<SyncedShot>>(null);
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

  const hasVideo = Boolean(activeMedia?.kind === "video" && mediaUrl);
  const hasAudio = Boolean(activeShot?.audio && audioUrl);

  const plan = useMemo(() => resolveShotPlaybackPlan({ hasVideo, hasAudio }), [hasVideo, hasAudio]);

  // Unique identity for the currently mounted shot + media + audio combination
  const activeShotKey = activeShot
    ? `${activeShot.id}:${activeMedia?.hash ?? "nomedia"}:${activeShot.audio?.hash ?? "noaudio"}`
    : "empty";

  // Reset per-shot stream state whenever the active shot/media changes
  useEffect(() => {
    completionHandledShotKeyRef.current = null;
    setReadyWaitTimedOut(false);
    setScriptExpanded(false);
    setStreamState({
      ...INITIAL_SHOT_STREAM_STATE,
      timedCardDurationMs: resolveFallbackShotDurationMs(activeShot?.duration, playbackRate)
    });
  }, [activeShotKey]);

  // Recalculate timed-card duration when playback speed changes on a timed-card shot
  useEffect(() => {
    if (plan.mode !== "timed-card") return;
    const nextDurationMs = resolveFallbackShotDurationMs(activeShot?.duration, playbackRate);
    setStreamState((prev) => {
      const ratio = prev.timedCardDurationMs > 0 ? prev.timedCardElapsedMs / prev.timedCardDurationMs : 0;
      return {
        ...prev,
        timedCardDurationMs: nextDurationMs,
        timedCardElapsedMs: Math.min(nextDurationMs, Math.round(nextDurationMs * ratio))
      };
    });
  }, [plan.mode, activeShot?.duration, playbackRate]);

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
    if (shouldStreamsStartTogether(plan, streamState, false)) return;
    const timer = setTimeout(() => {
      setReadyWaitTimedOut(true);
    }, STREAM_READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [isPlaying, plan, streamState.videoReady, streamState.audioReady, streamState.videoFailed, streamState.audioFailed, activeShotKey]);

  const streamsReadyToRun = shouldStreamsStartTogether(plan, streamState, readyWaitTimedOut);
  const isBuffering = isPlaying && plan.mode !== "timed-card" && !streamsReadyToRun && !isShotPlaybackComplete(plan, streamState);

  const videoShouldPlay =
    isPlaying && streamsReadyToRun && plan.requiresVideo && !streamState.videoEnded && !streamState.videoFailed;
  const audioShouldPlay =
    isPlaying && streamsReadyToRun && plan.requiresAudio && !streamState.audioEnded && !streamState.audioFailed;

  // Mute video whenever separate narration audio is actively providing the voiceover
  const effectiveVideoMuted = plan.videoMuted && !streamState.audioFailed;

  // Timed-card (image-only or text-only shot without video/audio) progression loop
  useEffect(() => {
    if (!isPlaying || plan.mode !== "timed-card" || !activeShot) return;
    const timer = setInterval(() => {
      setStreamState((prev) => {
        if (prev.timedCardElapsedMs >= prev.timedCardDurationMs) return prev;
        return {
          ...prev,
          timedCardElapsedMs: Math.min(prev.timedCardDurationMs, prev.timedCardElapsedMs + TIMED_CARD_TICK_MS)
        };
      });
    }, TIMED_CARD_TICK_MS);
    return () => clearInterval(timer);
  }, [isPlaying, plan.mode, activeShot?.id]);

  const selectShot = useCallback(
    (nextIdx: number, playImmediately: boolean) => {
      if (shots.length === 0) return;
      const bounded = Math.max(0, Math.min(shots.length - 1, nextIdx));
      if (bounded === safeIndex) {
        if (playImmediately) {
          completionHandledShotKeyRef.current = null;
          setStreamState((prev) => ({
            ...prev,
            videoEnded: false,
            audioEnded: false,
            videoCurrentTime: 0,
            audioCurrentTime: 0,
            timedCardElapsedMs: 0
          }));
          videoRef.current?.restart(true);
          audioRef.current?.restart(true);
          setIsPlaying(true);
        }
        return;
      }
      void Haptics.selectionAsync();
      setSpeedMenuOpen(false);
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
    },
    [shots.length, safeIndex]
  );

  // Dual-completion gate: advance ONLY when ALL active streams of the shot finish AND isPlaying is still true
  const shotComplete = activeShot !== null && isShotPlaybackComplete(plan, streamState);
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
    setStreamState((prev) => ({
      ...prev,
      videoEnded: false,
      audioEnded: false,
      videoCurrentTime: 0,
      audioCurrentTime: 0,
      timedCardElapsedMs: 0
    }));
    videoRef.current?.restart(true);
    audioRef.current?.restart(true);
    setIsPlaying(true);
  }, [activeShot]);

  const togglePlayPause = useCallback(() => {
    if (!activeShot) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSpeedMenuOpen(false);

    if (isPlaying) {
      pausePlayback();
      return;
    }

    const action = resolveResumeAction(plan, streamState);
    if (action.restartFromZero) {
      completionHandledShotKeyRef.current = null;
      setStreamState((prev) => ({
        ...prev,
        videoEnded: false,
        audioEnded: false,
        videoCurrentTime: 0,
        audioCurrentTime: 0,
        timedCardElapsedMs: 0
      }));
      if (action.playVideo) videoRef.current?.restart(true);
      if (action.playAudio) audioRef.current?.restart(true);
      setIsPlaying(true);
      return;
    }

    setIsPlaying(true);
    if (action.playVideo && streamsReadyToRun) videoRef.current?.play();
    if (action.playAudio && streamsReadyToRun) audioRef.current?.play();
  }, [activeShot, isPlaying, pausePlayback, plan, streamState, streamsReadyToRun]);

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
  const timeline = useMemo(() => computeCombinedTimeline(plan, streamState), [plan, streamState]);

  const handleScrubPress = useCallback(
    (event: GestureResponderEvent) => {
      if (!activeShot || scrubberWidth <= 0 || timeline.durationSec <= 0) return;
      const ratio = Math.min(1, Math.max(0, event.nativeEvent.locationX / scrubberWidth));
      const targetSec = ratio * timeline.durationSec;
      const targets = computeSeekTargets(plan, streamState, targetSec);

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

      setStreamState((prev) => ({
        ...prev,
        videoEnded: targets.videoEnded,
        audioEnded: targets.audioEnded,
        videoCurrentTime: targets.videoSeekSec ?? prev.videoCurrentTime,
        audioCurrentTime: targets.audioSeekSec ?? prev.audioCurrentTime,
        timedCardElapsedMs: targets.timedCardElapsedMs
      }));
    },
    [activeShot, scrubberWidth, timeline.durationSec, plan, streamState]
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

  // Video & Audio event callbacks
  const handleVideoReady = useCallback((durationSeconds: number) => {
    setStreamState((prev) => ({
      ...prev,
      videoReady: true,
      videoDuration: durationSeconds > 0 ? durationSeconds : prev.videoDuration
    }));
  }, []);

  const handleVideoTimeUpdate = useCallback((currentTime: number, durationSeconds: number) => {
    setStreamState((prev) => ({
      ...prev,
      videoCurrentTime: currentTime,
      videoDuration: durationSeconds > 0 ? durationSeconds : prev.videoDuration
    }));
  }, []);

  const handleVideoEnded = useCallback(() => {
    setStreamState((prev) => ({ ...prev, videoEnded: true }));
  }, []);

  const handleVideoError = useCallback(() => {
    setStreamState((prev) => ({ ...prev, videoFailed: true, videoReady: true }));
  }, []);

  const handleAudioReady = useCallback((durationSeconds: number) => {
    setStreamState((prev) => ({
      ...prev,
      audioReady: true,
      audioDuration: durationSeconds > 0 ? durationSeconds : prev.audioDuration
    }));
  }, []);

  const handleAudioTimeUpdate = useCallback((currentTime: number, durationSeconds: number) => {
    setStreamState((prev) => ({
      ...prev,
      audioCurrentTime: currentTime,
      audioDuration: durationSeconds > 0 ? durationSeconds : prev.audioDuration
    }));
  }, []);

  const handleAudioEnded = useCallback(() => {
    setStreamState((prev) => ({ ...prev, audioEnded: true }));
  }, []);

  const handleAudioError = useCallback(() => {
    setStreamState((prev) => ({ ...prev, audioFailed: true, audioReady: true }));
  }, []);

  const modeBadgeLabel = useMemo(() => {
    if (plan.mode === "video+audio") return streamState.audioFailed ? "原声视频" : "音画同步";
    if (plan.mode === "video-only") return activeMedia?.hasEmbeddedAudio ? "原声视频" : "无声画面";
    if (plan.mode === "audio-only") return "配音朗读";
    return "画面停留";
  }, [plan.mode, streamState.audioFailed, activeMedia?.hasEmbeddedAudio]);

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
        onPress={() => selectShot(index, true)}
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

  function renderVideoStage() {
    if (!activeShot) {
      return (
        <View style={styles.center}>
          <Text style={styles.mutedText}>暂无分镜</Text>
        </View>
      );
    }

    const isARoll = /a-?roll|口播/i.test(activeShot.scene);
    const dur = formatDurationLabel(activeShot.duration);
    const showCompactCanvas = !isWide && !theaterMode;

    return (
      <View style={[styles.stagePane, theaterMode && styles.stagePaneTheater]}>
        {/* Synced Headless Audio Track (mounts whenever active shot has narration audio) */}
        {hasAudio && audioUrl ? (
          <SyncedAudioController
            key={`${activeShot.id}-${activeShot.audio?.hash}`}
            ref={audioRef}
            uri={audioUrl}
            shouldPlay={audioShouldPlay}
            playbackRate={playbackRate}
            onReady={handleAudioReady}
            onTimeUpdate={handleAudioTimeUpdate}
            onEnded={handleAudioEnded}
            onError={handleAudioError}
          />
        ) : null}

        {/* Video / Image / A-Roll Canvas with Tap-to-Pause + Horizontal Swipe */}
        <View
          style={[styles.canvasArea, showCompactCanvas ? styles.canvasAreaCompact : styles.canvasAreaFlexible]}
          {...stagePanResponder.panHandlers}
        >
          {activeMedia && mediaUrl ? (
            <Pressable
              onPress={togglePlayPause}
              style={[
                styles.mediaFrame,
                showCompactCanvas
                  ? {
                      width: "100%",
                      aspectRatio: Math.max(0.85, Math.min(2.0, aspectRatio)),
                      maxHeight: Math.min(268, height * 0.34)
                    }
                  : {
                      aspectRatio: Math.max(0.56, Math.min(2.1, aspectRatio)),
                      maxHeight: "100%",
                      maxWidth: "100%"
                    }
              ]}
            >
              {activeMedia.kind === "video" ? (
                <InlineVideoPlayer
                  key={`${activeShot.id}-${activeMedia.hash}`}
                  ref={videoRef}
                  uri={mediaUrl}
                  posterUrl={posterUrl}
                  shouldPlay={videoShouldPlay}
                  muted={effectiveVideoMuted}
                  playbackRate={playbackRate}
                  onReady={handleVideoReady}
                  onTimeUpdate={handleVideoTimeUpdate}
                  onEnded={handleVideoEnded}
                  onError={handleVideoError}
                />
              ) : (
                <Image source={{ uri: mediaUrl }} style={styles.fillImg} contentFit="contain" transition={120} />
              )}

              {/* Subtle Top Status Overlay */}
              <View style={styles.stageOverlayTop} pointerEvents="box-none">
                <View style={styles.modeChip}>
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
                    size={11}
                    color={colors.accent}
                  />
                  <Text style={styles.modeChipText}>{modeBadgeLabel}</Text>
                </View>

                <View style={styles.stageOverlayTopRight}>
                  {activeMedia.kind === "image" ? (
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        pausePlayback();
                        setPreviewImage(mediaUrl);
                      }}
                      style={styles.stageMiniBtn}
                      hitSlop={8}
                    >
                      <Ionicons name="search-outline" size={14} color="#FFFFFF" />
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation();
                      void Haptics.selectionAsync();
                      setTheaterMode((v) => !v);
                    }}
                    style={styles.stageMiniBtn}
                    hitSlop={8}
                  >
                    <Ionicons name={theaterMode ? "contract-outline" : "expand-outline"} size={14} color="#FFFFFF" />
                  </Pressable>
                </View>
              </View>

              {/* Center Play / Buffering Indicator */}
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
            <Pressable
              onPress={togglePlayPause}
              style={[styles.aRollCanvas, theaterMode && styles.aRollCanvasTheater]}
            >
              <View style={styles.aRollBadgeRow}>
                <View style={styles.modeChip}>
                  <Ionicons
                    name={isARoll ? "person-outline" : "document-text-outline"}
                    size={11}
                    color={colors.accent}
                  />
                  <Text style={styles.modeChipText}>{isARoll ? "真人口播位" : modeBadgeLabel}</Text>
                </View>
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    void Haptics.selectionAsync();
                    setTheaterMode((v) => !v);
                  }}
                  style={styles.stageMiniBtn}
                  hitSlop={8}
                >
                  <Ionicons name={theaterMode ? "contract-outline" : "expand-outline"} size={14} color="#FFFFFF" />
                </Pressable>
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

          {activeMediaList.length > 1 ? (
            <View style={styles.multiDots}>
              {activeMediaList.map((m, idx) => (
                <Pressable
                  key={m.hash + idx}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setMediaIdx(idx);
                  }}
                  style={[styles.dotPill, idx === safeMediaIdx && styles.dotPillActive]}
                />
              ))}
            </View>
          ) : null}
        </View>

        {/* Caption Area (shown cleanly for shots with visual media) */}
        {activeMedia ? (
          <Pressable
            onPress={() => setScriptExpanded((v) => !v)}
            style={styles.captionCard}
          >
            <View style={styles.captionHeader}>
              <Text style={styles.shotNumLabel}>#{activeShot.shotNumber.padStart(2, "0")}</Text>
              {activeShot.scene ? <Text style={styles.sceneTag}>{activeShot.scene}</Text> : null}
              {dur ? <Text style={styles.durTag}>{dur}</Text> : null}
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
              <Text style={styles.scriptMain} numberOfLines={theaterMode ? 4 : 2}>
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
            <Ionicons name="refresh" size={17} color={colors.textSecondary} />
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
            <Ionicons name="play-skip-back" size={18} color={colors.text} />
          </Pressable>

          <Pressable
            onPress={togglePlayPause}
            style={({ pressed }) => [styles.primaryPlayBtn, pressed && { transform: [{ scale: 0.95 }] }]}
            hitSlop={6}
            accessibilityLabel={isPlaying ? "暂停" : "播放"}
          >
            <Ionicons
              name={isPlaying ? "pause" : "play"}
              size={22}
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
            <Ionicons name="play-skip-forward" size={18} color={colors.text} />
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
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom", "left", "right"]}>
      {/* Compact Header with Shot Counter & Dedicated Auto-Advance Toggle */}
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
            <Ionicons name="refresh" size={17} color={colors.textSecondary} />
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
      ) : theaterMode ? (
        <View style={styles.theaterContainer}>{renderVideoStage()}</View>
      ) : isWide ? (
        /* Foldable / Landscape 2-column layout */
        <View style={styles.splitContainer}>
          <View style={[styles.leftColumn, { width: Math.min(340, Math.max(230, Math.round(width * 0.36))) }]}>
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
          <View style={styles.rightColumn}>{renderVideoStage()}</View>
        </View>
      ) : (
        /* Portrait layout: Top = Video & Controls Stage, Bottom = Storyboard List */
        <View style={styles.portraitContainer}>
          <View style={styles.portraitTop}>{renderVideoStage()}</View>
          <View style={styles.portraitDivider} />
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
      )}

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
    height: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  headerBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center"
  },
  headerCenter: {
    flex: 1,
    gap: 1
  },
  headerTitle: {
    fontSize: 14.5,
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
    paddingHorizontal: 10,
    height: 30,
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
    paddingVertical: 8,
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
  theaterContainer: {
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
  portraitContainer: {
    flex: 1
  },
  portraitTop: {
    backgroundColor: "#0D0F13"
  },
  portraitDivider: {
    height: 1,
    backgroundColor: colors.border
  },
  // Storyboard row
  listContent: {
    padding: 8,
    gap: 6
  },
  shotRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 8,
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
    width: 78,
    height: 46,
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
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center"
  },
  rowBody: {
    flex: 1,
    gap: 4
  },
  rowScript: {
    fontSize: 13,
    lineHeight: 18,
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
    fontVariant: ["tabular-nums"]
  },
  rowARollDot: {
    fontSize: 10,
    color: colors.accent,
    fontWeight: "600"
  },
  // Stage
  stagePane: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 9
  },
  stagePaneTheater: {
    flex: 1,
    justifyContent: "space-between",
    paddingVertical: 14
  },
  canvasArea: {
    alignItems: "center",
    justifyContent: "center"
  },
  canvasAreaFlexible: {
    flex: 1,
    minHeight: 180
  },
  canvasAreaCompact: {
    width: "100%"
  },
  mediaFrame: {
    width: "100%",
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
  stageOverlayTop: {
    position: "absolute",
    top: 8,
    left: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  stageOverlayTopRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  modeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(17, 19, 23, 0.78)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full
  },
  modeChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.text
  },
  stageMiniBtn: {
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
    backgroundColor: "rgba(0, 0, 0, 0.24)"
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
    width: "100%",
    minHeight: 156,
    maxHeight: 230,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    padding: 12,
    justifyContent: "space-between",
    gap: 10
  },
  aRollCanvasTheater: {
    flex: 1,
    maxHeight: "100%"
  },
  aRollBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  aRollScroll: {
    flexGrow: 0
  },
  aRollScrollContent: {
    paddingVertical: 6,
    paddingHorizontal: 6
  },
  aRollTitle: {
    color: colors.text,
    fontSize: 16.5,
    lineHeight: 26,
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
    gap: 6,
    marginTop: 7
  },
  dotPill: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceSoft
  },
  dotPillActive: {
    width: 20,
    backgroundColor: colors.accent
  },
  // Caption
  captionCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 5
  },
  captionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7
  },
  shotNumLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.accent,
    fontVariant: ["tabular-nums"]
  },
  sceneTag: {
    fontSize: 11,
    color: colors.textSecondary,
    backgroundColor: colors.surfaceSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6
  },
  durTag: {
    fontSize: 11,
    color: colors.textMuted,
    fontVariant: ["tabular-nums"]
  },
  spacer: {
    flex: 1
  },
  expandHint: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: "600"
  },
  scriptScrollExpanded: {
    maxHeight: 150
  },
  scriptMain: {
    color: colors.text,
    fontSize: 14.5,
    lineHeight: 22
  },
  // Unified timeline scrubber
  scrubberWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10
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
    height: 22,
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
    paddingHorizontal: 12,
    paddingVertical: 6,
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
    width: 40,
    height: 40,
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
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center"
  },
  rateBtn: {
    minWidth: 48,
    height: 40,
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
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.textSecondary,
    fontVariant: ["tabular-nums"]
  },
  rateBtnTextActive: {
    color: colors.accent
  },
  lightbox: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.96)",
    justifyContent: "center"
  }
});
