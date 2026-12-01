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


test("studio preview: social frames use only canonical video IDs and opt-in origins", () => {
  assert.equal(videoPreview("https://twitter.com/creator/status/12345/video/1")?.src, "https://platform.twitter.com/embed/Tweet.html?id=12345&dnt=true");
  assert.equal(videoPreview("https://x.com/i/web/status/12345")?.platform, "x");
  assert.equal(videoPreview("https://www.instagram.com/p/Ab_cd-1/?tracking=1")?.src, "https://www.instagram.com/reel/Ab_cd-1/embed/");
  assert.equal(videoPreview("https://www.facebook.com/watch/?v=12345")?.platform, "facebook");
  assert.equal(videoPreview("https://www.facebook.com/reel/12345/")?.src, "https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F12345%2F&show_text=false&autoplay=true");
  for (const host of ["platform.twitter.com", "www.instagram.com", "www.facebook.com"]) {
    const policy = (enabled: boolean) => buildSecurityHeaders({ videoPreview: enabled }).find(h => h.key === "Content-Security-Policy")!.value.split("; ").find(v => v.startsWith("frame-src"))!;
    assert.ok(policy(true).includes(host));
    assert.ok(!policy(false).includes(host));
  }
  for (const url of ["https://x.com.evil.test/u/status/123", "https://instagram.com@evil.test/reel/abc/", "https://instagram.com:444/reel/abc/", "https://facebook.com/plugins/video.php?href=https://evil.test", "https://facebook.com/reel/<script>"]) assert.equal(videoPreview(url), null);
});
