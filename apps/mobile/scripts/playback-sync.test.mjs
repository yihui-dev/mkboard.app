import test from "node:test";
import assert from "node:assert/strict";
import {
  INITIAL_SHOT_STREAM_STATE,
  computeCombinedTimeline,
  computeSeekTargets,
  createInitialShotStreamState,
  fitMediaBox,
  formatClockSeconds,
  formatPlaybackRateLabel,
  isShotPlaybackComplete,
  nextPlaybackRate,
  normalizePlaybackRate,
  parseShotDurationSeconds,
  resolveActiveShotStreamState,
  resolveFallbackShotDurationMs,
  resolveResumeAction,
  resolveShotPlaybackPlan,
  shouldAutoAdvanceAfterCompletion,
  shouldStreamsStartTogether
} from "../src/lib/playback-sync.ts";

test("resolveShotPlaybackPlan pairs video+audio with muted video, unmutes video-only, and handles audio-only & timed-card", () => {
  assert.deepEqual(resolveShotPlaybackPlan({ hasVideo: true, hasAudio: true }), {
    mode: "video+audio",
    videoMuted: true,
    requiresVideo: true,
    requiresAudio: true
  });
  assert.deepEqual(resolveShotPlaybackPlan({ hasVideo: true, hasAudio: false }), {
    mode: "video-only",
    videoMuted: false,
    requiresVideo: true,
    requiresAudio: false
  });
  assert.deepEqual(resolveShotPlaybackPlan({ hasVideo: false, hasAudio: true }), {
    mode: "audio-only",
    videoMuted: false,
    requiresVideo: false,
    requiresAudio: true
  });
  assert.deepEqual(resolveShotPlaybackPlan({ hasVideo: false, hasAudio: false }), {
    mode: "timed-card",
    videoMuted: false,
    requiresVideo: false,
    requiresAudio: false
  });
});

test("video+audio waits for both streams to load before starting together, and completes only when BOTH finish", () => {
  const plan = resolveShotPlaybackPlan({ hasVideo: true, hasAudio: true });

  // Neither ready -> wait
  assert.equal(shouldStreamsStartTogether(plan, INITIAL_SHOT_STREAM_STATE), false);
  // Only video ready -> hold video at frame 0 so it never runs ahead of buffering audio
  assert.equal(shouldStreamsStartTogether(plan, { ...INITIAL_SHOT_STREAM_STATE, videoReady: true }), false);
  // Both ready -> launch together in lockstep
  assert.equal(shouldStreamsStartTogether(plan, { ...INITIAL_SHOT_STREAM_STATE, videoReady: true, audioReady: true }), true);
  // Safety timeout if video fails to load while audio is ready -> don't stall forever
  assert.equal(shouldStreamsStartTogether(plan, { ...INITIAL_SHOT_STREAM_STATE, audioReady: true }, true), true);

  // Video ends first, narration still playing -> NOT complete
  assert.equal(isShotPlaybackComplete(plan, { ...INITIAL_SHOT_STREAM_STATE, videoEnded: true, audioEnded: false }), false);
  // Narration ends first, video still playing -> NOT complete
  assert.equal(isShotPlaybackComplete(plan, { ...INITIAL_SHOT_STREAM_STATE, videoEnded: false, audioEnded: true }), false);
  // Both finished -> complete!
  assert.equal(isShotPlaybackComplete(plan, { ...INITIAL_SHOT_STREAM_STATE, videoEnded: true, audioEnded: true }), true);
  // Broken video never blocks completion once narration finishes
  assert.equal(isShotPlaybackComplete(plan, { ...INITIAL_SHOT_STREAM_STATE, videoFailed: true, audioEnded: true }), true);
});

test("pause strictly stops auto-advance, and resume never restarts an already-finished track", () => {
  const plan = resolveShotPlaybackPlan({ hasVideo: true, hasAudio: true });

  // Paused -> NEVER auto-advances even if autoAdvance toggle is true
  assert.deepEqual(
    shouldAutoAdvanceAfterCompletion({ isPlaying: false, autoAdvance: true, currentIndex: 0, shotCount: 10 }),
    { nextIndex: null, keepPlaying: false }
  );
  // Playing with autoAdvance -> advances to next shot
  assert.deepEqual(
    shouldAutoAdvanceAfterCompletion({ isPlaying: true, autoAdvance: true, currentIndex: 2, shotCount: 10 }),
    { nextIndex: 3, keepPlaying: true }
  );
  // Playing on last shot -> stops cleanly
  assert.deepEqual(
    shouldAutoAdvanceAfterCompletion({ isPlaying: true, autoAdvance: true, currentIndex: 9, shotCount: 10 }),
    { nextIndex: null, keepPlaying: false }
  );

  // Resume when audio already finished and only video remains -> only resume video!
  assert.deepEqual(
    resolveResumeAction(plan, { ...INITIAL_SHOT_STREAM_STATE, audioEnded: true, videoEnded: false }),
    { restartFromZero: false, playVideo: true, playAudio: false }
  );
  // Resume when video already finished and only audio remains -> only resume audio!
  assert.deepEqual(
    resolveResumeAction(plan, { ...INITIAL_SHOT_STREAM_STATE, videoEnded: true, audioEnded: false }),
    { restartFromZero: false, playVideo: false, playAudio: true }
  );
  // Resume when BOTH already finished -> restart both from 0:00!
  assert.deepEqual(
    resolveResumeAction(plan, { ...INITIAL_SHOT_STREAM_STATE, videoEnded: true, audioEnded: true }),
    { restartFromZero: true, playVideo: true, playAudio: true }
  );
});

test("combined timeline & seeking synchronize both streams cleanly", () => {
  const plan = resolveShotPlaybackPlan({ hasVideo: true, hasAudio: true });
  const tl = computeCombinedTimeline(plan, {
    ...INITIAL_SHOT_STREAM_STATE,
    videoDuration: 8,
    videoCurrentTime: 4,
    audioDuration: 12,
    audioCurrentTime: 6
  });
  assert.equal(tl.durationSec, 12);
  assert.equal(tl.currentSec, 6);
  assert.equal(tl.progress, 0.5);

  // Seeking to 9s when video is 8s and audio is 12s -> video parks at end, audio seeks to 9s!
  const seek = computeSeekTargets(plan, { videoDuration: 8, audioDuration: 12, timedCardDurationMs: 4000 }, 9);
  assert.equal(seek.audioSeekSec, 9);
  assert.equal(seek.audioEnded, false);
  assert.equal(seek.videoEnded, true);
  assert.ok(seek.videoSeekSec !== null && seek.videoSeekSec >= 7.9);
});

test("playback rate helpers and shot duration parsing work cleanly", () => {
  assert.equal(normalizePlaybackRate("1.5"), 1.5);
  assert.equal(normalizePlaybackRate(99), 2);
  assert.equal(normalizePlaybackRate(undefined), 1);
  assert.equal(nextPlaybackRate(1), 1.25);
  assert.equal(nextPlaybackRate(2), 0.75);
  assert.equal(formatPlaybackRateLabel(1.5), "1.5x");
  assert.equal(formatClockSeconds(75), "1:15");
  assert.equal(parseShotDurationSeconds("10.3"), 10.3);
  assert.equal(parseShotDurationSeconds("7s"), 7);
  assert.equal(parseShotDurationSeconds("1:05"), 65);
  assert.equal(resolveFallbackShotDurationMs("6", 1.5), 4000);
  assert.equal(resolveFallbackShotDurationMs("", 2), 2000);
});

test("fitMediaBox maximizes vertical (9:16) and landscape (16:9) players inside available container bounds", () => {
  // 9:16 vertical video inside wide foldable right column (560 x 410) -> fills full 410 height
  assert.deepEqual(fitMediaBox(560, 410, 9 / 16), { width: 230, height: 410 });
  // 9:16 vertical video inside portrait phone stage (374 x 560) -> fills full 560 height (315 x 560)
  assert.deepEqual(fitMediaBox(374, 560, 9 / 16), { width: 315, height: 560 });
  // 16:9 horizontal video inside portrait phone stage (374 x 560) -> fills full 374 width (374 x 210)
  assert.deepEqual(fitMediaBox(374, 560, 16 / 9), { width: 374, height: 210 });
  // 16:9 horizontal video inside wide stage (560 x 410) -> fills full 560 width (560 x 315)
  assert.deepEqual(fitMediaBox(560, 410, 16 / 9), { width: 560, height: 315 });
  // Invalid dimensions safely return null
  assert.equal(fitMediaBox(0, 400, 9 / 16), null);
});

test("resolveActiveShotStreamState isolates shot transitions so stale completion flags never skip the next shot", () => {
  const plan = resolveShotPlaybackPlan({ hasVideo: true, hasAudio: true });
  // Shot 0 finishes completely
  const completedShot0 = {
    ...createInitialShotStreamState("shot-0:v0:a0", 5000),
    videoReady: true,
    audioReady: true,
    videoEnded: true,
    audioEnded: true,
    videoCurrentTime: 10,
    videoDuration: 10,
    audioCurrentTime: 10,
    audioDuration: 10
  };
  assert.equal(isShotPlaybackComplete(plan, completedShot0), true);

  // Immediately on render for Shot 1 (before useEffect resets state), active state MUST NOT inherit Shot 0's ended flags!
  const effectiveShot1 = resolveActiveShotStreamState(completedShot0, "shot-1:v1:a1", 6000);
  assert.equal(effectiveShot1.shotKey, "shot-1:v1:a1");
  assert.equal(effectiveShot1.videoEnded, false);
  assert.equal(effectiveShot1.audioEnded, false);
  assert.equal(effectiveShot1.videoCurrentTime, 0);
  assert.equal(effectiveShot1.audioCurrentTime, 0);
  assert.equal(isShotPlaybackComplete(plan, effectiveShot1), false);
});
