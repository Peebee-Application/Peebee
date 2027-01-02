import assert from "node:assert/strict";
import test from "node:test";
import { cloudinaryAdapter, cloudinaryDeliverySignature, cloudinaryThumbnailAt } from "../video/adapters/cloudinary.js";
import {
  clampMaxVideoMinutes,
  DEFAULT_LEARN_MEDIA_SETTINGS,
  selectUploadPlan,
} from "./media-provider-settings.js";
import {
  chunkPlainText,
  normalizeTranscriptInput,
  parseSrtToChunks,
  parseVttToChunks,
  sliceTranscript,
} from "./transcript-chunks.js";
import { parseYouTubeVideoId } from "./video-to-course-service.js";

test("parseYouTubeVideoId extracts valid 11-char IDs and rejects invalid URLs", () => {
  assert.equal(parseYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=45"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeVideoId("https://youtube.com/embed/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeVideoId("https://m.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeVideoId("dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(parseYouTubeVideoId("https://evil.example/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(parseYouTubeVideoId("not-a-url"), null);
});

test("transcript normalization handles WebVTT, SRT, plain text, and slicing", () => {
  const vtt = [
    "WEBVTT",
    "",
    "00:00:00.000 --> 00:00:05.000",
    "Welcome to lesson one.",
    "",
    "00:00:05.000 --> 00:00:12.000",
    "Here we set up the workspace.",
  ].join("\n");
  const vttChunks = parseVttToChunks(vtt);
  assert.equal(vttChunks.length, 2);
  assert.equal(vttChunks[0]?.startSeconds, 0);
  assert.equal(vttChunks[1]?.endSeconds, 12);

  const srt = [
    "1",
    "00:00:10,000 --> 00:00:20,500",
    "Measure ingredients carefully.",
    "",
    "2",
    "00:00:20,500 --> 00:00:35,000",
    "Preheat the oven before mixing.",
  ].join("\n");
  const srtChunks = parseSrtToChunks(srt);
  assert.equal(srtChunks.length, 2);
  assert.equal(srtChunks[0]?.startSeconds, 10);
  assert.equal(srtChunks[0]?.endSeconds, 20.5);

  const autoChunks = normalizeTranscriptInput(srt, "auto");
  assert.equal(autoChunks.length, 2);

  const plainChunks = chunkPlainText("First sentence. Second sentence. Third sentence.", 90);
  assert.equal(plainChunks.length, 3);
  assert.equal(plainChunks[0]?.startSeconds, 0);
  assert.equal(plainChunks[2]?.endSeconds, 90);

  const sliced = sliceTranscript(vttChunks, 4, 10);
  assert.equal(sliced.length, 2);
  const lateSlice = sliceTranscript(vttChunks, 6, 12);
  assert.equal(lateSlice.length, 1);
  assert.match(lateSlice[0]!.text, /workspace/);
});

test("cloudinary adapter supports signed/authenticated uploads and chapter thumbnails", async () => {
  const creds = { cloudName: "demo-cloud", apiKey: "12345", apiSecret: "super-secret" };
  assert.equal(cloudinaryAdapter.supportsSignedPlayback(creds), true);
  assert.equal(cloudinaryAdapter.supportsSignedPlayback({ cloudName: "demo-cloud" }), false);

  const upload = await cloudinaryAdapter.createUpload(creds, {
    maxDurationSeconds: 300,
    protectedPlayback: true,
  });
  assert.equal(upload.fields?.type, "authenticated");
  assert.ok(upload.fields?.signature);

  const playback = await cloudinaryAdapter.playback(
    creds,
    { externalId: upload.externalId, hlsUrl: null, mp4Url: null, posterUrl: null },
    { signed: true, ttlSeconds: 600 },
  );
  assert.match(playback.hlsUrl ?? "", /\/video\/authenticated\/s--[A-Za-z0-9_-]{8}--\//);
  assert.ok(playback.expiresAt);

  const thumb = cloudinaryThumbnailAt(creds, "peebee/abc123", 435, false);
  assert.equal(thumb, "https://res.cloudinary.com/demo-cloud/video/upload/so_435,f_jpg/peebee/abc123.jpg");

  const authThumb = cloudinaryThumbnailAt(creds, "peebee/abc123", 435, true);
  const expectedSig = cloudinaryDeliverySignature("so_435,f_jpg/peebee/abc123.jpg", creds.apiSecret);
  assert.equal(
    authThumb,
    `https://res.cloudinary.com/demo-cloud/video/authenticated/s--${expectedSig}--/so_435,f_jpg/peebee/abc123.jpg`,
  );
});

test("selectUploadPlan routes free vs paid courses and honors fallback & clamping", () => {
  const defaults = { ...DEFAULT_LEARN_MEDIA_SETTINGS };
  const freePlan = selectUploadPlan(defaults, { isPaidCourse: false });
  assert.deepEqual(freePlan.primary, { provider: "cloudinary", accessMode: "public" });
  assert.equal(freePlan.fallback, null);

  const paidOverride = selectUploadPlan(
    {
      ...defaults,
      activeMediaProvider: "cloudinary",
      paidCourseProviderOverride: "cloudflare_stream",
      fallbackProvider: "cloudinary",
    },
    { isPaidCourse: true },
  );
  assert.deepEqual(paidOverride.primary, { provider: "cloudflare_stream", accessMode: "signed_private" });
  assert.equal(paidOverride.fallback, "cloudinary");

  const cloudinaryAuth = selectUploadPlan(
    {
      ...defaults,
      activeMediaProvider: "cloudflare_stream",
      paidCourseProviderOverride: "cloudinary_authenticated",
      fallbackProvider: "none",
    },
    { isPaidCourse: true },
  );
  assert.deepEqual(cloudinaryAuth.primary, { provider: "cloudinary", accessMode: "signed_private" });

  assert.equal(clampMaxVideoMinutes(1), 5);
  assert.equal(clampMaxVideoMinutes(999), 240);
  assert.equal(clampMaxVideoMinutes("90"), 90);
  assert.equal(clampMaxVideoMinutes("invalid"), 120);
});
