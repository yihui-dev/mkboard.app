export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];
export const DEFAULT_PLAYBACK_RATE: PlaybackRate = 1;

export type ShotPlaybackMode = "video+audio" | "video-only" | "audio-only" | "timed-card";

export interface ShotPlaybackPlan {
  mode: ShotPlaybackMode;
  videoMuted: boolean;
  requiresVideo: boolean;
  requiresAudio: boolean;
}

export interface ShotStreamState {
  shotKey: string;
  videoReady: boolean;
  audioReady: boolean;
  videoEnded: boolean;
  audioEnded: boolean;
  videoFailed: boolean;
  audioFailed: boolean;
  videoCurrentTime: number;
  videoDuration: number;
  audioCurrentTime: number;
  audioDuration: number;
  timedCardElapsedMs: number;
  timedCardDurationMs: number;
}

export const INITIAL_SHOT_STREAM_STATE: ShotStreamState = {
  shotKey: "",
  videoReady: false,
  audioReady: false,
  videoEnded: false,
  audioEnded: false,
  videoFailed: false,
  audioFailed: false,
  videoCurrentTime: 0,
  videoDuration: 0,
  audioCurrentTime: 0,
  audioDuration: 0,
  timedCardElapsedMs: 0,
  timedCardDurationMs: 4000
};

export function createInitialShotStreamState(shotKey: string, timedCardDurationMs = 4000): ShotStreamState {
  return {
    ...INITIAL_SHOT_STREAM_STATE,
    shotKey,
    timedCardDurationMs
  };
}

/**
 * Prevents stale completion/time state from the previous shot from ever leaking into the newly
 * selected shot during the first render before effects flush (which previously caused auto-play
 * to skip directly to the shot after next).
 */
export function resolveActiveShotStreamState(
  state: ShotStreamState,
  activeShotKey: string,
  fallbackDurationMs = 4000
): ShotStreamState {
  if (state.shotKey === activeShotKey) {
    return state;
  }
  return createInitialShotStreamState(activeShotKey, fallbackDurationMs);
}

const END_TOLERANCE_SECONDS = 0.12;
const FALLBACK_MIN_SECONDS = 2.5;
const FALLBACK_MAX_SECONDS = 15;
const FALLBACK_DEFAULT_SECONDS = 4;

export function normalizePlaybackRate(raw: number | string | null | undefined): PlaybackRate {
  const num = typeof raw === "string" ? Number.parseFloat(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(num)) return DEFAULT_PLAYBACK_RATE;
  let closest: PlaybackRate = DEFAULT_PLAYBACK_RATE;
  let minDiff = Infinity;
  for (const rate of PLAYBACK_RATES) {
    const diff = Math.abs(rate - num);
    if (diff < minDiff) {
      minDiff = diff;
      closest = rate;
    }
  }
  return closest;
}

export function nextPlaybackRate(current: number): PlaybackRate {
  const normalized = normalizePlaybackRate(current);
  const idx = PLAYBACK_RATES.indexOf(normalized);
  return PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
}

export function formatPlaybackRateLabel(rate: number): string {
  const normalized = normalizePlaybackRate(rate);
  return `${normalized}x`;
}

export function formatClockSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const rounded = Math.floor(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function parseShotDurationSeconds(raw: string | null | undefined): number | null {
  const text = (raw || "").trim();
  if (!text) return null;
  const clock = /^(\d{1,2}):(\d{2})(?:\.(\d+))?$/.exec(text);
  if (clock) {
    const mins = Number.parseInt(clock[1], 10);
    const secs = Number.parseInt(clock[2], 10);
    const frac = clock[3] ? Number.parseFloat(`0.${clock[3]}`) : 0;
    const total = mins * 60 + secs + frac;
    return total > 0 ? total : null;
  }
  const numMatch = /(\d+(?:\.\d+)?)/.exec(text);
  if (!numMatch) return null;
  const val = Number.parseFloat(numMatch[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

export function resolveFallbackShotDurationMs(rawDuration: string | null | undefined, playbackRate: number): number {
  const parsed = parseShotDurationSeconds(rawDuration);
  const baseSeconds = parsed === null ? FALLBACK_DEFAULT_SECONDS : Math.min(FALLBACK_MAX_SECONDS, Math.max(FALLBACK_MIN_SECONDS, parsed));
  const rate = normalizePlaybackRate(playbackRate);
  return Math.max(1200, Math.round((baseSeconds * 1000) / rate));
}

export function resolveShotPlaybackPlan(input: { hasVideo: boolean; hasAudio: boolean }): ShotPlaybackPlan {
  if (input.hasVideo && input.hasAudio) {
    return {
      mode: "video+audio",
      videoMuted: true,
      requiresVideo: true,
      requiresAudio: true
    };
  }
  if (input.hasVideo) {
    return {
      mode: "video-only",
      videoMuted: false,
      requiresVideo: true,
      requiresAudio: false
    };
  }
  if (input.hasAudio) {
    return {
      mode: "audio-only",
      videoMuted: false,
      requiresVideo: false,
      requiresAudio: true
    };
  }
  return {
    mode: "timed-card",
    videoMuted: false,
    requiresVideo: false,
    requiresAudio: false
  };
}

export function shouldStreamsStartTogether(
  plan: ShotPlaybackPlan,
  state: Pick<ShotStreamState, "videoReady" | "audioReady" | "videoFailed" | "audioFailed">,
  readyWaitTimedOut = false
): boolean {
  if (plan.mode === "timed-card") return true;
  if (plan.mode === "video-only") return state.videoReady || state.videoFailed || readyWaitTimedOut;
  if (plan.mode === "audio-only") return state.audioReady || state.audioFailed || readyWaitTimedOut;
  const videoOk = state.videoReady || state.videoFailed;
  const audioOk = state.audioReady || state.audioFailed;
  if (videoOk && audioOk) return true;
  // If audio is ready and video timed out loading, let audio proceed instead of stalling forever
  if (readyWaitTimedOut && (videoOk || audioOk)) return true;
  return false;
}

export function isShotPlaybackComplete(
  plan: ShotPlaybackPlan,
  state: Pick<ShotStreamState, "videoEnded" | "audioEnded" | "videoFailed" | "audioFailed" | "timedCardElapsedMs" | "timedCardDurationMs">
): boolean {
  if (plan.mode === "video+audio") {
    return (state.videoEnded || state.videoFailed) && (state.audioEnded || state.audioFailed);
  }
  if (plan.mode === "video-only") {
    return state.videoEnded || state.videoFailed;
  }
  if (plan.mode === "audio-only") {
    return state.audioEnded || state.audioFailed;
  }
  return state.timedCardDurationMs > 0 && state.timedCardElapsedMs >= state.timedCardDurationMs;
}

export function resolveResumeAction(
  plan: ShotPlaybackPlan,
  state: Pick<ShotStreamState, "videoEnded" | "audioEnded" | "videoFailed" | "audioFailed" | "timedCardElapsedMs" | "timedCardDurationMs">
): { restartFromZero: boolean; playVideo: boolean; playAudio: boolean } {
  if (isShotPlaybackComplete(plan, state)) {
    return {
      restartFromZero: true,
      playVideo: plan.requiresVideo && !state.videoFailed,
      playAudio: plan.requiresAudio && !state.audioFailed
    };
  }
  return {
    restartFromZero: false,
    playVideo: plan.requiresVideo && !state.videoEnded && !state.videoFailed,
    playAudio: plan.requiresAudio && !state.audioEnded && !state.audioFailed
  };
}

export function computeCombinedTimeline(
  plan: ShotPlaybackPlan,
  state: Pick<
    ShotStreamState,
    | "videoCurrentTime"
    | "videoDuration"
    | "videoEnded"
    | "videoFailed"
    | "audioCurrentTime"
    | "audioDuration"
    | "audioEnded"
    | "audioFailed"
    | "timedCardElapsedMs"
    | "timedCardDurationMs"
  >
): { currentSec: number; durationSec: number; progress: number } {
  if (plan.mode === "timed-card") {
    const durationSec = Math.max(0, state.timedCardDurationMs / 1000);
    const currentSec = Math.min(durationSec, Math.max(0, state.timedCardElapsedMs / 1000));
    return {
      currentSec,
      durationSec,
      progress: durationSec > 0 ? Math.min(1, currentSec / durationSec) : 0
    };
  }
  const vDur = plan.requiresVideo && !state.videoFailed && Number.isFinite(state.videoDuration) ? Math.max(0, state.videoDuration) : 0;
  const aDur = plan.requiresAudio && !state.audioFailed && Number.isFinite(state.audioDuration) ? Math.max(0, state.audioDuration) : 0;
  const durationSec = Math.max(vDur, aDur);

  const vCur = plan.requiresVideo && !state.videoFailed ? (state.videoEnded && vDur > 0 ? vDur : Math.max(0, state.videoCurrentTime)) : 0;
  const aCur = plan.requiresAudio && !state.audioFailed ? (state.audioEnded && aDur > 0 ? aDur : Math.max(0, state.audioCurrentTime)) : 0;

  let currentSec = 0;
  if (plan.mode === "video+audio") {
    // Follow the longer track when known, or whichever stream is still active
    if (aDur >= vDur && aDur > 0) {
      currentSec = aCur;
    } else if (vDur > 0) {
      currentSec = vCur;
    } else {
      currentSec = Math.max(vCur, aCur);
    }
  } else if (plan.mode === "video-only") {
    currentSec = vCur;
  } else {
    currentSec = aCur;
  }

  if (durationSec > 0) {
    currentSec = Math.min(durationSec, Math.max(0, currentSec));
  }
  return {
    currentSec,
    durationSec,
    progress: durationSec > 0 ? Math.min(1, Math.max(0, currentSec / durationSec)) : 0
  };
}

export function computeSeekTargets(
  plan: ShotPlaybackPlan,
  state: Pick<ShotStreamState, "videoDuration" | "audioDuration" | "timedCardDurationMs">,
  rawTargetSec: number
): {
  videoSeekSec: number | null;
  audioSeekSec: number | null;
  videoEnded: boolean;
  audioEnded: boolean;
  timedCardElapsedMs: number;
} {
  const targetSec = Math.max(0, Number.isFinite(rawTargetSec) ? rawTargetSec : 0);
  if (plan.mode === "timed-card") {
    const ms = Math.min(state.timedCardDurationMs, Math.round(targetSec * 1000));
    return {
      videoSeekSec: null,
      audioSeekSec: null,
      videoEnded: false,
      audioEnded: false,
      timedCardElapsedMs: ms
    };
  }

  let videoSeekSec: number | null = null;
  let videoEnded = false;
  if (plan.requiresVideo) {
    if (state.videoDuration > 0 && targetSec >= state.videoDuration - END_TOLERANCE_SECONDS) {
      videoSeekSec = Math.max(0, state.videoDuration - 0.05);
      videoEnded = true;
    } else {
      videoSeekSec = targetSec;
      videoEnded = false;
    }
  }

  let audioSeekSec: number | null = null;
  let audioEnded = false;
  if (plan.requiresAudio) {
    if (state.audioDuration > 0 && targetSec >= state.audioDuration - END_TOLERANCE_SECONDS) {
      audioSeekSec = Math.max(0, state.audioDuration - 0.05);
      audioEnded = true;
    } else {
      audioSeekSec = targetSec;
      audioEnded = false;
    }
  }

  return {
    videoSeekSec,
    audioSeekSec,
    videoEnded,
    audioEnded,
    timedCardElapsedMs: 0
  };
}

export function shouldAutoAdvanceAfterCompletion(input: {
  isPlaying: boolean;
  autoAdvance: boolean;
  currentIndex: number;
  shotCount: number;
}): { nextIndex: number | null; keepPlaying: boolean } {
  // Pause strictly halts playback and never auto-advances
  if (!input.isPlaying) {
    return { nextIndex: null, keepPlaying: false };
  }
  if (input.autoAdvance && input.currentIndex + 1 < input.shotCount) {
    return { nextIndex: input.currentIndex + 1, keepPlaying: true };
  }
  return { nextIndex: null, keepPlaying: false };
}

/**
 * Computes the largest pixel box matching `aspectRatio` (width / height) that fits completely
 * inside `containerWidth x containerHeight` without clipping or Yoga aspectRatio shrinkage.
 */
export function fitMediaBox(
  containerWidth: number,
  containerHeight: number,
  aspectRatio: number
): { width: number; height: number } | null {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    !Number.isFinite(aspectRatio) ||
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    aspectRatio <= 0
  ) {
    return null;
  }
  let width = containerWidth;
  let height = width / aspectRatio;
  if (height > containerHeight) {
    height = containerHeight;
    width = height * aspectRatio;
  }
  return {
    width: Math.max(1, Math.floor(width)),
    height: Math.max(1, Math.floor(height))
  };
}

