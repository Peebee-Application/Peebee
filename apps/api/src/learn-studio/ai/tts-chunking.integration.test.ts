import test from "node:test";
import assert from "node:assert/strict";
import { freshDatabase } from "../../test-support/db.js";
import { clearMemoryMediaForTests } from "./media-store.js";
import { FourTierTTSService, kokoroConfig, kokoroRequestBody, maxChunkCharsForTier, splitNarrationChunks } from "./tts-service.js";

// A full lesson script, well over Deepgram Aura's 2,000-character request limit.
const script = Array.from({ length: 60 }, (_, i) => "Sentence number " + (i + 1) + " explains one calm, practical step of the lesson.").join(" ");

test("Deepgram chunks stay under its 2,000-character limit", () => {
  assert.ok(script.length > 3200);
  for (const chunk of splitNarrationChunks(script, maxChunkCharsForTier("deepgram-aura-cf"))) assert.ok(chunk.length <= 2000, String(chunk.length));
  assert.equal(maxChunkCharsForTier("kokoro-onnx"), 900);
  assert.equal(maxChunkCharsForTier("gemini-tts"), 3200);
});

test("English narration falls back to Deepgram when Kokoro returns nothing, even for long scripts", async () => {
  await freshDatabase();
  clearMemoryMediaForTests();
  const seen: Record<string, number[]> = {};
  const tts = new FourTierTTSService({
    primary: "kokoro-onnx",
    testHook: async ({ tier, text }) => {
      (seen[tier] ??= []).push(text.length);
      if (tier === "kokoro-onnx") return null;
      if (tier === "deepgram-aura-cf") {
        if (text.length > 2000) throw new Error("HTTP 413");
        return { bytes: new Uint8Array([1, 2, 3, 4]), mimeType: "audio/mpeg" };
      }
      return null;
    },
  });
  const result = await tts.synthesizeCanonicalNarration({ text: script, lang: "English" });
  assert.equal(result.ok, true, "error" in result ? result.error : "");
  assert.equal(result.providerUsed, "deepgram-aura-cf");
  assert.ok(seen["deepgram-aura-cf"].length >= 2);
  assert.ok(seen["deepgram-aura-cf"].every((n) => n <= 2000));
});

test("a failed narration says why each voice failed", async () => {
  await freshDatabase();
  clearMemoryMediaForTests();
  const tts = new FourTierTTSService({
    primary: "kokoro-onnx",
    testHook: async ({ tier }) => {
      if (tier === "kokoro-onnx") throw new Error("HTTP 503");
      if (tier === "deepgram-aura-cf") throw new Error("aura-2-en 4006: daily free allocation used up");
      return null;
    },
  });
  const result = await tts.synthesizeCanonicalNarration({ text: script, lang: "English" });
  assert.equal(result.ok, false);
  assert.match(("error" in result ? result.error : ""), /kokoro-onnx: HTTP 503/);
  assert.match(("error" in result ? result.error : ""), /deepgram-aura-cf: aura-2-en 4006/);
});

test("unconfigured voices are named as not configured", async () => {
  await freshDatabase();
  clearMemoryMediaForTests();
  const saved = process.env.KOKORO_TTS_URL;
  delete process.env.KOKORO_TTS_URL;
  try {
    const tts = new FourTierTTSService({ primary: "kokoro-onnx", perProviderTimeoutMs: 500 });
    const result = await tts.synthesizeCanonicalNarration({ text: "A short lesson.", lang: "English" });
    assert.equal(result.ok, false);
    assert.match(("error" in result ? result.error : ""), /kokoro-onnx: not configured/);
  } finally {
    if (saved !== undefined) process.env.KOKORO_TTS_URL = saved;
  }
});

test("Kokoro uses the tts-server contract: /v1/audio/speech, input under 1,000 characters, bearer key, one retry on wake-up", async () => {
  await freshDatabase();
  clearMemoryMediaForTests();
  const saved = { url: process.env.KOKORO_TTS_URL, key: process.env.KOKORO_TTS_KEY };
  process.env.KOKORO_TTS_URL = "https://kokoro.example.test/";
  process.env.KOKORO_TTS_KEY = "test-key";
  const realFetch = globalThis.fetch;
  const calls: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
  let first = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith("https://kokoro.example.test")) return realFetch(input, init);
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ url, auth: new Headers(init?.headers).get("authorization"), body });
    if (first) { first = false; return new Response("waking", { status: 503 }); }
    return new Response(new Uint8Array([9, 9, 9]), { headers: { "content-type": "audio/mpeg" } });
  }) as typeof fetch;
  try {
    assert.equal(kokoroConfig()?.url, "https://kokoro.example.test/v1/audio/speech");
    assert.equal(kokoroRequestBody("hi").input, "hi");
    const tts = new FourTierTTSService({ primary: "kokoro-onnx" });
    const result = await tts.synthesizeCanonicalNarration({ text: script, lang: "English" });
    assert.equal(result.ok, true, "error" in result ? result.error : "");
    assert.equal(result.providerUsed, "kokoro-onnx");
    assert.ok(calls.length >= 4);
    for (const c of calls) {
      assert.equal(c.url, "https://kokoro.example.test/v1/audio/speech");
      assert.equal(c.auth, "Bearer test-key");
      assert.equal(c.body.voice, "af_heart");
      assert.equal(c.body.response_format, "mp3");
      assert.ok(String(c.body.input).length <= 1000);
    }
  } finally {
    globalThis.fetch = realFetch;
    if (saved.url === undefined) delete process.env.KOKORO_TTS_URL; else process.env.KOKORO_TTS_URL = saved.url;
    if (saved.key === undefined) delete process.env.KOKORO_TTS_KEY; else process.env.KOKORO_TTS_KEY = saved.key;
  }
});
