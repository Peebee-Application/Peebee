/**
 * Adds template blocks to AI-written lessons: one adaptive template block per lesson (chosen from the
 * AI guides) and one practice quiz check built from the quiz templates. Failures never break a course:
 * a block that can't be validated is simply left out, so the lesson keeps its plain slides.
 */
import type { LessonSlide } from "@peebee/shared";
import {
  chooseLessonTemplate,
  exampleQuizCheck,
  exampleTemplateBlock,
  selectableLessonTemplateIds,
  writeQuizCheck,
  writeTemplateBlock,
  type ModelCaller,
  type TemplateContext,
} from "./template-writer.js";

export const TEMPLATE_PACK_VERSION = "1.0.0";
export const QUIZ_CHECK_TEMPLATE_ID = "quick_knowledge_check";

type SlideLike = { heading: string; bullets: string[]; takeaway: string };
type LessonLike = { title: string; slides: SlideLike[] };

export interface EnrichOptions {
  courseTitle: string;
  moduleTitle: string;
  moduleIndex: number;
  learnerBrief: string;
  language: string;
  /** Template ids the admin settings currently allow the AI to use. */
  approved: Iterable<string>;
  /** Writer suggestions per lesson index (e.g. the module writer's "adaptiveTemplate"). */
  suggestions?: (string | undefined)[];
  used?: Map<string, number>;
  call?: ModelCaller;
  quizCall?: ModelCaller;
  /** Offline: use each template's validated example instead of calling a model. */
  offline?: boolean;
}

function notesOf(lesson: LessonLike): string[] {
  return lesson.slides.flatMap((s) => [s.heading + ": " + s.takeaway, ...s.bullets]).filter(Boolean).slice(0, 12);
}

function slideFor(lesson: LessonLike, id: string, templateId: string, payload: Record<string, unknown>, heading: string, moduleTitle: string): LessonSlide {
  const first = lesson.slides[0];
  const bullets = (first?.bullets?.length ? first.bullets : [lesson.title]).slice(0, 4);
  return {
    id,
    heading: heading.slice(0, 190) || lesson.title,
    template: templateId as LessonSlide["template"],
    templateVersion: TEMPLATE_PACK_VERSION,
    adaptivePayload: payload,
    tag: moduleTitle.slice(0, 48),
    bullets,
    takeaway: first?.takeaway || bullets[0],
  };
}

export async function enrichLessonsWithTemplates<L extends LessonLike>(lessons: L[], opts: EnrichOptions): Promise<L[]> {
  const approved = new Set(opts.approved);
  const allowed = selectableLessonTemplateIds(approved);
  const quizAllowed = approved.has(QUIZ_CHECK_TEMPLATE_ID);
  const used = opts.used ?? new Map<string, number>();
  return Promise.all(
    lessons.map(async (lesson, li) => {
      const ctx: TemplateContext = {
        courseTitle: opts.courseTitle,
        moduleTitle: opts.moduleTitle,
        lessonTitle: lesson.title,
        learnerBrief: opts.learnerBrief,
        language: opts.language,
        lessonNotes: notesOf(lesson),
      };
      const templateId = chooseLessonTemplate({
        suggested: opts.suggestions?.[li],
        text: lesson.title + " " + ctx.lessonNotes.join(" "),
        allowed,
        used,
      });
      if (templateId) used.set(templateId, (used.get(templateId) ?? 0) + 1);
      const base = "sl-" + opts.moduleIndex + "-" + li;
      const seed = opts.moduleIndex * 3 + li;
      const quizCaller = opts.quizCall ?? opts.call;
      const blockP: Promise<{ templateId: string; payload: Record<string, unknown> } | null> = !templateId
        ? Promise.resolve(null)
        : opts.offline
          ? Promise.resolve(exampleTemplateBlock(templateId)).then((p) => (p ? { templateId, payload: p } : null))
          : opts.call
            ? writeTemplateBlock({ templateId, ctx, call: opts.call, allowed }).catch((err) => {
                console.warn(`Learn Studio template enrich failed (${templateId}, "${lesson.title}"):`, err);
                return null;
              })
            : Promise.resolve(null);
      const checkP = !quizAllowed
        ? Promise.resolve(null)
        : opts.offline
          ? Promise.resolve({ quiz: exampleQuizCheck(lesson.title, seed) })
          : quizCaller
            ? writeQuizCheck({ ctx, call: quizCaller, seed }).catch((err) => {
                console.warn(`Learn Studio quiz check enrich failed ("${lesson.title}"):`, err);
                return null;
              })
            : Promise.resolve(null);
      const [block, check] = await Promise.all([blockP, checkP]);
      const slides: SlideLike[] = [...lesson.slides];
      if (block) {
        const heading = typeof block.payload.title === "string" ? block.payload.title : lesson.title;
        slides.splice(Math.min(1, slides.length), 0, slideFor(lesson, base + "-tpl", block.templateId, block.payload, heading, opts.moduleTitle));
      }
      if (check && check.quiz.questions.length) {
        slides.push(slideFor(lesson, base + "-check", QUIZ_CHECK_TEMPLATE_ID, check.quiz as unknown as Record<string, unknown>, "Quick check", opts.moduleTitle));
      }
      return { ...lesson, slides: slides.slice(0, 6) as L["slides"] };
    }),
  );
}
