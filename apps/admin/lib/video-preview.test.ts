import test from "node:test";
import assert from "node:assert/strict";
import { videoPreview } from "./video-preview";
import { buildSecurityHeaders } from "../../../packages/shared/security-headers.mjs";

test("studio preview: only platform video IDs can become iframe addresses", () => {
  for (const url of ["https://www.youtube.com/watch?v=abcdefghijk", "https://youtu.be/abcdefghijk", "https://www.youtube.com/shorts/abcdefghijk"]) assert.equal(videoPreview(url)?.src, "https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&playsinline=1&rel=0");
  assert.equal(videoPreview("https://www.tiktok.com/@creator/video/12345")?.src, "https://www.tiktok.com/player/v1/12345?autoplay=1&description=0&music_info=0");
  for (const url of ["javascript:alert(1)", "https://youtube.com.evil.test/watch?v=abcdefghijk", "https://user@youtube.com/watch?v=abcdefghijk", "https://youtube.com:444/watch?v=abcdefghijk", "https://youtube.com/watch?v=<script>", "http://youtube.com/watch?v=abcdefghijk", "https://tiktok.com/player/v1/123"]) assert.equal(videoPreview(url), null);
});
test("studio preview: frame permission is opt-in and leaves unrelated app policies unchanged", () => {
  const csp = (options: Parameters<typeof buildSecurityHeaders>[0]) => buildSecurityHeaders(options).find(h => h.key === "Content-Security-Policy")!.value;
  assert.ok(!csp({}).includes("https://www.youtube-nocookie.com"));
  assert.ok(!csp({}).includes("https://www.tiktok.com"));
  const preview = csp({ videoPreview: true });
  assert.match(preview, /frame-src[^;]+https:\/\/www.youtube-nocookie.com https:\/\/www.tiktok.com/);
  assert.match(preview, /frame-ancestors 'none'/);
  assert.match(preview, /object-src 'none'/);
});
