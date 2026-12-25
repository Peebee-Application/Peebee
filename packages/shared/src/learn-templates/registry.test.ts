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

test("40-template registry has exact 8 families × 5 templates", () => {
  assert.equal(TEMPLATE_FAMILIES.length, 8);
  assert.equal(TEMPLATE_REGISTRY.length, 40);

  const ids = new Set<string>();
  const numbers = new Set<string>();
  for (const fam of TEMPLATE_FAMILIES) {
    const members = getTemplatesByFamily(fam.id);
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
});
