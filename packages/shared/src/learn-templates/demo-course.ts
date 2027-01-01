/**
 * A small built-in lesson room course used for the public practice preview (/preview/templates-demo?practice=ui).
 * It uses the template pack's own validated examples, so it needs no sign-in and no API.
 */
import type { CourseData, CourseSlideV2 } from "../ai/providers.js";
import { DYNAMIC_QUIZ_PRACTICE_FIXTURE } from "./fixtures.js";
import {
  FIXTURE_42_SAFETY,
  FIXTURE_43_GLOSSARY,
  FIXTURE_44_FAQ,
  FIXTURE_46_MONEY,
  FIXTURE_48_STORY,
} from "./generated/extended-fixtures.js";
import type { AdaptiveTemplateId } from "./types.js";

export const TEMPLATE_DEMO_COURSE_ID = "templates-demo";

function slide(id: string, template: AdaptiveTemplateId, title: string, payload: unknown): CourseSlideV2 {
  return {
    id,
    template,
    templateVersion: "1.0.0",
    tag: "Mobile money",
    title,
    adaptivePayload: payload as Record<string, unknown>,
    audioScript: "",
    captions: [],
  };
}

export function buildTemplateDemoCourse(): CourseData {
  const slides: CourseSlideV2[] = [
    slide("demo-story", "story_panels", "Aisha's first transfer", FIXTURE_48_STORY),
    slide("demo-glossary", "local_glossary", "Words you will hear", FIXTURE_43_GLOSSARY),
    slide("demo-safety", "safety_procedure", "Stay safe at the agent", FIXTURE_42_SAFETY),
    slide("demo-money", "money_calculator", "Work out the fee", FIXTURE_46_MONEY),
    slide("demo-faq", "faq_drawer", "Common questions", FIXTURE_44_FAQ),
    slide("demo-check", "quick_knowledge_check", "Quick check", DYNAMIC_QUIZ_PRACTICE_FIXTURE),
  ];
  return {
    id: TEMPLATE_DEMO_COURSE_ID,
    title: "Mobile money basics",
    subtitle: "Practice lesson room",
    depth: "Quick",
    domain: "Money",
    stages: [
      {
        stageNumber: 1,
        moduleNumber: 1,
        moduleTitle: "Sending money",
        title: "Sending money safely",
        shortTitle: "Sending money",
        slides,
        lessons: [{ id: "demo-lesson-1", title: "Sending money safely", slides }],
      },
    ],
  };
}
