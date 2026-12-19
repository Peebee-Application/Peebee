import {
  COURSE_DEPTH_SCALING,
  DEFAULT_GRADING_POLICY,
  STANDARD_COURSE_SKELETON,
  type CourseDepth,
  type CoursePreset,
  type GenerationStage,
} from "@peebee/shared";
import { db, executeBatch, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { createLearnAiSuite } from "./ai/index.js";
import { findFastTileImage } from "./ai/image-provider.js";
import {
  depthModuleCount,
  inferSafetyDisclaimer,
  toSpokenNarration,
  type GeneratedCoursePayload,
} from "./ai/curriculum-fallback.js";
import { generatedCourseSchema } from "./ai/text-provider.js";
import { ensureLearnUser, oneRow } from "./service.js";

export type GenerationJobInput = {
  jobId: string;
  courseId: string;
  userId: string;
  generationProfile?: "explorer" | "professional";
  topic: string;
  audience: string;
  learningGoal?: string;
  misconceptions?: string;
  priorKnowledge?: string;
  teachingApproach?: string;
  sources?: string[];
  examples?: string[];
  language: string;
  depth: CourseDepth;
  preset?: CoursePreset;
  category?: string;
  difficulty?: string;
  includeImages: boolean;
  includeAudio: boolean;
  includeVideo: boolean;
  useVoiceClone: boolean;
  audioBytes?: Uint8Array;
  audioMimeType?: string;
};

type StageLogEntry = { stage: string; label: string; provider?: string; at: string };

async function updateJobProgress(
  jobId: string,
  stage: GenerationStage,
  progressPct: number,
  status: "queued" | "running" | "completed" | "failed",
  stageLog: StageLogEntry[],
  providers: Record<string, string>,
  errorMessage: string | null = null,
) {
  await db.execute({
    sql: `UPDATE learn_generation_jobs
          SET stage = ?, progress_pct = ?, status = ?, stage_log_json = ?, providers_json = ?, error_message = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      stage,
      progressPct,
      status,
      JSON.stringify(stageLog),
      JSON.stringify(providers),
      errorMessage,
      jobId,
    ],
  });
}

export async function runCourseGenerationJob(input: GenerationJobInput): Promise<void> {
  const stageLog: StageLogEntry[] = [];
  const providers: Record<string, string> = {};
  const logStage = (stage: GenerationStage, label: string, provider?: string) => {
    stageLog.push({ stage, label, ...(provider ? { provider } : {}), at: new Date().toISOString() });
  };

  try {
    const ai = await createLearnAiSuite(input.courseId);
    const learnUser = await ensureLearnUser(input.userId);
    let effectiveTopic = input.topic.trim();

    // Stage 0 (Optional): Audio-to-Topic Transcription
    if (input.audioBytes && input.audioBytes.byteLength > 0) {
      logStage("transcribe", "Transcribing spoken topic recording", ai.config.sttProvider);
      await updateJobProgress(input.jobId, "transcribe", 10, "running", stageLog, providers);
      const stt = await ai.stt.transcribeAudio(input.audioBytes.slice().buffer, input.language);
      providers.stt = stt.providerUsed;
      if (stt.text) {
        effectiveTopic = effectiveTopic
          ? `${effectiveTopic} (${stt.text})`
          : stt.text;
      }
    }

    // Stage 1: Topic Research & Syllabus
    logStage("research", "Researching topic and learner brief", ai.config.outlineProvider);
    await updateJobProgress(input.jobId, "research", 20, "running", stageLog, providers);

    logStage("outline", "Designing subject-native syllabus & modules", ai.config.lessonProvider);
    await updateJobProgress(input.jobId, "outline", 35, "running", stageLog, providers);

    const profile = input.generationProfile ?? "explorer";
    const paceLabel =
      profile === "explorer"
        ? input.depth === "short"
          ? "Concise free exploration (~10-15 min, adaptable modules, no forced opening poll or final exam)"
          : "Accurate beginner-friendly exploration (~20-30 min, adaptable to the topic, optional basic checks)"
        : input.depth === "short"
          ? "Focused outcome-driven professional course (~25 min, worked examples & practical task)"
          : input.depth === "deep"
            ? "Deep mastery professional course (90 min+, worked steps, common mistakes, practice & capstone)"
            : "Standard professional course (~45-60 min, concrete outcome, worked examples & practical task)";

    const promptEnvelope = JSON.stringify({
      generationProfile: profile,
      topic: effectiveTopic,
      audience: input.audience,
      learningGoal: input.learningGoal || "",
      misconceptions: input.misconceptions || "",
      priorKnowledge: input.priorKnowledge || "",
      teachingApproach: input.teachingApproach || "",
      sources: input.sources || [],
      examples: input.examples || [],
      language: input.language,
      depth: input.depth,
      paceLabel,
      maxModules:
        profile === "explorer"
          ? Math.min(3, Math.max(2, depthModuleCount(input.depth, ai.config.maxModules)))
          : Math.min(5, Math.max(3, depthModuleCount(input.depth, ai.config.maxModules))),
      profileDirectives:
        profile === "explorer"
          ? "Free Customer Explorer: keep concise, accurate, beginner-friendly, adaptable to the topic; no mandatory opening poll, final exam, or stock overview cards; optional basic single-answer MCQs."
          : "Professional Course: design for a concrete learner outcome with subject-specific worked examples, common mistakes, meaningful practice, assessments, and evidence of reaching the outcome. Never invent citations, credentials, original data, or promises of personal feedback.",
    });

    const rawCourse = await ai.text.generateCourseText<GeneratedCoursePayload>(
      promptEnvelope,
      generatedCourseSchema,
    );
    const parsedCourse = generatedCourseSchema.parse(rawCourse);
    providers.text = ai.config.lessonProvider;
    providers.outline = ai.config.outlineProvider;
    providers.quiz = ai.config.quizProvider;

    const safetyDisclaimer = inferSafetyDisclaimer(effectiveTopic, parsedCourse.safetyDisclaimer);

    // Stage 2: Lesson Content, Cover, Illustrations & Optional Video (parallel & time-bounded)
    logStage("slides", "Creating slides, study notes, polls, and visual diagrams", ai.config.imageProvider);
    await updateJobProgress(input.jobId, "slides", 58, "running", stageLog, providers);

    const preparedModules = parsedCourse.modules.map((mod, mi) => {
      const modId = newId("lmod");
      const preparedLessons = mod.lessons.map((les, li) => {
        const lessonId = newId("lles");
        const audioScript = toSpokenNarration(les.audioScript);
        return {
          id: lessonId,
          moduleId: modId,
          orderIndex: li,
          title: les.title,
          lessonType: les.lessonType,
          estimatedMinutes: les.estimatedMinutes,
          rawContent: {
            slides: les.slides.map((sl, si) => ({
              ...sl,
              id: sl.id || `${lessonId}-sl-${si}`,
            })),
            studyNotes: les.studyNotes,
            poll: les.poll,
          },
          contentJson: JSON.stringify({
            slides: les.slides,
            studyNotes: les.studyNotes,
            poll: les.poll,
          }),
          audioScript,
          audioUrl: null as string | null,
          audioProvider: null as string | null,
          transcriptText: audioScript,
          transcriptProvider: providers.text,
          mediaUrl: null as string | null,
          mediaProvider: null as string | null,
          videoUrl: null as string | null,
          videoProvider: "disabled" as string | null,
          visualPrompt: les.visualPrompt,
          videoPrompt: les.videoPrompt,
          questions: les.questions,
        };
      });
      return {
        id: modId,
        orderIndex: mi,
        title: mod.title,
        summary: mod.summary,
        lessons: preparedLessons,
      };
    });

    let coverImageUrl: string | null = null;
    let coverProvider: string | null = null;
    const mediaTasks: Array<Promise<void>> = [];

    if (input.includeImages && ai.config.imageProvider !== "disabled") {
      mediaTasks.push(
        ai.image
          .generateImage(parsedCourse.title, { courseId: input.courseId, label: effectiveTopic })
          .then((cover) => {
            coverImageUrl = cover.url || null;
            coverProvider = cover.providerUsed;
            providers.image = cover.providerUsed;
          })
          .catch(() => {
            coverImageUrl = null;
          }),
      );

      // Source/generate a realistic photo or illustration for EVERY lesson (up to 10 parallel tasks)
      let lessonImagesScheduled = 0;
      for (const mod of preparedModules) {
        for (const lesson of mod.lessons) {
          if (lessonImagesScheduled >= 10) break;
          lessonImagesScheduled += 1;
          const imgPrompt =
            lesson.visualPrompt ||
            `${lesson.title} ${parsedCourse.title}`;
          mediaTasks.push(
            ai.image
              .generateImage(imgPrompt, {
                courseId: input.courseId,
                label: `${lesson.title} ${effectiveTopic}`,
              })
              .then((img) => {
                lesson.mediaUrl = img.url || null;
                lesson.mediaProvider = img.providerUsed;
                if (img.url) providers.image = img.providerUsed;
              })
              .catch(() => {
                lesson.mediaUrl = null;
              }),
          );

          // Source a distinct illustrative thumbnail for each information card/tile on the lesson's slides
          mediaTasks.push(
            (async () => {
              const usedUrls = new Set<string>();
              for (const slide of lesson.rawContent.slides) {
                const bullets = slide.bullets ?? [];
                if (bullets.length === 0) continue;
                const existingItems = slide.items && slide.items.length > 0 ? slide.items : null;
                const baseItems = existingItems
                  ? existingItems.map((it, bi) => ({
                      ...it,
                      id: it.id || `${slide.id}-item-${bi}`,
                    }))
                  : bullets.slice(0, 4).map((b, bi) => {
                      const parts = b.split(/[:—]\s+/);
                      const title = (parts[0] || b).trim().slice(0, 68);
                      const subtitle = parts.length > 1 ? parts.slice(1).join(" — ").trim() : undefined;
                      return {
                        id: `${slide.id}-item-${bi}`,
                        badge: `0${bi + 1}`,
                        title,
                        subtitle,
                      };
                    });

                for (const item of baseItems) {
                  const query = `${item.title} ${item.subtitle || ""}`.trim();
                  const thumb = await findFastTileImage(query, `${lesson.title} ${effectiveTopic}`, usedUrls).catch(
                    () => null,
                  );
                  if (thumb) {
                    usedUrls.add(thumb);
                    (item as { imageUrl?: string }).imageUrl = thumb;
                  }
                }
                (slide as { items?: typeof baseItems }).items = baseItems;
              }
              lesson.contentJson = JSON.stringify(lesson.rawContent);
            })(),
          );
        }
      }
    }

    if (input.includeVideo && ai.config.videoProvider !== "disabled") {
      const leadLesson = preparedModules[0]?.lessons[0];
      if (leadLesson) {
        mediaTasks.push(
          ai.video
            .generateVideo(leadLesson.videoPrompt || `Short visual explainer: ${leadLesson.title}`)
            .then((vid) => {
              leadLesson.videoUrl = vid.url;
              leadLesson.videoProvider = vid.providerUsed;
              providers.video = vid.providerUsed;
            })
            .catch(() => {
              leadLesson.videoUrl = null;
              leadLesson.videoProvider = "animated-slide-fallback";
            }),
        );
      }
    }

    if (mediaTasks.length > 0) {
      await Promise.allSettled(mediaTasks);
    }

    // Guarantee the course card thumbnail uses the first image created by the course
    if (!coverImageUrl) {
      for (const mod of preparedModules) {
        for (const les of mod.lessons) {
          if (les.mediaUrl) {
            coverImageUrl = les.mediaUrl;
            coverProvider = les.mediaProvider;
            break;
          }
          for (const sl of les.rawContent.slides) {
            const tileImg = (sl.items as Array<{ imageUrl?: string }> | undefined)?.find((it) => it.imageUrl)?.imageUrl;
            if (tileImg) {
              coverImageUrl = tileImg;
              coverProvider = "tile-photo";
              break;
            }
          }
          if (coverImageUrl) break;
        }
        if (coverImageUrl) break;
      }
    }

    // Stage 3: 4-Tier Audio Narration Rendering (time-bounded so course creation stays fast)
    if (input.includeAudio) {
      logStage("audio", "Rendering spoken lesson narration via 4-tier TTS pipeline", ai.config.ttsPrimary);
      await updateJobProgress(input.jobId, "audio", 78, "running", stageLog, providers);

      const voiceId =
        input.useVoiceClone && learnUser.voiceSampleUrl
          ? learnUser.voiceSampleUrl
          : undefined;

      const ttsDeadline = Date.now() + 6_000;
      let browserFallbackShortCircuit = false;
      for (const mod of preparedModules) {
        for (const les of mod.lessons) {
          if (browserFallbackShortCircuit || Date.now() > ttsDeadline) {
            les.audioUrl = null;
            les.audioProvider = "web-speech";
            continue;
          }
          try {
            const ttsRes = await ai.tts.synthesizeSpeech(
              les.audioScript,
              input.language,
              voiceId,
            );
            les.audioUrl = ttsRes.audioUrl;
            les.audioProvider = ttsRes.providerUsed;
            providers.tts = ttsRes.providerUsed;
            if (ttsRes.fallbackToBrowser) {
              browserFallbackShortCircuit = true;
            }
          } catch {
            les.audioUrl = null;
            les.audioProvider = "web-speech";
            providers.tts = "web-speech";
            browserFallbackShortCircuit = true;
          }
        }
      }
    }

    // Stage 4: Quizzes & Final Comprehensive Exam
    logStage("quizzes", "Building lesson mastery quizzes", ai.config.textProvider);
    await updateJobProgress(input.jobId, "quizzes", 90, "running", stageLog, providers);

    logStage("exam", "Building final comprehensive exam", ai.config.textProvider);
    await updateJobProgress(input.jobId, "exam", 96, "running", stageLog, providers);

    const statements: DbStatement[] = [
      {
        sql: `UPDATE learn_courses
              SET title = ?, description = ?, prompt_topic = ?, category = ?, difficulty = ?,
                  cover_image_url = ?, cover_provider = ?, safety_disclaimer = ?,
                  status = 'ready', platform_fee_pct = ?, llm_provider_used = ?, updated_at = datetime('now')
              WHERE id = ?`,
        args: [
          parsedCourse.title,
          parsedCourse.description,
          effectiveTopic,
          input.category?.trim() || parsedCourse.category,
          input.difficulty?.trim() || parsedCourse.difficulty,
          coverImageUrl,
          coverProvider,
          safetyDisclaimer,
          ai.config.platformFeePct,
          providers.text || ai.config.textProvider,
          input.courseId,
        ],
      },
      // Clear any prior outline if regenerating
      { sql: "DELETE FROM learn_modules WHERE course_id = ?", args: [input.courseId] },
      { sql: "DELETE FROM learn_assessments WHERE course_id = ?", args: [input.courseId] },
    ];

    for (const mod of preparedModules) {
      statements.push({
        sql: "INSERT INTO learn_modules (id, course_id, title, summary, order_index) VALUES (?, ?, ?, ?, ?)",
        args: [mod.id, input.courseId, mod.title, mod.summary, mod.orderIndex],
      });

      for (const les of mod.lessons) {
        statements.push({
          sql: `INSERT INTO learn_lessons
                (id, module_id, course_id, title, order_index, lesson_type, content_json, audio_script, audio_url, audio_provider, transcript_text, transcript_provider, media_url, media_provider, video_url, video_provider, estimated_minutes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            les.id,
            les.moduleId,
            input.courseId,
            les.title,
            les.orderIndex,
            les.lessonType,
            les.contentJson,
            les.audioScript,
            les.audioUrl,
            les.audioProvider,
            les.transcriptText,
            les.transcriptProvider,
            les.mediaUrl,
            les.mediaProvider,
            les.videoUrl,
            les.videoProvider,
            les.estimatedMinutes,
          ],
        });

        const quizId = newId("lass");
        statements.push({
          sql: "INSERT INTO learn_assessments (id, course_id, lesson_id, type, title, time_limit_minutes, pass_score_pct) VALUES (?, ?, ?, 'lesson_quiz', ?, 0, ?)",
          args: [quizId, input.courseId, les.id, `${les.title} Quiz`, ai.config.passScorePct],
        });

        les.questions.forEach((q, qi) => {
          statements.push({
            sql: "INSERT INTO learn_questions (id, assessment_id, topic_tag, prompt, options_json, correct_index, explanation, order_index) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            args: [
              newId("lq"),
              quizId,
              q.topicTag,
              q.prompt,
              JSON.stringify(q.options),
              q.correctIndex,
              q.explanation,
              qi,
            ],
          });
        });
      }
    }

    const finalExamId = newId("lass");
    statements.push({
      sql: "INSERT INTO learn_assessments (id, course_id, lesson_id, type, title, time_limit_minutes, pass_score_pct) VALUES (?, ?, NULL, 'final_exam', ?, 25, ?)",
      args: [finalExamId, input.courseId, `${parsedCourse.title} — Final Exam`, ai.config.passScorePct],
    });

    parsedCourse.finalExam.forEach((q, qi) => {
      statements.push({
        sql: "INSERT INTO learn_questions (id, assessment_id, topic_tag, prompt, options_json, correct_index, explanation, order_index) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        args: [
          newId("lq"),
          finalExamId,
          q.topicTag,
          q.prompt,
          JSON.stringify(q.options),
          q.correctIndex,
          q.explanation,
          qi,
        ],
      });
    });

    // Creator automatically holds full preview/study enrollment
    statements.push({
      sql: `INSERT OR IGNORE INTO learn_enrollments (id, user_id, course_id, progress_pct, has_paid_course, has_paid_certificate)
            VALUES (?, ?, ?, 0, 1, 1)`,
      args: [newId("lenr"), input.userId, input.courseId],
    });

    await executeBatch(statements);

    logStage("ready", "Course is ready to preview, study, and publish", providers.text);
    await updateJobProgress(input.jobId, "ready", 100, "completed", stageLog, providers, null);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Course generation failed.";
    await db
      .execute({
        sql: "UPDATE learn_courses SET status = 'failed', updated_at = datetime('now') WHERE id = ?",
        args: [input.courseId],
      })
      .catch(() => undefined);
    logStage("failed", message);
    await updateJobProgress(input.jobId, "failed", 100, "failed", stageLog, providers, message).catch(
      () => undefined,
    );
  }
}

export async function waitForCourseGeneration(_courseId: string): Promise<void> {
  // Helper left for clarity if future queues are attached.
}

export async function lookupCourseRow(courseId: string) {
  return oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
}
