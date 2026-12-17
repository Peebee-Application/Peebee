import assert from "node:assert/strict";
import test from "node:test";
import { setAiBinding } from "../ai/binding.js";
import { freshDatabase } from "../test-support/db.js";
import {
  ACTIVE_GEMINI_FALLBACK_MODELS,
  callLearningModel,
  resolveLearningModels,
  setLearningModelForTests,
} from "./creator-ai.js";

test("resolveLearningModels normalizes prefixes and appends active fallback models", () => {
  const models = resolveLearningModels(["models/gemini-2.5-flash"]);
  assert.deepEqual(models, ["gemini-2.5-flash", ...ACTIVE_GEMINI_FALLBACK_MODELS]);
  assert.deepEqual(resolveLearningModels(["gemini-3.5-flash-lite", "models/gemini-3.5-flash-lite"]), [
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-2.5-flash-lite",
  ]);
});

test("callLearningModel falls back to active Gemini model when configured model returns 404", async (t) => {
  await freshDatabase();
  const prevKey = process.env.GEMINI_API_KEY;
  const prevFetch = globalThis.fetch;
  setLearningModelForTests(null);
  process.env.GEMINI_API_KEY = "AIzaSyTestKeyForModelFallbackCheck12345";

  t.after(() => {
    globalThis.fetch = prevFetch;
    setAiBinding(undefined);
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  });

  const calledUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calledUrls.push(url);
    if (url.includes("/models/gemini-2.5-flash:generateContent")) {
      return new Response(JSON.stringify({ error: { code: 404, message: "Model retired" } }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: '{"title":"Fixed Course"}' }] } }],
        usageMetadata: { totalTokenCount: 42 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as typeof fetch;

  const out = await callLearningModel(
    "learn_generation",
    ["gemini-2.5-flash"],
    "System",
    "Prompt",
    1024,
    { type: "object" },
  );

  assert.equal(out.model, "gemini-3.5-flash-lite");
  assert.equal(out.text, '{"title":"Fixed Course"}');
  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls[0].includes("gemini-2.5-flash:generateContent"));
  assert.ok(calledUrls[1].includes("gemini-3.5-flash-lite:generateContent"));
});

test("callLearningModel falls back to Cloudflare Workers AI when all Gemini models return 404", async (t) => {
  await freshDatabase();
  const prevKey = process.env.GEMINI_API_KEY;
  const prevFetch = globalThis.fetch;
  setLearningModelForTests(null);
  process.env.GEMINI_API_KEY = "AIzaSyTestKeyForWorkersAiFallback12345";

  let workersModelCalled = "";
  setAiBinding({
    async run(model: string) {
      workersModelCalled = model;
      return {
        response: '```json\n{"title":"Workers AI Course"}\n```',
      };
    },
  });

  t.after(() => {
    globalThis.fetch = prevFetch;
    setAiBinding(undefined);
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  });

  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: { code: 404, message: "Not found" } }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;

  const out = await callLearningModel(
    "learn_generation",
    ["gemini-2.5-flash"],
    "System",
    "Prompt",
    1024,
    { type: "object" },
  );

  assert.equal(workersModelCalled, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  assert.equal(out.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  assert.equal(out.text, '{"title":"Workers AI Course"}');
});
