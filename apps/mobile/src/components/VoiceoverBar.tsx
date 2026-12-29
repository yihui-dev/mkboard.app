import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";

export interface SyncedAudioHandle {
  seekTo: (seconds: number) => void;
  restart: (autoPlay?: boolean) => void;
  pause: () => void;
  play: () => void;
}

export interface SyncedAudioControllerProps {
  uri: string;
  shouldPlay: boolean;
  playbackRate: number;
  onReady?: (durationSeconds: number) => void;
  onTimeUpdate?: (currentTime: number, durationSeconds: number) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
}

/**
 * Headless audio track engine synchronized with StoryboardScreen & InlineVideoPlayer.
 * Uses `downloadFirst: true` so short narration MP3s buffer locally before starting in lockstep
 * with video frame 0, eliminating Android network jitter and audio/video drift.
 */
export const SyncedAudioController = forwardRef<SyncedAudioHandle, SyncedAudioControllerProps>(
  function SyncedAudioController({ uri, shouldPlay, playbackRate, onReady, onTimeUpdate, onEnded, onError }, ref) {
    const player = useAudioPlayer(uri, { updateInterval: 150, downloadFirst: true });
    const status = useAudioPlayerStatus(player);

    const shouldPlayRef = useRef(shouldPlay);
    shouldPlayRef.current = shouldPlay;
    const rateRef = useRef(playbackRate);
    rateRef.current = playbackRate;

    const readyNotifiedRef = useRef(false);
    const endedNotifiedRef = useRef(false);
    const prevDidJustFinishRef = useRef(false);
    const errorNotifiedRef = useRef<string | null>(null);

    const onReadyRef = useRef(onReady);
    onReadyRef.current = onReady;
    const onTimeUpdateRef = useRef(onTimeUpdate);
    onTimeUpdateRef.current = onTimeUpdate;
    const onEndedRef = useRef(onEnded);
    onEndedRef.current = onEnded;
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;

    const applyRate = (rate: number) => {
      try {
        player.shouldCorrectPitch = true;
        player.setPlaybackRate(rate, "high");
      } catch {
        try {
          player.playbackRate = rate;
        } catch {
          // ignore
        }
      }
    };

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
            void player.seekTo(clamped);
          } catch {
            // ignore
          }
        },
        restart(autoPlay?: boolean) {
          try {
            endedNotifiedRef.current = false;
            applyRate(rateRef.current);
            void player.seekTo(0).then(() => {
              if (autoPlay ?? shouldPlayRef.current) {
                applyRate(rateRef.current);
                player.play();
              }
            });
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
            applyRate(rateRef.current);
            player.play();
          } catch {
            // ignore
          }
        }
      }),
      [player]
    );

    useEffect(() => {
      readyNotifiedRef.current = false;
      endedNotifiedRef.current = false;
      prevDidJustFinishRef.current = false;
      errorNotifiedRef.current = null;
    }, [uri]);

    // Update playback speed immediately (live mid-playback)
    useEffect(() => {
      applyRate(playbackRate);
    }, [player, playbackRate, status.isLoaded]);

    // Notify ready once audio is downloaded & loaded
    useEffect(() => {
      if (status.isLoaded && !readyNotifiedRef.current) {
        readyNotifiedRef.current = true;
        applyRate(rateRef.current);
        onReadyRef.current?.(Number.isFinite(status.duration) ? Math.max(0, status.duration) : 0);
      }
    }, [status.isLoaded, status.duration]);

    // Strictly enforce desired play/pause state
    useEffect(() => {
      try {
        if (shouldPlay) {
          if (status.isLoaded && !endedNotifiedRef.current) {
            applyRate(rateRef.current);
            if (!status.playing) {
              player.play();
            }
          }
        } else if (status.playing || player.playing) {
          player.pause();
        }
      } catch {
        // ignore
      }
    }, [player, shouldPlay, status.isLoaded, status.playing]);

    // Report playback progress updates
    useEffect(() => {
      if (!status.isLoaded) return;
      const dur = Number.isFinite(status.duration) && status.duration > 0 ? status.duration : 0;
      const cur = Number.isFinite(status.currentTime) && status.currentTime >= 0 ? status.currentTime : 0;
      onTimeUpdateRef.current?.(cur, dur);
    }, [status.isLoaded, status.currentTime, status.duration]);

    // Report completion cleanly once on the rising edge of didJustFinish
    useEffect(() => {
      if (!status.isLoaded) return;
      const finished = Boolean(status.didJustFinish);
      const risingEdge = finished && !prevDidJustFinishRef.current;
      prevDidJustFinishRef.current = finished;
      if (risingEdge && !endedNotifiedRef.current) {
        endedNotifiedRef.current = true;
        try {
          player.pause();
        } catch {
          // ignore
        }
        const dur = Number.isFinite(status.duration) && status.duration > 0 ? status.duration : status.currentTime || 0;
        onTimeUpdateRef.current?.(dur, dur);
        onEndedRef.current?.();
      }
    }, [status.isLoaded, status.didJustFinish, status.duration, status.currentTime, player]);

    // Report load/playback error so video never stalls
    useEffect(() => {
      if (status.error && errorNotifiedRef.current !== status.error) {
        errorNotifiedRef.current = status.error;
        onErrorRef.current?.(status.error);
      }
    }, [status.error]);

    return null;
  }
);
