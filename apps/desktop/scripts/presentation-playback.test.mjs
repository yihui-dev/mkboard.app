import assert from "node:assert/strict";
import test from "node:test";
import {
  applyVideoPlaybackRate,
  isVideoAtEnd,
  playShotToCompletion,
  waitForVideoToEnd
} from "../src/renderer/src/lib/presentation-playback.ts";

// Minimal HTMLVideoElement stand-in that plays in real time at playbackRate.
class FakeVideo extends EventTarget {
  constructor(duration) {
    super();
    Object.assign(this, {
      duration,
      currentTime: 0,
      playbackRate: 1,
      defaultPlaybackRate: 1,
      paused: true,
      ended: false,
      seeking: false,
      error: null,
      networkState: 1
    });
  }
  play() {
    this.paused = false;
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      this.currentTime = Math.min(this.duration, this.currentTime + ((now - last) / 1000) * this.playbackRate);
      last = now;
      if (this.currentTime < this.duration) return;
      clearInterval(this.timer);
      this.paused = true;
      this.ended = true;
      this.dispatchEvent(new Event("pause"));
      this.dispatchEvent(new Event("ended"));
    }, 5);
  }
  pause() {
    clearInterval(this.timer);
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const live = () => false;

function startShot({ speechSeconds, videoSeconds, rate = 1, isCancelled = live }) {
  const video = new FakeVideo(videoSeconds);
  applyVideoPlaybackRate(video, rate);
  let speechEnded = false;
  const outcome = playShotToCompletion({
    isCancelled,
    steps: [
      async () => {
        video.play();
        await sleep((speechSeconds * 1000) / rate);
        speechEnded = true;
        return { completed: true };
      },
      () => waitForVideoToEnd(video, { isCancelled, pollIntervalMs: 10 })
    ]
  });
  return { video, outcome, speechEnded: () => speechEnded };
}

for (const rate of [1, 2]) {
  test(`video longer than narration: advances only after the video ends (${rate}x)`, async () => {
    const startedAt = performance.now();
    const shot = startShot({ speechSeconds: 0.1, videoSeconds: 0.6, rate });
    assert.equal(await shot.outcome, "advance");
    assert.equal(shot.video.ended, true);
    const elapsed = performance.now() - startedAt;
    assert.ok(elapsed >= 600 / rate - 20, `advanced too early: ${elapsed}ms`);
    if (rate === 2) assert.ok(elapsed < 550, `video did not run at 2x: ${elapsed}ms`);
  });

  test(`video shorter than narration: holds the last frame until the narration ends (${rate}x)`, async () => {
    const shot = startShot({ speechSeconds: 0.6, videoSeconds: 0.1, rate });
    await sleep(200);
    assert.equal(shot.video.ended, true);
    assert.equal(shot.speechEnded(), false);
    assert.equal(await shot.outcome, "advance");
    assert.equal(shot.speechEnded(), true);
    assert.equal(shot.video.currentTime, shot.video.duration);
  });
}

test("pausing while only the video is left stops auto-play instead of advancing", async () => {
  const shot = startShot({ speechSeconds: 0.05, videoSeconds: 5 });
  await sleep(120);
  shot.video.pause();
  assert.equal(await shot.outcome, "stop");
});

test("switching shots or closing the preview cancels the wait", async () => {
  let cancelled = false;
  const shot = startShot({ speechSeconds: 0.05, videoSeconds: 5, isCancelled: () => cancelled });
  await sleep(120);
  cancelled = true;
  assert.equal(await shot.outcome, "cancelled");
  shot.video.pause();
});

test("a failed narration stops before waiting for the video", async () => {
  let waited = false;
  const outcome = await playShotToCompletion({
    isCancelled: live,
    steps: [
      async () => ({ completed: false }),
      async () => {
        waited = true;
        return { completed: true };
      }
    ]
  });
  assert.equal(outcome, "stop");
  assert.equal(waited, false);
});

test("a broken or stuck video never blocks auto-play", async () => {
  const failedEarlier = new FakeVideo(5);
  failedEarlier.error = { code: 4 };
  assert.deepEqual(await waitForVideoToEnd(failedEarlier, { isCancelled: live }), { completed: true });

  const failsLater = new FakeVideo(5);
  const failing = waitForVideoToEnd(failsLater, { isCancelled: live });
  failsLater.dispatchEvent(new Event("error"));
  assert.deepEqual(await failing, { completed: true });

  const stuck = new FakeVideo(Number.NaN);
  stuck.paused = false;
  assert.deepEqual(await waitForVideoToEnd(stuck, { isCancelled: live, stallTimeoutMs: 60, pollIntervalMs: 10 }), {
    completed: true
  });
});

test("a stale pause event from the loading hold is not treated as a user pause", async () => {
  const video = new FakeVideo(0.2);
  video.play();
  const waiting = waitForVideoToEnd(video, { isCancelled: live, pollIntervalMs: 10 });
  video.dispatchEvent(new Event("pause"));
  assert.deepEqual(await waiting, { completed: true });
  assert.equal(video.ended, true);
});

test("a video paused on its last frame counts as finished", () => {
  const video = new FakeVideo(3);
  video.currentTime = 2.95;
  assert.equal(isVideoAtEnd(video), true);
  return waitForVideoToEnd(video, { isCancelled: live }).then((result) => assert.equal(result.completed, true));
});

test("the playback rate survives a media reload", () => {
  const video = new FakeVideo(3);
  applyVideoPlaybackRate(video, 2);
  assert.equal(video.playbackRate, 2);
  assert.equal(video.defaultPlaybackRate, 2);
});
