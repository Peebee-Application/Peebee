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
  type UpdateLearnCourseInput,
} from "@peebee/shared";
import { resolveIconFromKeywords } from "./UnifiedIcon";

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
        text: "Follow the key points highlighted on this slide.",
        highlightIndex: itemCount > 0 ? 0 : null,
        estSeconds: 4,
      },
    ];
  }

  return sentences.slice(0, 20).map((text, idx, arr) => {
    const words = text.split(/\s+/).length;
    const estSeconds = Math.max(3, Math.min(11, Math.round(words / 2.5)));
    let highlightIndex: number | null = null;
    if (itemCount > 0) {
      if (idx === 0 && arr.length > itemCount) {
        highlightIndex = null;
      } else {
        const progressed = idx - (arr.length > itemCount ? 1 : 0);
        const span = Math.max(1, arr.length - (arr.length > itemCount ? 1 : 0));
        highlightIndex = Math.min(itemCount - 1, Math.max(0, Math.floor((progressed / span) * itemCount)));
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
    const correctOptionId =
      options[Math.min(correctIdx, Math.max(0, options.length - 1))]?.id ?? options[0]?.id ?? "opt-0-0";
    return {
      id: q.id || `q-${remediationStage}-${qi}`,
      scenario: q.topicTag ? q.topicTag : undefined,
      prompt: q.prompt,
      options,
      correctOptionId,
      explanation: q.explanation || "Review the lesson to see the evidence behind this answer.",
      remediationStage,
      remediationLabel,
    };
  });
}

function lessonSlideToV2(
  slide: LessonSlide,
  lesson: LearnStudioLesson,
  index: number,
  moduleTag: string,
  defaultTemplate: SlideTemplate,
  theme: SlideTheme,
  resolveMediaUrl: (u: string | null | undefined) => string | null,
): CourseSlideV2 {
  const rawImg = slide.media?.url || lesson.mediaUrl;
  const resolvedUrl = resolveMediaUrl(rawImg);

  const photo=lesson.content.imageSources?.find(source=>source.url===rawImg);
  const attr = lesson.mediaAttribution;
  const formattedAttr = attr
    ? `${attr.title}${attr.author ? ` — ${attr.author}` : ""}${attr.license ? ` (${attr.license})` : ""}${attr.source_name ? ` · ${attr.source_name}` : ""}`
    : undefined;
  const media: MediaAsset | undefined = slide.media
    ? {
        ...slide.media,
        url: resolveMediaUrl(slide.media.url) || slide.media.url,
      }
    : resolvedUrl
      ? {
          kind: photo || attr ? "stock" : "ai_generated",
          url: resolvedUrl,
          alt: photo?.alt || attr?.title || slide.visualPrompt || slide.heading || lesson.title,
          focalPoint: { x: 50, y: 50 },
          sourceProvider: photo
            ? photo.id.startsWith("met-")
              ? "met-open-access"
              : "wikimedia"
            : attr?.source_name
              ? (lesson.mediaProvider as MediaAsset["sourceProvider"]) || "studio-curated"
              : "studio-curated",
          licenseUrl: photo?.licenseUrl ?? attr?.license_url ?? undefined,
          attribution: photo?.attribution ?? formattedAttr ?? (lesson.mediaProvider ? `Visual via ${lesson.mediaProvider}` : undefined),
        }
      : undefined;

  const template = slide.template || defaultTemplate;
  const items: SlideItem[] =
    slide.items && slide.items.length > 0
      ? slide.items
      : slide.bullets.slice(0, 4).map((b, bi) => {
          if (template === "myth_vs_fact") {
            const cleaned = b.replace(/^myth:\s*/i, "");
            const split = cleaned.split(/\s*(?:—|--|\||fact:)\s*/i);
            return {
              id: `${slide.id}-item-${bi}`,
              badge: bi % 2 === 0 ? "MYTH" : "FACT",
              title: (split[0] || cleaned).trim().slice(0, 75),
              subtitle: split.length > 1 ? split.slice(1).join(" — ").trim() : undefined,
              icon: resolveIconFromKeywords(b),
              variant: split.length > 1 ? "positive" : bi % 2 === 0 ? "negative" : "positive",
            };
          }
          const parts = b.split(/[:—]\s+/);
          const title = (parts[0] || b).trim().slice(0, 68);
          const subtitle = parts.length > 1 ? parts.slice(1).join(" — ").trim() : undefined;
          return {
            id: `${slide.id}-item-${bi}`,
            badge: `0${bi + 1}`,
            title,
            subtitle,
            icon: resolveIconFromKeywords(b),
          };
        });

  const audioScript =
    slide.audioScript ||
    lesson.audioScript ||
    `${slide.heading}. ${slide.bullets.join(". ")}. ${slide.takeaway}`;
  const storedCaptionsLen = (slide.captions ?? []).reduce((n, c) => n + c.text.length, 0);
  const captions =
    slide.captions && slide.captions.length > 0 && storedCaptionsLen >= audioScript.length * 0.75
      ? slide.captions
      : splitCaptions(audioScript, items.length);

  return {
    id: slide.id || `${lesson.id}-sl-${index}`,
    template,
    theme: slide.theme || theme,
    tag: slide.tag || moduleTag,
    title: slide.heading || lesson.title,
    subtitle: slide.subtitle || slide.takeaway || undefined,
    statValue: slide.statValue,
    statUnit: slide.statUnit,
    statLabel: slide.statLabel,
    media,
    items,
    ...(slide.adaptivePayload ? { adaptivePayload: slide.adaptivePayload, templateVersion: slide.templateVersion } : {}),
    decision: slide.decision,
    checklist: slide.checklist,
    chart: slide.chart,
    sources: slide.sources,
    audioScript,
    captions,
    defaultSearchQuery: slide.defaultSearchQuery || slide.visualPrompt || slide.heading || lesson.title,
    lessonId: lesson.id,
    audioUrl: lesson.narrationPlayable !== false && lesson.audioUrl ? resolveMediaUrl(lesson.audioUrl) : null,
    narrationRequired: lesson.narrationRequired,
    narrationStatus: lesson.narrationStatus,
    narrationPlayable: Boolean(lesson.narrationPlayable && lesson.audioUrl),
    narrationError: lesson.narrationError ?? null,
    narrationProvider: lesson.audioProvider ?? null,
    narrationLanguage: lesson.narrationLanguage ?? null,
  };
}

function extractSourcesFromNotes(lessons: LearnStudioLesson[]): Array<{ title: string; org: string; note: string }> {
  const found: Array<{ title: string; org: string; note: string }> = [];
  const seenAssets = new Set<string>();
  for (const l of lessons) {
    for (const source of l.content.imageSources ?? []) {
      if (seenAssets.has(source.id)) continue;
      seenAssets.add(source.id);
      found.push({ title: source.alt, org: source.creator, note: `${source.license} — ${source.sourceUrl} — ${source.licenseUrl}` });
    }
    const notes = (l.content.studyNotes || "").split("Image references:")[0];
    const idx = notes.indexOf("Sources & Further Reading:");
    if (idx < 0) continue;
    const lines = notes
      .slice(idx + "Sources & Further Reading:".length)
      .split("\n")
      .map((s) => s.replace(/^[•\-*]\s*/, "").trim())
      .filter(Boolean);
    for (const line of lines) {
      const [title, url] = line.split(/\s+—\s+/);
      if (title) {
        found.push({
          title: title.trim(),
          org: "Reference",
          note: url?.trim() || "Verified reading source",
        });
      }
    }
  }
  return found;
}

/**
 * Converts a backend `LearnStudioCourseDetail` directly into a clean, authentic Peebee Stage `CourseData`
 * preserving the course's real modules, real lesson titles, real opening poll, per-module checks, and final exam.
 */
export function courseDetailToStageData(
  detail: LearnStudioCourseDetail,
  resolveMediaUrl: (u: string | null | undefined) => string | null,
): CourseData {
  const depthLabel: CourseData["depth"] =
    detail.moduleLength === "short" ? "Quick" : detail.moduleLength === "deep" ? "Deep" : "Standard";

  const firstLesson = detail.modules[0]?.lessons[0];
  if (firstLesson?.content?.stageData && firstLesson.content.stageData.length >= 2) {
    return {
      id: detail.id,
      draftRevision:detail.currentRevision,
      title: detail.title,
      subtitle: detail.description || detail.promptTopic,
      depth: depthLabel,
      domain: detail.category || "General",
      stages: firstLesson.content.stageData,
    };
  }

  const allLessons = detail.modules.flatMap((m) => m.lessons);
  const rawCover = detail.coverImageUrl || allLessons[0]?.mediaUrl;
  const coverPhoto = allLessons.flatMap(l=>l.content.imageSources??[]).find(source=>source.url===rawCover);
  const coverUrl = resolveMediaUrl(rawCover);
  const coverAttr = detail.coverAttribution;
  const formattedCoverAttr = coverAttr
    ? `${coverAttr.title}${coverAttr.author ? ` — ${coverAttr.author}` : ""}${coverAttr.license ? ` (${coverAttr.license})` : ""}${coverAttr.source_name ? ` · ${coverAttr.source_name}` : ""}`
    : undefined;
  const coverMedia: MediaAsset | undefined = coverUrl
    ? {
        kind: coverPhoto || coverAttr ? "stock" : "ai_generated",
        url: coverUrl,
        alt: coverPhoto?.alt || coverAttr?.title || detail.title,
        focalPoint: { x: 50, y: 45 },
        sourceProvider: coverPhoto ? (coverPhoto.id.startsWith("met-")?"met-open-access":"wikimedia") : "studio-curated",
        attribution: coverPhoto?.attribution || formattedCoverAttr || (detail.coverProvider ? `Visual via ${detail.coverProvider}` : undefined),
        licenseUrl: coverPhoto?.licenseUrl ?? coverAttr?.license_url ?? undefined,
      }
    : undefined;

  const stages: CourseStage[] = [];
  let nextStageNum = 1;

  const introScript = `Welcome to ${detail.title}. ${detail.description || detail.promptTopic || ""} This course has ${detail.modules.length} ${detail.modules.length === 1 ? "module" : "modules"} and ${allLessons.length} guided ${allLessons.length === 1 ? "lesson" : "lessons"}. Tap Next whenever you are ready to begin.`
    .replace(/\s+/g, " ")
    .trim();

  const openingSlides: CourseSlideV2[] = [
    {
      id: `${detail.id}-cover`,
      template: "hero_cover",
      theme: "emerald",
      tag: `${detail.category || "COURSE"} • ${depthLabel.toUpperCase()}`,
      title: detail.title,
      subtitle: detail.description || detail.promptTopic,
      media: coverMedia,
      items: [
        {
          id: "cov-1",
          title: `${detail.modules.length} ${detail.modules.length === 1 ? "Module" : "Modules"}`,
          badge: "SYLLABUS",
          icon: resolveIconFromKeywords("book lesson"),
        },
        {
          id: "cov-2",
          title: `${allLessons.length} ${allLessons.length === 1 ? "Lesson" : "Lessons"}`,
          badge: "GUIDED",
          icon: resolveIconFromKeywords("check shield"),
        },
      ],
      audioScript: introScript,
      captions: splitCaptions(introScript, 2),
      defaultSearchQuery: detail.title,
    },
  ];

  const openingPoll = firstLesson?.content.poll;
  if (openingPoll && openingPoll.options && openingPoll.options.length >= 2) {
    openingSlides.push({
      id: `${detail.id}-opening-poll`,
      template: "interactive_poll",
      theme: "amber",
      tag: "WARM-UP QUESTION",
      title: openingPoll.question,
      subtitle: openingPoll.reflectionPrompt || "Pick your instinct before we test it against the evidence.",
      poll: {
        question: openingPoll.question,
        options: openingPoll.options.slice(0, 4).map((label, idx) => ({
          id: `poll-opt-${idx}`,
          label,
          votes: [38, 31, 20, 11][idx] ?? 15,
          followUpCaption: openingPoll.reflectionPrompt || `Good instinct — let's test "${label}" against the real evidence in Module 1.`,
        })),
      },
      audioScript: `${openingPoll.question} ${openingPoll.reflectionPrompt || ""}`.trim(),
      captions: splitCaptions(openingPoll.question, 0),
      defaultSearchQuery: detail.title,
    });
  }

  stages.push({
    stageNumber: nextStageNum++,
    moduleNumber: 1,
    moduleTitle: "Start",
    title: detail.title,
    shortTitle: "Start",
    slides: openingSlides,
  });

  const moduleTemplates: SlideTemplate[] = [
    "split_spotlight",
    "myth_vs_fact",
    "timeline_story",
    "process_flow",
    "stat_impact",
    "pointers_grid",
  ];

  const modulesWithQuizzes = detail.modules.filter((m) =>
    m.lessons.some((l) => (l.quiz?.questions?.length ?? 0) > 0),
  ).length;
  const perModuleWeight = modulesWithQuizzes > 0 ? Math.round(40 / modulesWithQuizzes) : 0;

  detail.modules.forEach((mod, mi) => {
    const lessonStageNumber = nextStageNum++;
    const modSlides: CourseSlideV2[] = mod.lessons.flatMap((les, li) => {
      const rawSlides =
        les.content.slides.length > 0
          ? les.content.slides
          : [
              {
                id: `${les.id}-auto`,
                heading: les.title,
                bullets: [les.audioScript.slice(0, 120) || mod.summary || les.title],
                takeaway: mod.summary || les.title,
              },
            ];
      return rawSlides.map((sl, si) =>
        lessonSlideToV2(
          sl,
          les,
          si,
          `MODULE ${mi + 1} • ${mod.title.slice(0, 34).toUpperCase()}`,
          moduleTemplates[(mi + li + si) % moduleTemplates.length],
          THEMES[(mi + li + si) % THEMES.length],
          resolveMediaUrl,
        ),
      );
    });

    stages.push({
      stageNumber: lessonStageNumber,
      moduleNumber: mi + 1,
      moduleTitle: mod.title,
      title: mod.title,
      shortTitle: mod.title.slice(0, 26),
      slides: modSlides,
    });

    const seenPrompts = new Set<string>();
    const modQuestions: LearnStudioQuestion[] = [];
    for (const les of mod.lessons) {
      for (const q of les.quiz?.questions ?? []) {
        // A learner does not receive formal answer keys. Never substitute A
        // and pretend to grade locally; use the server assessment available in Study.
        if(typeof q.correctIndex!=="number")continue;
        const key = q.prompt.trim().toLowerCase();
        if (!seenPrompts.has(key)) {
          seenPrompts.add(key);
          modQuestions.push(q);
        }
      }
    }

    if (modQuestions.length > 0) {
      const checkStageNumber = nextStageNum++;
      const mappedQs = mapQuestionsToStageQuiz(
        modQuestions.slice(0, 4),
        lessonStageNumber,
        mod.title,
      );
      stages.push({
        stageNumber: checkStageNumber,
        moduleNumber: mi + 1,
        moduleTitle: mod.title,
        title: `${mod.title} — Check`,
        shortTitle: `M${mi + 1} Check`,
        assessmentWeight: perModuleWeight,
        slides: [
          {
            id: `${detail.id}-m${mi + 1}-check`,
            template: "scenario_quiz",
            theme: THEMES[mi % THEMES.length],
            tag: `MODULE ${mi + 1} CHECK`,
            title: `Check: ${mod.title}`,
            subtitle: `Test your grasp of ${mod.title} before moving on.`,
            quiz: mappedQs,
            audioScript: `Let's test what you just covered in ${mod.title}.`,
            captions: [
              {
                id: `m${mi + 1}-c1`,
                text: `Check your understanding of ${mod.title}.`,
                highlightIndex: null,
                estSeconds: 4,
              },
            ],
          },
        ],
      });
    }
  });

  const finalQuestions = (detail.finalExam?.questions ?? []).filter(q=>typeof q.correctIndex==="number");
  if (finalQuestions.length > 0) {
    const finalStageNum = nextStageNum++;
    stages.push({
      stageNumber: finalStageNum,
      moduleNumber: detail.modules.length + 1,
      moduleTitle: "Mastery",
      title: "Final Mastery Assessment",
      shortTitle: "Final Exam",
      assessmentWeight: 60,
      hardFloorPercent: 40,
      slides: [
        {
          id: `${detail.id}-final-exam`,
          template: "scenario_quiz",
          theme: "rose",
          tag: "FINAL ASSESSMENT",
          title: `${detail.title} — Final Assessment`,
          subtitle: "Apply everything you've learned across all modules.",
          quiz: mapQuestionsToStageQuiz(finalQuestions, 2, detail.modules[0]?.title || "Module 1"),
          audioScript: `Time to put it all together in the final assessment for ${detail.title}.`,
          captions: [
            {
              id: "final-c1",
              text: "Work through each scenario to complete your assessment.",
              highlightIndex: null,
              estSeconds: 5,
            },
          ],
        },
      ],
    });
  }

  const parsedSources = extractSourcesFromNotes(allLessons);
  const keyTakeaways: SlideItem[] = detail.modules.slice(0, 4).map((m, idx) => ({
    id: `takeaway-${idx}`,
    badge: `0${idx + 1}`,
    title: m.title.slice(0, 56),
    subtitle: (m.summary || m.lessons[0]?.content.slides[0]?.takeaway || "").slice(0, 110),
    icon: resolveIconFromKeywords(m.title),
  }));

  const hasFinalExam = finalQuestions.length > 0;
  const certEligible =
    detail.certificateEligible ??
    (detail.monetizationType !== "free" || detail.canClaimCertificate);
  const outroScript = hasFinalExam
    ? certEligible
      ? `Congratulations on reaching the end of ${detail.title}! You have completed all ${detail.modules.length} ${detail.modules.length === 1 ? "module" : "modules"} and ${allLessons.length} ${allLessons.length === 1 ? "lesson" : "lessons"}. Review your key takeaways and sources below. When you are ready, tap Take Exam to complete your final assessment and earn your certificate.`
      : `Congratulations on reaching the end of ${detail.title}! You have completed all ${detail.modules.length} ${detail.modules.length === 1 ? "module" : "modules"} and ${allLessons.length} ${allLessons.length === 1 ? "lesson" : "lessons"}. Review your key takeaways and sources below. When you are ready, tap Final Check to test what you learned.`
    : `Congratulations on completing ${detail.title}! You have worked through all ${detail.modules.length} ${detail.modules.length === 1 ? "module" : "modules"} and ${allLessons.length} ${allLessons.length === 1 ? "lesson" : "lessons"}. Review your key takeaways and sources below, and revisit anytime you need a refresher.`;

  stages.push({
    stageNumber: nextStageNum++,
    moduleNumber: detail.modules.length + 1,
    moduleTitle: "Summary",
    title: "Key Takeaways & Sources",
    shortTitle: "Sources",
    slides: [
      {
        id: `${detail.id}-summary`,
        template: "cheat_sheet",
        theme: "daylight",
        tag: "KEY TAKEAWAYS & SOURCES",
        title: "Summary & Further Reading",
        subtitle: detail.safetyDisclaimer || `Core takeaways from ${detail.title}.`,
        items: keyTakeaways,
        sources:
          parsedSources.length > 0
            ? parsedSources
            : [
                {
                  title: detail.title,
                  org: detail.creatorName || "Peebee Learn",
                  note: `Generated via ${detail.llmProviderUsed || "Peebee Learning AI"}.`,
                },
              ],
        audioScript: outroScript,
        captions: splitCaptions(outroScript, keyTakeaways.length),
      },
    ],
  });

  return {
    id: detail.id,
    draftRevision:detail.currentRevision,
    title: detail.title,
    subtitle: detail.description || detail.promptTopic,
    depth: depthLabel,
    preset: "mobile_default",
    gradingPolicy: DEFAULT_GRADING_POLICY,
    domain: detail.category || "General",
    stages,
    narration: detail.narration,
  };
}

export function buildCoursePatchFromStageData(
  detail: LearnStudioCourseDetail,
  stageData: CourseData,
): UpdateLearnCourseInput {
  return {
    expectedRevision:stageData.draftRevision??detail.currentRevision,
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
