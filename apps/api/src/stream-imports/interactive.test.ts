import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSearchItems, providerInput } from "./interactive.js";

test("interactive discovery normalizes each platform and preserves unknown metadata", () => {
  const cases = [
    ["youtube", { url: "https://youtube.com/shorts/abcdefghijk", duration: "1:02", title: "Food" }, 62],
    ["tiktok", { webVideoUrl: "https://www.tiktok.com/@chef/video/12345", videoMeta: { duration: 23 } }, 23],
    ["instagram", { type: "Video", url: "https://www.instagram.com/p/ABC/", videoDuration: 24, timestamp: "2026-12-01T12:00:00Z" }, 24],
    ["facebook", { url: "https://www.facebook.com/reel/12345/", durationMs: 21000 }, 21],
    ["x", { url: "https://twitter.com/chef/status/12345", extendedEntities: { media: [{ type: "video", video_info: { duration_millis: 22000 } }] } }, 22],
  ] as const;
  for (const [platform, item, seconds] of cases) {
    const videos = normalizeSearchItems([item, item, { url: "https://evil.test/clip", duration: 10 }], platform, 12);
    assert.equal(videos.length, 1, platform);
    assert.equal(videos[0]!.duration, seconds);
    assert.equal(videos[0]!.views, null);
    assert.equal(videos[0]!.height, null);
  }
  assert.deepEqual(normalizeSearchItems([{ url: "https://x.com/chef/status/12345", extendedEntities: { media: [{ type: "photo" }] } }], "x", 12), []);
  assert.deepEqual(normalizeSearchItems([{ url: "https://www.facebook.com/reel/123/", durationMs: 1000 }], "youtube", 12), []);
  assert.equal(providerInput("Ugandan Food", "youtube", 12).input.maxResultsShorts, 12);
  assert.equal(providerInput("Ugandan Food", "instagram", 12).input.searchLimit, 12);
});
