import assert from "node:assert/strict";
import { test } from "node:test";
import { LEARN_PAYLOAD_SCHEMAS } from "./payload-schemas.js";
import { LEARN_TEMPLATE_AI_GUIDES } from "./ai-guides.js";
import {
  chooseLessonTemplate,
  exampleQuizCheck,
  exampleTemplateBlock,
  extractJson,
  repairImageSlots,
  selectableLessonTemplateIds,
  validateQuizQuestions,
  validateTemplatePayload,
  writeQuizCheck,
  writeTemplateBlock,
  type TemplateContext,
} from "./template-writer.js";
import { enrichLessonsWithTemplates } from "./enrich.js";
import { QUIZ_TEMPLATES } from "@peebee/shared/learn-templates/quiz-templates";
import { TEMPLATE_REGISTRY } from "@peebee/shared/learn-templates/registry";

const ctx: TemplateContext = {
  courseTitle: "Mobile money basics",
  moduleTitle: "Sending money",
  lessonTitle: "Checking the fee before you send",
  learnerBrief: "Adults in Kampala, new to phones",
  language: "English",
  lessonNotes: ["Fees depend on the amount", "Confirm the name before you send"],
};

test("every template has a guide, a payload schema and an example that validates", () => {
  const ids = Object.keys(LEARN_TEMPLATE_AI_GUIDES);
  assert.equal(ids.length, 48);
  assert.equal(Object.keys(LEARN_PAYLOAD_SCHEMAS).length, 48);
  for (const id of ids) {
    const example = exampleTemplateBlock(id);
    assert.ok(example, "example for " + id);
    const check = validateTemplatePayload(id, example);
    assert.ok(check.success, id + ": " + (check.success ? "" : check.errors.join("; ")));
  }
});

test("all 48 templates are in the registry; the 8 new ones are AI-selectable", () => {
  assert.equal(TEMPLATE_REGISTRY.length, 48);
  for (const id of ["myth_buster", "safety_procedure", "local_glossary", "faq_drawer", "tips_and_mistakes", "money_calculator", "reflection_journal", "story_panels"]) {
    const t = TEMPLATE_REGISTRY.find((x) => x.templateId === id);
    assert.ok(t, id);
    assert.equal(t!.aiSelectable, true);
  }
});

test("payload validation rejects a wrong shape and scripts", () => {
  const bad = validateTemplatePayload("myth_buster", { title: 3 });
  assert.equal(bad.success, false);
  const example = exampleTemplateBlock("faq_drawer")!;
  const withScript = JSON.parse(JSON.stringify(example));
  withScript.title = "<script>alert(1)<\/script>";
  assert.equal(validateTemplatePayload("faq_drawer", withScript).success, false);
});

test("image slots: UGX money is always sourced and missing prompts are filled", () => {
  const repaired = repairImageSlots("money_calculator", {
    images: { notes: { kind: "image", source: "ai_generated", aspectRatio: "4:3", alt: "UGX 50,000 bank notes" } },
  }) as { images: Record<string, Record<string, string>> };
  assert.equal(repaired.images.notes.source, "sourced");
  assert.ok(repaired.images.notes.searchQuery);
  assert.ok(repaired.images.notes.licenceNote);
});

test("extractJson reads fenced and chatty model output", () => {
  assert.deepEqual(extractJson("Here you go:\n" + "~~~".replace(/~/g, String.fromCharCode(96)) + "json\n{\"a\":1}\n" + "~~~".replace(/~/g, String.fromCharCode(96))), { a: 1 });
  assert.deepEqual(extractJson("{\"b\":[1,2]} thanks"), { b: [1, 2] });
});

test("template choice honours the writer's suggestion only when allowed, and varies templates", () => {
  const allowed = selectableLessonTemplateIds(TEMPLATE_REGISTRY.map((t) => t.templateId));
  assert.ok(!allowed.includes("quick_knowledge_check"));
  assert.equal(chooseLessonTemplate({ suggested: "money_calculator", text: "fees", allowed, used: new Map() }), "money_calculator");
  assert.notEqual(chooseLessonTemplate({ suggested: "not_a_template", text: "x", allowed: ["faq_drawer"], used: new Map() }), "not_a_template");
  assert.equal(chooseLessonTemplate({ text: "anything", allowed: [], used: new Map() }), null);
});

test("writer retries once with the errors, then uses the fallback template", async () => {
  const fallback = LEARN_TEMPLATE_AI_GUIDES.myth_buster.fallbackTemplateId;
  const calls: string[] = [];
  const result = await writeTemplateBlock({
    templateId: "myth_buster",
    ctx,
    allowed: [fallback],
    call: async (_system, user) => {
      calls.push(user);
      if (calls.length < 3) return "{\"nope\":true}";
      return JSON.stringify(exampleTemplateBlock(fallback));
    },
  });
  assert.equal(calls.length, 3);
  assert.ok(/failed validation/i.test(calls[1]), "retry carries the validation errors");
  assert.ok(result);
  assert.equal(result!.usedFallback, true);
  assert.equal(result!.templateId, fallback);
});

test("writer gives up (plain slide) when the template and fallback both fail", async () => {
  let n = 0;
  const result = await writeTemplateBlock({ templateId: "faq_drawer", ctx, allowed: [], call: async () => { n++; return "not json"; } });
  assert.equal(result, null);
  assert.equal(n, 2);
});

test("first-try success makes one call", async () => {
  let n = 0;
  const result = await writeTemplateBlock({ templateId: "story_panels", ctx, allowed: [], call: async () => { n++; return JSON.stringify(exampleTemplateBlock("story_panels")); } });
  assert.equal(n, 1);
  assert.equal(result!.templateId, "story_panels");
});

test("quiz templates: 45 on 17 types; examples validate; quiz check writes valid questions", async () => {
  assert.equal(QUIZ_TEMPLATES.length, 45);
  assert.equal(new Set(QUIZ_TEMPLATES.map((t) => t.questionType)).size, 17);
  const check = exampleQuizCheck("Fees", 0);
  assert.ok(check.questions.length >= 1);
  const q = await writeQuizCheck({ ctx, call: async () => JSON.stringify({ questions: exampleQuizCheck("Fees", 1).questions }), seed: 1 });
  assert.ok(q && q.quiz.questions.length >= 1);
  const bad = validateQuizQuestions({ questions: [{ type: "single", prompt: "x", options: ["a"] }] }, QUIZ_TEMPLATES.slice(0, 1));
  assert.equal(bad.questions.length, 0);
  assert.ok(bad.errors.length > 0);
});

test("enrichment adds one template block and a quick check per lesson, offline", async () => {
  const lessons = [{ title: "Fees", slides: [{ id: "s1", heading: "Fees", bullets: ["Check the fee"], takeaway: "Check first" }] }];
  const out = await enrichLessonsWithTemplates(lessons, {
    courseTitle: "c", moduleTitle: "m", moduleIndex: 0, learnerBrief: "", language: "English",
    approved: TEMPLATE_REGISTRY.map((t) => t.templateId), offline: true,
  });
  const slides = out[0].slides as Array<Record<string, unknown>>;
  assert.equal(slides.length, 3);
  assert.ok(slides[1].adaptivePayload);
  assert.equal(slides[2].template, "quick_knowledge_check");
});

test("enrichment never breaks the lesson when the model fails", async () => {
  const lessons = [{ title: "Fees", slides: [{ id: "s1", heading: "Fees", bullets: ["a"], takeaway: "b" }] }];
  const out = await enrichLessonsWithTemplates(lessons, {
    courseTitle: "c", moduleTitle: "m", moduleIndex: 0, learnerBrief: "", language: "English",
    approved: ["faq_drawer"], call: async () => { throw new Error("down"); },
  });
  assert.equal(out[0].slides.length, 1);
});
