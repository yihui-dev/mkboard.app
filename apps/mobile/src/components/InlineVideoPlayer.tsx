import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";

export interface InlineVideoPlayerHandle {
  seekTo: (seconds: number) => void;
  restart: (autoPlay?: boolean) => void;
  pause: () => void;
  play: () => void;
}

export interface InlineVideoPlayerProps {
  uri: string;
  posterUrl?: string | null;
  shouldPlay: boolean;
  muted: boolean;
  playbackRate: number;
  onReady?: (durationSeconds: number) => void;
  onTimeUpdate?: (currentTime: number, durationSeconds: number) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
}

export const InlineVideoPlayer = forwardRef<InlineVideoPlayerHandle, InlineVideoPlayerProps>(function InlineVideoPlayer(
  { uri, posterUrl, shouldPlay, muted, playbackRate, onReady, onTimeUpdate, onEnded, onError },
  ref
) {
  const [firstFrameRendered, setFirstFrameRendered] = useState(false);

  const shouldPlayRef = useRef(shouldPlay);
  shouldPlayRef.current = shouldPlay;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const rateRef = useRef(playbackRate);
  rateRef.current = playbackRate;

  const readyNotifiedRef = useRef(false);
  const endedNotifiedRef = useRef(false);

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.audioMixingMode = "mixWithOthers";
    p.muted = mutedRef.current;
    p.preservesPitch = true;
    p.playbackRate = rateRef.current;
    p.timeUpdateEventInterval = 0.2;
    p.keepScreenOnWhilePlaying = true;
  });

  useImperativeHandle(
    ref,
    () => ({
      seekTo(seconds: number) {
        try {
          const safeSec = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
          const dur = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0;
          const clamped = dur > 0 ? Math.min(safeSec, Math.max(0, dur - 0.05)) : safeSec;
          if (dur <= 0 || clamped < dur - 0.12) {
            endedNotifiedRef.current = false;
          }
          player.currentTime = clamped;
        } catch {
          // ignore native player seek error if released
        }
      },
      restart(autoPlay?: boolean) {
        try {
          endedNotifiedRef.current = false;
          player.currentTime = 0;
          player.muted = mutedRef.current;
          player.preservesPitch = true;
          player.playbackRate = rateRef.current;
          if (autoPlay ?? shouldPlayRef.current) {
            player.play();
          }
        } catch {
          // ignore
        }
      },
      pause() {
        try {
          player.pause();
        } catch {
          // ignore
        }
      },
      play() {
        try {
          player.muted = mutedRef.current;
          player.preservesPitch = true;
          player.playbackRate = rateRef.current;
          player.play();
        } catch {
          // ignore
        }
      }
    }),
    [player]
  );

  useEffect(() => {
    setFirstFrameRendered(false);
    readyNotifiedRef.current = false;
    endedNotifiedRef.current = false;
  }, [uri]);

  // Keep muted & playback rate synchronized at all times
  useEffect(() => {
    try {
      player.muted = muted;
      player.preservesPitch = true;
      player.playbackRate = playbackRate;
    } catch {
      // ignore if native player already released
    }
  }, [player, muted, playbackRate]);

  // Strictly enforce desired play/pause state
  useEffect(() => {
    try {
      if (shouldPlay) {
        if (!endedNotifiedRef.current) {
          player.muted = mutedRef.current;
          player.preservesPitch = true;
          player.playbackRate = rateRef.current;
          player.play();
        }
      } else {
        player.pause();
      }
    } catch {
      // ignore
    }
  }, [player, shouldPlay]);

  // Subscribe to native player status, time updates, and completion
  useEffect(() => {
    const notifyReady = (dur: number) => {
      if (readyNotifiedRef.current) return;
      readyNotifiedRef.current = true;
      const safeDur = Number.isFinite(dur) && dur > 0 ? dur : Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0;
      onReadyRef.current?.(safeDur);
      // Apply current play/pause state right as the player becomes ready
      try {
        player.muted = mutedRef.current;
        player.preservesPitch = true;
        player.playbackRate = rateRef.current;
        if (shouldPlayRef.current && !endedNotifiedRef.current) {
          player.play();
        } else {
          player.pause();
        }
      } catch {
        // ignore
      }
    };

    if (player.status === "readyToPlay") {
      notifyReady(player.duration);
    }

    const statusSub = player.addListener("statusChange", ({ status, error }) => {
      if (status === "readyToPlay") {
        notifyReady(player.duration);
      } else if (status === "error") {
        onErrorRef.current?.(error?.message || "视频加载失败");
      }
    });

    const loadSub = player.addListener("sourceLoad", ({ duration }) => {
      if (Number.isFinite(duration) && duration > 0) {
        onTimeUpdateRef.current?.(player.currentTime || 0, duration);
      }
    });

    const timeSub = player.addListener("timeUpdate", ({ currentTime }) => {
      const dur = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : 0;
      onTimeUpdateRef.current?.(Math.max(0, currentTime), dur);
    });

    const endSub = player.addListener("playToEnd", () => {
      if (endedNotifiedRef.current) return;
      endedNotifiedRef.current = true;
      try {
        player.pause();
      } catch {
        // ignore
      }
      const dur = Number.isFinite(player.duration) && player.duration > 0 ? player.duration : player.currentTime || 0;
      onTimeUpdateRef.current?.(dur, dur);
      onEndedRef.current?.();
    });

    return () => {
      statusSub.remove();
      loadSub.remove();
      timeSub.remove();
      endSub.remove();
    };
  }, [player]);

  return (
    <View style={styles.container}>
      {posterUrl && !firstFrameRendered ? (
        <Image source={{ uri: posterUrl }} style={styles.poster} contentFit="contain" transition={80} />
      ) : null}
      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls={false}
        useExoShutter={false}
        surfaceType={Platform.OS === "android" ? "textureView" : "surfaceView"}
        onFirstFrameRender={() => setFirstFrameRendered(true)}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#000000"
  },
  poster: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0
  },
  video: {
    width: "100%",
    height: "100%"
  }
});
