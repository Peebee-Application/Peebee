import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { suggestsArchivalMode } from "@peebee/shared";
import {
  DEFAULT_IMAGE_CONFIG,
  IMAGE_ADAPTERS,
  IMAGE_PROVIDER_BY_ID,
  IMAGE_PROVIDER_REGISTRY,
  buildFallbackWaterfall,
  extractSubjectTerms,
  scoreVisualMatch,
} from "./index.js";

describe("Learn Studio Image, Stock & Archival Media Engine", () => {
  it("registers all 18 providers across stock, archival, ai_free, and ai_paid with no deprecated models", () => {
    assert.equal(IMAGE_PROVIDER_REGISTRY.length, 18);
    const ids = IMAGE_PROVIDER_REGISTRY.map((p) => p.id);
    for (const expected of [
      "pixabay",
      "pexels",
      "unsplash",
      "openverse",
      "wikimedia_commons",
      "loc_chronicling_america",
      "europeana",
      "smithsonian",
      "nasa_images",
      "met_open_access",
      "cloudflare_ai",
      "runware_free",
      "gemini_nano_banana",
      "openai_gpt_image",
      "bfl_flux",
      "recraft",
      "fal_ai",
      "runware_paid",
    ]) {
      assert.ok(ids.includes(expected as (typeof ids)[number]), `Missing provider ${expected}`);
      assert.ok(IMAGE_ADAPTERS[expected as keyof typeof IMAGE_ADAPTERS], `Missing adapter ${expected}`);
    }

    const modelList = IMAGE_PROVIDER_REGISTRY.flatMap((p) => [p.defaultModel, ...p.models]).map((m) =>
      m.toLowerCase(),
    );
    assert.ok(!modelList.includes("dall-e-3"));
    assert.ok(!modelList.includes("gpt-image-1"));
    assert.ok(!modelList.includes("gpt-image-2"));
    assert.ok(!modelList.includes("gemini-2.5-flash-image"));
    assert.equal(modelList.some((m) => m.includes("together")), false);
  });

  it("configures Cloudflare AI with FLUX.2 Klein 4B and keeps Unsplash OFF + hotlinkOnly", () => {
    const cf = IMAGE_PROVIDER_BY_ID.get("cloudflare_ai");
    assert.equal(cf?.defaultModel, "@cf/black-forest-labs/flux-2-klein-4b");
    assert.equal(cf?.nativeBinding, true);
    assert.equal(cf?.keyless, true);

    const unsplash = IMAGE_PROVIDER_BY_ID.get("unsplash");
    assert.equal(unsplash?.hotlinkOnly, true);
    assert.equal(unsplash?.defaultEnabled, false);
    assert.equal(DEFAULT_IMAGE_CONFIG.enabled.unsplash, false);
  });

  it("enforces defaults and safe fallback waterfalls with tier gating", () => {
    assert.deepEqual(DEFAULT_IMAGE_CONFIG.defaults, {
      stock: "pixabay",
      archival: "wikimedia_commons",
      ai_free: "cloudflare_ai",
      ai_paid: "gemini_nano_banana",
    });

    // Free user requesting a paid provider must NOT have it in the waterfall
    const freeAiChain = buildFallbackWaterfall("ai", "gemini_nano_banana", DEFAULT_IMAGE_CONFIG.defaults, false);
    assert.ok(!freeAiChain.includes("gemini_nano_banana"));
    assert.equal(freeAiChain[0], "cloudflare_ai");
    assert.ok(freeAiChain.includes("pixabay"));

    // Paid user requesting a paid provider gets it first, falling back to free AI then stock
    const paidAiChain = buildFallbackWaterfall("ai", "openai_gpt_image", DEFAULT_IMAGE_CONFIG.defaults, true);
    assert.equal(paidAiChain[0], "openai_gpt_image");
    assert.equal(paidAiChain[1], "cloudflare_ai");
    assert.ok(paidAiChain.includes("pixabay"));

    // Archival mode falls back to openverse, wikimedia_commons, then pixabay
    const archivalChain = buildFallbackWaterfall("archival", "nasa_images", DEFAULT_IMAGE_CONFIG.defaults, false);
    assert.equal(archivalChain[0], "nasa_images");
    assert.ok(archivalChain.includes("openverse"));
    assert.ok(archivalChain.includes("wikimedia_commons"));
    assert.ok(archivalChain.includes("pixabay"));
  });

  it("suggests Historical & Archival mode for history, biography, civics, and space topics", () => {
    assert.equal(suggestsArchivalMode("History of the Buganda Kingdom and Colonial Treaties"), true);
    assert.equal(suggestsArchivalMode("Apollo 11 Spaceflight and NASA Missions"), true);
    assert.equal(suggestsArchivalMode("Modern Digital Marketing for Small Businesses"), false);
  });

  it("anchors stock/archival queries to subject nouns and rejects off-topic hits", () => {
    const terms = extractSubjectTerms("Backyard Mushroom Cultivation");
    assert.ok(terms.includes("mushroom"));
    assert.equal(terms.includes("backyard"), false);
    assert.equal(terms.includes("cultivation"), false);

    assert.equal(
      scoreVisualMatch("swimming-pool, pool, villa, garden, backyard, deck, blue, water", terms),
      0,
    );
    assert.equal(
      scoreVisualMatch("raindrop, rain, window, glass, condensation, moisture, humidity", terms),
      0,
    );
    assert.ok(
      scoreVisualMatch("mushroom, Panus conchatus, oysterling, forest floor, mycology", terms) >= 1,
    );
  });
});
