import test from "node:test";
import assert from "node:assert/strict";
import { usableSchoolPrivateViewer } from "../../../../packages/shared/src/school-private-viewer.js";
const now = Date.parse("2026-12-26T03:00:00Z");
const grant = { provider: "private_cloudflare", playerUrl: "https://customer-abc123.cloudflarestream.com/example.payload.signature/iframe", expiresAt: new Date(now+60_000).toISOString() };

test("private viewer accepts only bounded signed Cloudflare iframe URLs", () => {
  assert.equal(usableSchoolPrivateViewer(grant, now), true);
  assert.equal(usableSchoolPrivateViewer(null, now), false);
  for (const playerUrl of [
    "http://customer-abc123.cloudflarestream.com/example.payload.signature/iframe",
    "https://customer-abc123.cloudflarestream.com.evil.test/example.payload.signature/iframe",
    "https://customer-abc123.cloudflarestream.com/00000000000000000000000000000000/iframe",
    "https://customer-abc123.cloudflarestream.com/example.payload.signature/manifest/video.m3u8",
    "https://other.cloudflarestream.com/example.payload.signature/iframe",
    "https://user:password@customer-abc123.cloudflarestream.com/example.payload.signature/iframe",
    "https://customer-abc123.cloudflarestream.com/example.payload.signature/iframe?redirect=public",
    "https://youtube.com/embed/example",
  ]) assert.equal(usableSchoolPrivateViewer({ ...grant, playerUrl },now), false,playerUrl);
  assert.equal(usableSchoolPrivateViewer({...grant,provider:"private_conference"},now),false);
  assert.equal(usableSchoolPrivateViewer({...grant,expiresAt:new Date(now).toISOString()},now),false);
  assert.equal(usableSchoolPrivateViewer({...grant,expiresAt:new Date(now+300_001).toISOString()},now),false);
});
