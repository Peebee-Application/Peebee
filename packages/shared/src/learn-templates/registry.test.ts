import assert from "node:assert/strict";
import test from "node:test";
import {
  DYNAMIC_QUIZ_PRACTICE_FIXTURE,
  LEGACY_TEMPLATE_MAP,
  OHMS_LAW_FIXTURE,
  TEMPLATE_FAMILIES,
  TEMPLATE_REGISTRY,
  evaluatePreset,
  evaluateQuestionLocal,
  getInitialParamValues,
  getSelectableTemplatesForAI,
  getTemplateDefinition,
  getTemplatesByFamily,
  resolveCanonicalTemplateId,
} from "./index.js";
import { BASE_TEMPLATE_REGISTRY } from "./registry.js";

test("48-template registry: the base 8 families × 5 templates plus the 8-template pack", () => {
  assert.equal(TEMPLATE_FAMILIES.length, 8);
  assert.equal(BASE_TEMPLATE_REGISTRY.length, 40);
  assert.equal(TEMPLATE_REGISTRY.length, 48);

  const ids = new Set<string>();
  const numbers = new Set<string>();
  for (const fam of TEMPLATE_FAMILIES) {
    const members = BASE_TEMPLATE_REGISTRY.filter((t) => t.family === fam.id);
    assert.ok(getTemplatesByFamily(fam.id).length >= 5);
    assert.equal(members.length, 5, `Family ${fam.id} must have exactly 5 templates`);
  }
  for (const tpl of TEMPLATE_REGISTRY) {
    assert.ok(!ids.has(tpl.templateId), `Duplicate templateId: ${tpl.templateId}`);
    assert.ok(!numbers.has(tpl.number), `Duplicate number: ${tpl.number}`);
    ids.add(tpl.templateId);
    numbers.add(tpl.number);
    // Unreleased templates must never be AI-selectable
    if (tpl.releaseStatus !== "released") {
      assert.equal(tpl.aiSelectable, false, `Unreleased ${tpl.templateId} must not be aiSelectable`);
    }
  }
});

test("all 13 legacy templates map cleanly to valid canonical registry entries", () => {
  const legacyKeys = Object.keys(LEGACY_TEMPLATE_MAP);
  assert.equal(legacyKeys.length, 13);
  for (const legacyId of legacyKeys) {
    const def = getTemplateDefinition(legacyId);
    assert.ok(def, `Legacy ID ${legacyId} must resolve to a registry entry`);
    assert.equal(resolveCanonicalTemplateId(legacyId), def.templateId);
  }
  // Specifically confirm the two former silent fallthroughs resolve intentionally
  assert.equal(resolveCanonicalTemplateId("text_image_split"), "illustrated_explainer");
  assert.equal(resolveCanonicalTemplateId("cards_group"), "knowledge_cards");
});

test("AI selectable templates filter respects audience stage and excludes planned entries", () => {
  const released = getSelectableTemplatesForAI();
  assert.ok(released.length > 0);
  assert.ok(released.every((t) => t.releaseStatus === "released" && t.aiSelectable));

  const sprouts = getSelectableTemplatesForAI({ stage: "sprouts" });
  assert.ok(sprouts.some((t) => t.templateId === "playable_narrated_lesson"));
  assert.ok(!sprouts.some((t) => t.templateId === "variable_explorer"));
});

test("deterministic formula engine computes Ohm's law accurately without eval", () => {
  const defaults = getInitialParamValues(OHMS_LAW_FIXTURE);
  const res = evaluatePreset("ohms_law", defaults, "voltage", 1, 24, 13);
  assert.equal(res.primary, 1); // 12V / 12Ω = 1A
  assert.equal(res.secondary, 12); // 12V * 1A = 12W
  assert.equal(res.series.length, 13);

  const solved = evaluatePreset("ohms_law", { voltage: 12, resistance: 6 }, "voltage", 1, 24, 13);
  assert.equal(solved.primary, 2);
  assert.equal(solved.secondary, 24);
});

test("dynamic quiz evaluator marks all supported question types accurately", () => {
  const qs = DYNAMIC_QUIZ_PRACTICE_FIXTURE.questions;
  assert.equal(evaluateQuestionLocal(qs[0], 1).correct, true); // single
  assert.equal(evaluateQuestionLocal(qs[0], 0).correct, false);
  assert.equal(evaluateQuestionLocal(qs[1], [1, 0]).correct, true); // multiple (order-insensitive)
  assert.equal(evaluateQuestionLocal(qs[2], false).correct, true); // true_false
  assert.equal(evaluateQuestionLocal(qs[3], "  napoleonic   code ").correct, true); // short_answer normalized
  assert.equal(evaluateQuestionLocal(qs[4], { value: "24", unit: "W" }).correct, true); // numerical
  assert.equal(evaluateQuestionLocal(qs[4], { value: "12", unit: "W" }).correct, false);
  assert.equal(evaluateQuestionLocal(qs[5], [0, 1, 2, 3]).correct, true); // ordering
  assert.equal(evaluateQuestionLocal(qs[6], [0, 1, 2]).correct, true); // matching

  // Expanded formats: classification, diagram_label, multi_step, spoken_performance
  assert.equal(
    evaluateQuestionLocal(
      {
        id: "q-cls",
        type: "classification",
        prompt: "Classify",
        points: 2,
        categories: ["Conductor", "Insulator"],
        itemsToClassify: [
          { id: "i1", label: "Copper", correctCategory: "Conductor" },
          { id: "i2", label: "Rubber", correctCategory: "Insulator" },
        ],
      },
      { i1: "Conductor", i2: "Insulator" },
    ).correct,
    true,
  );

  assert.equal(
    evaluateQuestionLocal(
      {
        id: "q-diag",
        type: "diagram_label",
        prompt: "Label",
        points: 2,
        diagramTargets: [{ id: "t1", label: "Part A", accepted: ["Xylem"] }],
      },
      { t1: "  xylem " },
    ).correct,
    true,
  );

  assert.equal(
    evaluateQuestionLocal(
      {
        id: "q-spoken",
        type: "spoken_performance",
        prompt: "Read aloud",
        points: 5,
        requiresConsent: true,
      },
      { text: "Recorded transcript", consented: true },
    ).pendingReview,
    true,
  );
});

import {
  createEmptyEvidenceState,
  flushEvidenceQueue,
  recordEvidenceEvent,
} from "./evidence-store.js";

test("offline evidence store deduplicates replays, never downgrades progress, and flushes cleanly", async () => {
  let state = createEmptyEvidenceState("user-1", "course-1");
  const evStudied = {
    eventId: "ev-1",
    attemptId: "att-1",
    blockId: "blk-1",
    templateId: "explorer_map" as const,
    templateVersion: "1.0.0",
    stage: "studied" as const,
    timestamp: "2026-12-25T04:00:00Z",
    privacyScope: "learner_private" as const,
  };
  state = recordEvidenceEvent(state, evStudied);
  assert.equal(state.pendingQueue.length, 1);
  assert.equal(state.blocks["blk-1"].highestStage, "studied");

  // Replaying same eventId does not double-count
  state = recordEvidenceEvent(state, evStudied);
  assert.equal(state.pendingQueue.length, 1);

  // Lower stage event never downgrades highestStage
  state = recordEvidenceEvent(state, { ...evStudied, eventId: "ev-2", stage: "visited" });
  assert.equal(state.blocks["blk-1"].highestStage, "studied");
  assert.equal(state.pendingQueue.length, 2);

  // Failed sync keeps offline queue intact
  await assert.rejects(() =>
    flushEvidenceQueue(state, async () => {
      throw new Error("offline");
    }),
  );
  assert.equal(state.pendingQueue.length, 2);

  // Successful sync flushes queue and marks blocks synced
  const flushed = await flushEvidenceQueue(state, async () => {});
  assert.equal(flushed.pendingQueue.length, 0);
  assert.equal(flushed.blocks["blk-1"].synced, true);
});
