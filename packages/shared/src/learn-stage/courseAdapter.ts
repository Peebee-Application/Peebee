import {
  DEFAULT_GRADING_POLICY,
  type CaptionCue,
  type CourseData,
  type CourseSlideV2,
  type CourseStage,
  type LearnStudioCourseDetail,
  type LearnStudioLesson,
  type LearnStudioQuestion,
  type LessonSlide,
  type MediaAsset,
  type SlideItem,
  type SlideTemplate,
  type SlideTheme,
  type StageQuizQuestion,
} from "../ai/providers.js";
import type { UpdateLearnCourseInput } from "../learn-studio-client.js";
import { resolveIconFromKeywords } from "./UnifiedIcon.js";

const THEMES: SlideTheme[] = ["emerald", "sky", "amber", "rose", "indigo"];

function splitCaptions(script: string, itemCount: number): CaptionCue[] {
  const clean = (script || "").replace(/[*_#`]/g, "").replace(/\s+/g, " ").trim();
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) {
    return [
      {
        id: "cue-1",
        text: "Review the key points highlighted on this slide.",
        highlightIndex: itemCount > 0 ? 0 : null,
        estSeconds: 4,
      },
    ];
  }

  return sentences.slice(0, 6).map((text, idx) => {
    const words = text.split(/\s+/).length;
    const estSeconds = Math.max(3, Math.min(8, Math.round(words / 2.6)));
    let highlightIndex: number | null = null;
    if (itemCount > 0) {
      if (idx === 0 && sentences.length > itemCount) {
        highlightIndex = null;
      } else {
        highlightIndex = Math.min(itemCount - 1, Math.max(0, idx - (sentences.length > itemCount ? 1 : 0)));
      }
    }
    return {
      id: `cue-${idx + 1}`,
      text,
      highlightIndex,
      estSeconds,
    };
  });
}

function mapQuestionsToStageQuiz(
  questions: LearnStudioQuestion[],
  remediationStage: number,
  remediationLabel: string,
): StageQuizQuestion[] {
  const letters = ["A", "B", "C", "D", "E", "F"];
  return questions.map((q, qi) => {
    const options = q.options.slice(0, 4).map((text, oi) => ({
      id: `opt-${qi}-${oi}`,
      label: letters[oi] || String(oi + 1),
      text,
    }));
    const correctIdx = typeof q.correctIndex === "number" ? q.correctIndex : 0;
    const correctOptionId = options[Math.min(correctIdx, Math.max(0, options.length - 1))]?.id ?? options[0]?.id ?? "opt-0-0";
    return {
      id: q.id || `q-${remediationStage}-${qi}`,
      scenario: q.topicTag ? `Topic: ${q.topicTag}` : undefined,
      prompt: q.prompt,
      options,
      correctOptionId,
      explanation: q.explanation || "Review the matching lesson slide to reinforce this concept.",
      remediationStage,
      remediationLabel,
    };
  });
}

function lessonSlideToV2(
  slide: LessonSlide,
  lesson: LearnStudioLesson,
  index: number,
  stageTag: string,
  defaultTemplate: SlideTemplate,
  theme: SlideTheme,
  resolveMediaUrl: (u: string | null | undefined) => string | null,
): CourseSlideV2 {
  const rawImg = slide.media?.url || lesson.mediaUrl;
  const resolvedUrl = resolveMediaUrl(rawImg);

  const media: MediaAsset | undefined = slide.media
    ? {
        ...slide.media,
        url: resolveMediaUrl(slide.media.url) || slide.media.url,
      }
    : resolvedUrl
      ? {
          kind: "ai_generated",
          url: resolvedUrl,
          alt: slide.visualPrompt || slide.heading || lesson.title,
          focalPoint: { x: 50, y: 50 },
          sourceProvider: "studio-curated",
          attribution: lesson.mediaProvider ? `Visual via ${lesson.mediaProvider}` : undefined,
        }
      : undefined;

  const items: SlideItem[] =
    slide.items && slide.items.length > 0
      ? slide.items
      : slide.bullets.slice(0, 4).map((b, bi) => {
          const parts = b.split(/[:—-]\s+/);
          const title = (parts[0] || b).trim().slice(0, 52);
          const subtitle = parts.length > 1 ? parts.slice(1).join(" — ").trim() : undefined;
          return {
            id: `${slide.id}-item-${bi}`,
            badge: `0${bi + 1}`,
            title,
            subtitle,
            icon: resolveIconFromKeywords(b),
          };
        });

  const audioScript = slide.audioScript || lesson.audioScript || `${slide.heading}. ${slide.bullets.join(". ")}. ${slide.takeaway}`;
  const captions = slide.captions && slide.captions.length > 0 ? slide.captions : splitCaptions(audioScript, items.length);

  return {
    id: slide.id || `${lesson.id}-sl-${index}`,
    template: slide.template || defaultTemplate,
    theme: slide.theme || theme,
    tag: slide.tag || stageTag,
    title: slide.heading || lesson.title,
    subtitle: slide.subtitle || slide.takeaway || undefined,
    statValue: slide.statValue,
    statUnit: slide.statUnit,
    statLabel: slide.statLabel,
    media,
    items,
    decision: slide.decision,
    checklist: slide.checklist,
    sources: slide.sources,
    audioScript,
    captions,
    defaultSearchQuery: slide.defaultSearchQuery || slide.visualPrompt || slide.heading || lesson.title,
    lessonId: lesson.id,
  };
}

/**
 * Converts any backend `LearnStudioCourseDetail` into the unified 11-Stage Peebee Stage `CourseData`.
 * If the creator already saved Stage edits (`stageData` on the first lesson's content), those are hydrated directly.
 */
export function courseDetailToStageData(
  detail: LearnStudioCourseDetail,
  resolveMediaUrl: (u: string | null | undefined) => string | null,
): CourseData {
  const depthLabel: CourseData["depth"] =
    detail.moduleLength === "short" ? "Quick" : detail.moduleLength === "deep" ? "Deep" : "Standard";

  // Check if creator previously saved a full Peebee Stage snapshot
  const firstLesson = detail.modules[0]?.lessons[0];
  if (firstLesson?.content?.stageData && firstLesson.content.stageData.length >= 4) {
    return {
      id: detail.id,
      title: detail.title,
      subtitle: detail.description || detail.promptTopic,
      depth: depthLabel,
      domain: detail.category || "General",
      stages: firstLesson.content.stageData,
    };
  }

  const allLessons = detail.modules.flatMap((m) =>
    m.lessons.map((l) => ({ ...l, moduleTitle: m.title, moduleSummary: m.summary })),
  );
  const coverUrl = resolveMediaUrl(detail.coverImageUrl || allLessons[0]?.mediaUrl);
  const coverMedia: MediaAsset | undefined = coverUrl
    ? {
        kind: "ai_generated",
        url: coverUrl,
        alt: detail.title,
        focalPoint: { x: 50, y: 45 },
        sourceProvider: "studio-curated",
        attribution: detail.coverProvider ? `Course cover via ${detail.coverProvider}` : undefined,
      }
    : undefined;

  // Gather quizzes across lessons and final exam
  const allLessonQuestions = allLessons.flatMap((l) => l.quiz?.questions ?? []);
  const finalQuestions = detail.finalExam?.questions ?? [];

  const qStage4 = allLessonQuestions.slice(0, 3);
  const qStage6 = allLessonQuestions.slice(3, 7);
  const qStage8 = allLessonQuestions.slice(7, 12);

  // Stage 1: Intro
  const stage1Slide: CourseSlideV2 = {
    id: `${detail.id}-st1-1`,
    template: "hero_cover",
    theme: "emerald",
    tag: "STAGE 1 • INTRODUCTION",
    title: detail.title,
    subtitle: detail.description || `Guided course for ${detail.audience || "everyday learners"}.`,
    media: coverMedia,
    items: [
      { id: "s1-i1", title: `${detail.modules.length} Modules`, badge: "STRUCTURE", icon: resolveIconFromKeywords("book lesson") },
      { id: "s1-i2", title: `${allLessons.length} Lessons`, badge: "GUIDED", icon: resolveIconFromKeywords("check shield") },
      { id: "s1-i3", title: detail.language || "English", badge: "VOICE", icon: resolveIconFromKeywords("audio voice") },
    ],
    audioScript: `Welcome to ${detail.title}. ${detail.description || "In this interactive course, we will move step by step with visual slides, spoken narration, and quick mastery checks."}`,
    captions: splitCaptions(
      `Welcome to ${detail.title}. ${detail.description || "We will move step by step through crisp visual slides and quick knowledge checks."}`,
      3,
    ),
    defaultSearchQuery: detail.title,
  };

  // Stage 2: What You'll Learn (3 outcome pointers from modules/lessons)
  const outcomeItems: SlideItem[] = (detail.modules.length >= 3 ? detail.modules.slice(0, 3) : allLessons.slice(0, 3)).map(
    (entry, idx) => ({
      id: `s2-item-${idx}`,
      badge: `0${idx + 1}`,
      title: entry.title.slice(0, 42),
      subtitle: ("summary" in entry && entry.summary ? entry.summary : "Build practical confidence step by step.").slice(0, 85),
      icon: resolveIconFromKeywords(entry.title),
    }),
  );
  if (outcomeItems.length === 0) {
    outcomeItems.push({
      id: "s2-item-0",
      badge: "01",
      title: "Core Foundations",
      subtitle: "Master the essential principles and apply them immediately.",
      icon: resolveIconFromKeywords(detail.title),
    });
  }
  const stage2Slide: CourseSlideV2 = {
    id: `${detail.id}-st2-1`,
    template: "pointers_grid",
    theme: "sky",
    tag: "STAGE 2 • WHAT YOU'LL LEARN",
    title: "Your Learning Roadmap",
    subtitle: "Three core outcomes you will master in this course.",
    items: outcomeItems,
    audioScript: `Here is what you will master in ${detail.title}. ${outcomeItems.map((it, i) => `Outcome ${i + 1}: ${it.title}. ${it.subtitle || ""}`).join(" ")}`,
    captions: splitCaptions(
      `Here is what you will master in ${detail.title}. ${outcomeItems.map((it) => `${it.title}. ${it.subtitle || ""}`).join(" ")}`,
      outcomeItems.length,
    ),
    defaultSearchQuery: detail.category || detail.title,
  };

  // Stage 3: Why This Matters + Interactive Poll
  const firstPollLesson = allLessons.find((l) => l.content.poll && l.content.poll.options.length >= 2);
  const pollOptions = (firstPollLesson?.content.poll?.options ?? [
    "Build practical everyday skills",
    "Prepare for work or business",
    "Help my family or community",
    "Earn a verified certificate",
  ]).slice(0, 4);
  const stage3Slide: CourseSlideV2 = {
    id: `${detail.id}-st3-1`,
    template: "interactive_poll",
    theme: "amber",
    tag: "STAGE 3 • WHY THIS MATTERS",
    title: firstPollLesson?.content.poll?.question || `What is your main goal with ${detail.title}?`,
    subtitle: "Tap an option to personalize your focus and see learner insights.",
    poll: {
      question: firstPollLesson?.content.poll?.question || `What brings you to ${detail.title} today?`,
      options: pollOptions.map((label, idx) => ({
        id: `poll-opt-${idx}`,
        label,
        votes: [42, 28, 19, 11][idx] ?? 15,
        followUpCaption: `Great choice — keep "${label}" in mind as we move into the guided lessons.`,
      })),
    },
    audioScript: `Before we dive in, take a second to answer this quick pulse check. ${firstPollLesson?.content.poll?.question || "Tell us what matters most to you in this course."}`,
    captions: [
      {
        id: "s3-c1",
        text: "Tap the option that best matches your current situation or goal.",
        highlightIndex: null,
        estSeconds: 5,
      },
    ],
    defaultSearchQuery: detail.title,
  };

  // Stage 4: Purpose Check Quiz (5%)
  const stage4Questions =
    qStage4.length > 0
      ? mapQuestionsToStageQuiz(qStage4, 2, "Stage 2: Outcomes")
      : finalQuestions.length > 0
        ? mapQuestionsToStageQuiz(finalQuestions.slice(0, 2), 2, "Stage 2: Outcomes")
        : [
            {
              id: `${detail.id}-s4-q1`,
              prompt: `What is the primary focus of "${detail.title}"?`,
              options: [
                { id: "a", label: "A", text: detail.description?.slice(0, 90) || "Applying structured practical steps safely" },
                { id: "b", label: "B", text: "Memorizing unrelated trivia without practice" },
                { id: "c", label: "C", text: "Skipping verification and safety checks" },
                { id: "d", label: "D", text: "Ignoring real-world context" },
              ],
              correctOptionId: "a",
              explanation: "Peebee Learn courses focus on clear, actionable understanding you can apply right away.",
              remediationStage: 1,
              remediationLabel: "Stage 1: Introduction",
            },
          ];

  const stage4Slide: CourseSlideV2 = {
    id: `${detail.id}-st4-1`,
    template: "scenario_quiz",
    theme: "indigo",
    tag: "STAGE 4 • PURPOSE CHECK (5%)",
    title: "Quick Purpose Check",
    subtitle: "5% of your composite grade — verify your readiness before diving in.",
    quiz: stage4Questions,
    audioScript: "Let us do a quick readiness check worth five percent of your composite grade.",
    captions: [
      { id: "s4-c1", text: "Answer these quick questions to unlock your full momentum.", highlightIndex: null, estSeconds: 5 },
    ],
  };

  // Split lessons between Stage 5 (Subject Overview) and Stage 7 (Deep Dive)
  const splitIdx = Math.max(1, Math.ceil(allLessons.length / 2));
  const overviewLessons = allLessons.slice(0, splitIdx);
  const deepDiveLessons = allLessons.slice(splitIdx);

  const overviewTemplates: SlideTemplate[] = ["process_flow", "split_spotlight", "stat_impact", "pointers_grid"];
  const stage5Slides: CourseSlideV2[] = overviewLessons.flatMap((les, li) => {
    const slides = les.content.slides.length > 0 ? les.content.slides : [
      { id: `${les.id}-auto`, heading: les.title, bullets: [les.audioScript.slice(0, 90)], takeaway: les.moduleTitle },
    ];
    return slides.map((sl, si) =>
      lessonSlideToV2(
        sl,
        les,
        si,
        `STAGE 5 • LESSON ${li + 1} OVERVIEW`,
        overviewTemplates[(li + si) % overviewTemplates.length],
        THEMES[(li + si) % THEMES.length],
        resolveMediaUrl,
      ),
    );
  });

  // Stage 6: Overview Quiz (15%)
  const stage6Questions =
    qStage6.length > 0
      ? mapQuestionsToStageQuiz(qStage6, 5, "Stage 5: Subject Overview")
      : allLessonQuestions.length > 0
        ? mapQuestionsToStageQuiz(allLessonQuestions.slice(0, 3), 5, "Stage 5: Subject Overview")
        : stage4Questions.map((q, i) => ({ ...q, id: `${q.id}-ov-${i}`, remediationStage: 5, remediationLabel: "Stage 5: Subject Overview" }));

  const stage6Slide: CourseSlideV2 = {
    id: `${detail.id}-st6-1`,
    template: "scenario_quiz",
    theme: "sky",
    tag: "STAGE 6 • OVERVIEW QUIZ (15%)",
    title: "Foundational Overview Check",
    subtitle: "15% of your composite grade — confirm the core concepts.",
    quiz: stage6Questions,
    audioScript: "Time for your overview quiz, worth fifteen percent of your final grade.",
    captions: [
      { id: "s6-c1", text: "Test your understanding of the core overview concepts.", highlightIndex: null, estSeconds: 5 },
    ],
  };

  // Stage 7: Deep Dive
  const deepTemplates: SlideTemplate[] = ["split_spotlight", "myth_vs_fact", "timeline_story", "process_flow"];
  const effectiveDeepLessons = deepDiveLessons.length > 0 ? deepDiveLessons : overviewLessons;
  const stage7Slides: CourseSlideV2[] = effectiveDeepLessons.flatMap((les, li) => {
    const slides = les.content.slides.length > 0 ? les.content.slides : [
      { id: `${les.id}-deep`, heading: les.title, bullets: [les.audioScript.slice(0, 90)], takeaway: les.moduleTitle },
    ];
    return slides.map((sl, si) =>
      lessonSlideToV2(
        sl,
        les,
        si,
        `STAGE 7 • DEEP DIVE ${li + 1}`,
        deepTemplates[(li + si) % deepTemplates.length],
        THEMES[(li + si + 2) % THEMES.length],
        resolveMediaUrl,
      ),
    );
  });

  // Stage 8: Mastery Quiz (20%)
  const stage8Questions =
    qStage8.length > 0
      ? mapQuestionsToStageQuiz(qStage8, 7, "Stage 7: Deep Dive")
      : allLessonQuestions.length > 1
        ? mapQuestionsToStageQuiz(allLessonQuestions.slice(-3), 7, "Stage 7: Deep Dive")
        : stage6Questions.map((q, i) => ({ ...q, id: `${q.id}-ms-${i}`, remediationStage: 7, remediationLabel: "Stage 7: Deep Dive" }));

  const stage8Slide: CourseSlideV2 = {
    id: `${detail.id}-st8-1`,
    template: "scenario_quiz",
    theme: "amber",
    tag: "STAGE 8 • MASTERY QUIZ (20%)",
    title: "Applied Mastery Check",
    subtitle: "20% of your composite grade — apply what you learned to scenarios.",
    quiz: stage8Questions,
    audioScript: "Let us verify your applied mastery. This check counts for twenty percent of your grade.",
    captions: [
      { id: "s8-c1", text: "Apply your deep-dive skills to these practical scenarios.", highlightIndex: null, estSeconds: 5 },
    ],
  };

  // Stage 9: Review Cheat Sheet
  const keyTakeaways: SlideItem[] = allLessons.slice(0, 4).map((l, idx) => ({
    id: `recap-${idx}`,
    badge: `0${idx + 1}`,
    title: l.title.slice(0, 42),
    subtitle: (l.content.slides[0]?.takeaway || l.moduleSummary || "Key applied takeaway.").slice(0, 85),
    icon: resolveIconFromKeywords(l.title),
  }));
  const stage9Slide: CourseSlideV2 = {
    id: `${detail.id}-st9-1`,
    template: "cheat_sheet",
    theme: "emerald",
    tag: "STAGE 9 • REVIEW CHEAT SHEET",
    title: "Exam Readiness Recap",
    subtitle: "Scan your core takeaways and check off each item before the Final Exam.",
    items: keyTakeaways,
    checklist: [
      { id: "chk-1", text: "I can explain the core concepts in my own words." },
      { id: "chk-2", text: "I know the key practical steps and warning signs." },
      { id: "chk-3", text: "I am ready to score above the 40% Final Exam floor." },
    ],
    audioScript: "Before taking your final exam, review this one-page cheat sheet and check off your readiness items.",
    captions: [
      { id: "s9-c1", text: "Scan the key takeaways and tap each readiness checkbox.", highlightIndex: null, estSeconds: 5 },
    ],
  };

  // Stage 10: Final Comprehensive Exam (60% weight, 40% hard floor)
  const stage10Questions =
    finalQuestions.length > 0
      ? mapQuestionsToStageQuiz(finalQuestions, 7, "Stage 7: Deep Dive")
      : allLessonQuestions.length > 0
        ? mapQuestionsToStageQuiz(allLessonQuestions.slice(0, 6), 5, "Stage 5: Subject Overview")
        : stage4Questions.map((q, i) => ({ ...q, id: `${q.id}-fn-${i}` }));

  const stage10Slide: CourseSlideV2 = {
    id: `${detail.id}-st10-1`,
    template: "scenario_quiz",
    theme: "rose",
    tag: "STAGE 10 • FINAL EXAM (60% • 40% FLOOR)",
    title: `${detail.title} — Final Exam`,
    subtitle: "60% of your composite grade. You must score at least 40% here to qualify for certification.",
    quiz: stage10Questions,
    audioScript: "Welcome to the Final Comprehensive Exam. It carries sixty percent of your composite grade with a forty percent minimum floor.",
    captions: [
      { id: "s10-c1", text: "Complete all questions to calculate your weighted grade and certification status.", highlightIndex: null, estSeconds: 5 },
    ],
  };

  // Stage 11: References, Attribution & Safety Disclaimer
  const stage11Slide: CourseSlideV2 = {
    id: `${detail.id}-st11-1`,
    template: "cheat_sheet",
    theme: "daylight",
    tag: "STAGE 11 • REFERENCES & ATTRIBUTION",
    title: "Sources, Media Credits & Notice",
    subtitle: detail.safetyDisclaimer || "Educational reference guide curated via Peebee Learn Studio.",
    items: [
      {
        id: "ref-1",
        badge: "CREATOR",
        title: detail.creatorName || "Peebee Learn Creator",
        subtitle: `Category: ${detail.category} · Language: ${detail.language}`,
        icon: resolveIconFromKeywords("certificate award"),
      },
      {
        id: "ref-2",
        badge: "NOTICE",
        title: detail.safetyDisclaimer ? "Safety & Professional Notice" : "Educational Guidance",
        subtitle:
          detail.safetyDisclaimer ||
          "Verify high-stakes medical, legal, or financial actions with a licensed professional.",
        icon: resolveIconFromKeywords("warning shield"),
      },
    ],
    sources: [
      {
        title: detail.title,
        org: detail.creatorName || "Peebee Learn Studio",
        note: `AI-assisted curriculum (${detail.llmProviderUsed || "Peebee Brain"}) reviewed for mobile-first learning.`,
      },
    ],
    audioScript: "Thank you for completing this course. All open-license media credits and safety references are logged here automatically.",
    captions: [
      { id: "s11-c1", text: "Media attributions and course references are automatically tracked here.", highlightIndex: null, estSeconds: 5 },
    ],
  };

  const stages: CourseStage[] = [
    { stageNumber: 1, moduleNumber: 1, moduleTitle: "Orientation", title: "Introduction", shortTitle: "Intro", slides: [stage1Slide] },
    { stageNumber: 2, moduleNumber: 1, moduleTitle: "Orientation", title: "What You'll Learn", shortTitle: "Outcomes", slides: [stage2Slide] },
    { stageNumber: 3, moduleNumber: 1, moduleTitle: "Orientation", title: "Why This Matters", shortTitle: "Why / Poll", slides: [stage3Slide] },
    { stageNumber: 4, moduleNumber: 1, moduleTitle: "Orientation", title: "Purpose Check Quiz", shortTitle: "Purpose Quiz", assessmentWeight: 5, slides: [stage4Slide] },
    { stageNumber: 5, moduleNumber: 2, moduleTitle: "Foundations", title: "Subject Overview", shortTitle: "Overview", slides: stage5Slides },
    { stageNumber: 6, moduleNumber: 2, moduleTitle: "Foundations", title: "Overview Quiz", shortTitle: "Overview Quiz", assessmentWeight: 15, slides: [stage6Slide] },
    { stageNumber: 7, moduleNumber: 3, moduleTitle: "Mastery", title: "Deep Dive", shortTitle: "Deep Dive", slides: stage7Slides },
    { stageNumber: 8, moduleNumber: 3, moduleTitle: "Mastery", title: "Mastery Quiz", shortTitle: "Mastery Quiz", assessmentWeight: 20, slides: [stage8Slide] },
    { stageNumber: 9, moduleNumber: 4, moduleTitle: "Certification", title: "Review & Cheat Sheet", shortTitle: "Cheat Sheet", slides: [stage9Slide] },
    { stageNumber: 10, moduleNumber: 4, moduleTitle: "Certification", title: "Final Comprehensive Test", shortTitle: "Final Test", assessmentWeight: 60, hardFloorPercent: 40, slides: [stage10Slide] },
    { stageNumber: 11, moduleNumber: 4, moduleTitle: "Certification", title: "References & Disclaimer", shortTitle: "References", slides: [stage11Slide] },
  ];

  return {
    id: detail.id,
    title: detail.title,
    subtitle: detail.description || detail.promptTopic,
    depth: depthLabel,
    preset: "mobile_default",
    gradingPolicy: DEFAULT_GRADING_POLICY,
    domain: detail.category || "General",
    stages,
  };
}

/**
 * Builds a `PATCH /v1/learn/courses/:id` payload that persists the edited Peebee Stage `CourseData`
 * cleanly inside the first lesson's `content.stageData` while keeping all existing modules/lessons intact.
 */
export function buildCoursePatchFromStageData(
  detail: LearnStudioCourseDetail,
  stageData: CourseData,
): UpdateLearnCourseInput {
  return {
    title: stageData.title,
    description: stageData.subtitle,
    modules: detail.modules.map((mod, mi) => ({
      id: mod.id,
      title: mod.title,
      summary: mod.summary,
      orderIndex: mi,
      lessons: mod.lessons.map((les, li) => ({
        id: les.id,
        title: les.title,
        orderIndex: li,
        estimatedMinutes: les.estimatedMinutes,
        audioScript: les.audioScript,
        content:
          mi === 0 && li === 0
            ? {
                ...les.content,
                stageData: stageData.stages,
              }
            : les.content,
      })),
    })),
  };
}
