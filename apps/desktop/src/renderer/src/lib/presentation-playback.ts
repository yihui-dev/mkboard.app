// Auto-play rules for the presentation preview: a shot only finishes once both its narration and
// its video have finished, whichever of the two is longer.

const VIDEO_END_TOLERANCE_SECONDS = 0.08;
const VIDEO_STALL_TIMEOUT_MS = 8000;
const VIDEO_POLL_INTERVAL_MS = 250;
const NETWORK_NO_SOURCE = 3;

export type PlaybackResult = { completed: boolean };

export type ShotPlaybackOutcome = "advance" | "stop" | "cancelled";

export function isVideoAtEnd(video: HTMLVideoElement | null): boolean {
  if (!video) return false;
  if (video.ended) return true;
  return (
    Number.isFinite(video.duration) &&
    video.duration > 0 &&
    video.currentTime >= video.duration - VIDEO_END_TOLERANCE_SECONDS
  );
}

/** Sets the default rate too, because (re)loading a media element resets playbackRate to it. */
export function applyVideoPlaybackRate(video: HTMLVideoElement, rate: number): void {
  video.defaultPlaybackRate = rate;
  video.playbackRate = rate;
}

/**
 * Resolves with completed: true when the video ends, fails, or makes no progress for stallTimeoutMs,
 * so a broken file can never block auto-play. Resolves with completed: false when the user pauses it
 * or the run is cancelled.
 */
export function waitForVideoToEnd(
  video: HTMLVideoElement,
  options: { isCancelled: () => boolean; stallTimeoutMs?: number; pollIntervalMs?: number }
): Promise<PlaybackResult> {
  const stallTimeoutMs = options.stallTimeoutMs ?? VIDEO_STALL_TIMEOUT_MS;
  const hasFailed = () => Boolean(video.error) || video.networkState === NETWORK_NO_SOURCE;
  if (options.isCancelled()) return Promise.resolve({ completed: false });
  if (video.ended || hasFailed() || (video.paused && isVideoAtEnd(video))) return Promise.resolve({ completed: true });

  return new Promise((resolvePlayback) => {
    let lastTime = video.currentTime;
    let lastProgressAt = Date.now();

    const finish = (completed: boolean) => {
      clearInterval(pollTimer);
      video.removeEventListener("ended", onDone);
      video.removeEventListener("error", onDone);
      video.removeEventListener("pause", onPause);
      resolvePlayback({ completed });
    };
    const onDone = () => finish(true);
    const onPause = () => {
      // The event is asynchronous: playback may already have resumed, or a scrub may be in progress.
      if (isVideoAtEnd(video)) finish(true);
      else if (video.paused && !video.seeking) finish(false);
    };
    const pollTimer = setInterval(() => {
      if (options.isCancelled()) {
        finish(false);
      } else if (hasFailed()) {
        finish(true);
      } else if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        lastProgressAt = Date.now();
      } else if (Date.now() - lastProgressAt >= stallTimeoutMs) {
        finish(true);
      }
    }, options.pollIntervalMs ?? VIDEO_POLL_INTERVAL_MS);

    video.addEventListener("ended", onDone);
    video.addEventListener("error", onDone);
    video.addEventListener("pause", onPause);
  });
}

/**
 * Plays one shot and says whether auto-play may move on. The narration step starts the video itself;
 * the video step then waits for whatever is left of it.
 */
export async function playShotToCompletion(shot: {
  steps: Array<() => Promise<PlaybackResult>>;
  isCancelled: () => boolean;
}): Promise<ShotPlaybackOutcome> {
  for (const step of shot.steps) {
    const result = await step();
    if (shot.isCancelled()) return "cancelled";
    if (!result.completed) return "stop";
  }
  return "advance";
}
