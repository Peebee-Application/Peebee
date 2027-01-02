import {
  type CourseDepth,
  type CoursePreset,
  type GenerationStage,
  type ImageMode,
  type MediaAttribution,
} from "@peebee/shared";
import { db, executeBatch, requireChangedRow,type DbStatement } from "../db/client.js";
import {GENERATION_CANCELLED,GENERATION_RETRY_MESSAGE,generationPayload} from "./generation-lifecycle.js";
import { newId } from "../lib/ids.js";
import { hasColumn } from "../lib/schema.js";
import { createLearnAiSuite } from "./ai/index.js";
import { findFastTileImage,SwappableImageProvider } from "./ai/image-provider.js";
import {matchReviewedQuickPack,matchReviewedPhysicsPreview} from "@peebee/shared/reviewed-quick-packs";
import {getOption} from "../lib/option-settings.js";
import {
  depthModuleCount,
  inferSafetyDisclaimer,
  toSpokenNarration,
  type GeneratedCoursePayload,
} from "./ai/curriculum-fallback.js";
import { generatedCourseSchema } from "./ai/text-provider.js";
import {
  acquireNarrationJobLease,
  hasNarrationSchema,
  releaseNarrationJobLease,
  renderCourseNarration,
  syncCourseNarrationSummary,
} from "./narration.js";
import { ensureLearnUser, oneRow } from "./service.js";

export type GenerationJobInput = {
  jobId: string;
  runNonce?:string;
  durableQueue?:boolean;
  courseId: string;
  userId: string;
  generationProfile?: "explorer" | "professional";
  learnerMode?: "quick" | "deep_trial" | "deep_paid";
  curriculum?: string;
  studyTime?: string;
  requireCompleteNarration?: boolean;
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
  imageMode?: ImageMode;
  imageProvider?: string;
  imageModel?: string;
  isPaidUser?: boolean;
  includeAudio: boolean;
  includeVideo: boolean;
  useVoiceClone: boolean;
  voiceId?: string;
  audioBytes?: Uint8Array;
  audioMimeType?: string;
};

type StageLogEntry = { stage: string; label: string; provider?: string; at: string };

async function updateJobProgress(
  input:Pick<GenerationJobInput,"jobId"|"runNonce">,
  stage: GenerationStage,
  progressPct: number,
  status: "queued" | "running" | "completed" | "failed",
  stageLog: StageLogEntry[],
  providers: Record<string, string>,
  errorMessage: string | null = null,
) {
  const result=await db.execute({
    sql: `UPDATE learn_generation_jobs
          SET stage = ?, progress_pct = ?, status = ?, stage_log_json = ?, providers_json = ?, error_message = ?, updated_at = datetime('now')
          WHERE id = ? AND COALESCE(error_message,'')<>?
          ${input.runNonce?"AND json_extract(job_payload_json, '$.runNonce')=?":""}`,
    args: [
      stage,
      progressPct,
      status,
      JSON.stringify(stageLog),
      JSON.stringify(providers),
      errorMessage,
      input.jobId,GENERATION_CANCELLED,...(input.runNonce?[input.runNonce]:[]),
    ],
  });
  if((result.rowsAffected??0)!==1)throw new Error("generation_not_current");
}
async function generationStillCurrent(input:Pick<GenerationJobInput,"jobId"|"runNonce">){
  try{
    const row=await oneRow("SELECT * FROM learn_generation_jobs WHERE id=?",[input.jobId]);
    return !!row&&row.error_message!==GENERATION_CANCELLED&&(!input.runNonce||generationPayload(row).runNonce===input.runNonce);
  }catch{return false;}
}

export async function runCourseGenerationJob(input: GenerationJobInput): Promise<void> {
  const stageLog: StageLogEntry[] = [];
  const providers: Record<string, string> = {};
  let readTextMetrics: (()=>import("./ai/text-usage.js").TextMetric[])|undefined;
  function captureTextMetrics(){
    const metrics=readTextMetrics?.().slice(0,24)??[];
    if(!metrics.length)return;
    providers.textMetrics=JSON.stringify(metrics);
    for(const [task,key] of [["outline","outline"],["lesson","text"],["quiz","quiz"]] as const){
      const routes=[...new Set(metrics.filter(m=>m.task===task&&m.outcome==="completed").map(m=>m.route))];
      if(routes.length)providers[key]=routes.length===1?routes[0]:"multiple-text-routes";else if(metrics.some(m=>m.task===task))providers[key]=task==="quiz"?"local-backup-or-incomplete":"not-completed";
    }
  }
  const logStage = (stage: GenerationStage, label: string, provider?: string) => {
    stageLog.push({ stage, label, ...(provider ? { provider } : {}), at: new Date().toISOString() });
  };

  const leaseAcquired = await acquireNarrationJobLease(input.jobId,input.runNonce,input.durableQueue);
  if (!leaseAcquired) {
    return;
  }

  try {
    const [ai, schema] = await Promise.all([
      createLearnAiSuite(input.courseId),
      hasNarrationSchema(),
    ]);
    readTextMetrics=()=>ai.text.getTextMetrics();
    await ensureLearnUser(input.userId);
    let effectiveTopic = input.topic.trim();

    // Stage 0 (Optional): Audio-to-Topic Transcription
    if (input.audioBytes && input.audioBytes.byteLength > 0) {
      logStage("transcribe", "Transcribing spoken topic recording", ai.config.sttProvider);
      await updateJobProgress(input, "transcribe", 10, "running", stageLog, providers);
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
    await updateJobProgress(input, "research", 18, "running", stageLog, providers);

    logStage("outline", "Designing subject-native syllabus & modules", ai.config.lessonProvider);
    await updateJobProgress(input, "outline", 32, "running", stageLog, providers);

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
      learnerMode: input.learnerMode,
      curriculum: input.curriculum || "",
      studyTime: input.studyTime || "",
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
          ? Math.min(input.learnerMode === "deep_paid" ? ai.config.maxModules : 3, Math.max(2, depthModuleCount(input.depth, ai.config.maxModules)))
          : Math.min(5, Math.max(3, depthModuleCount(input.depth, ai.config.maxModules))),
      profileDirectives:
        input.learnerMode === "deep_paid"
          ? "Paid Deep Learn: comprehensive individualized course, clear objectives, sequenced modules, worked examples, varied formative practice and useful corrective feedback based on the learner brief. Never invent official curriculum alignment."
          : input.learnerMode === "deep_trial"
          ? "Personalized Deep Learn preview: show a coherent study path, address prior knowledge and study goal, provide substantive examples, activities, assessment and feedback, and label unverified curriculum alignment."
          : profile === "explorer"
          ? "Free Customer Explorer: keep concise, accurate, beginner-friendly, adaptable to the topic; no mandatory opening poll, final exam, or stock overview cards; optional basic single-answer MCQs."
          : "Professional Course: design for a concrete learner outcome with subject-specific worked examples, common mistakes, meaningful practice, assessments, and evidence of reaching the outcome. Never invent citations, credentials, original data, or promises of personal feedback.",
    });

    const reviewed=profile==="explorer"&&!input.audioBytes&&await getOption<boolean>("learn_studio_reviewed_quick_packs_enabled")
      ? input.learnerMode==="quick"&&!input.curriculum
        ? matchReviewedQuickPack(effectiveTopic,input.language,input.courseId)
        : input.learnerMode==="deep_trial"
          ? matchReviewedPhysicsPreview({topic:effectiveTopic,language:input.language,curriculum:input.curriculum,priorKnowledge:input.priorKnowledge,studyTime:input.studyTime})
          : null
      : null;
    const rawCourse = reviewed??await ai.text.generateCourseText<GeneratedCoursePayload>(promptEnvelope,generatedCourseSchema);
    if(reviewed)logStage("outline","Reusing reviewed learning material: "+reviewed.version,"reviewed-pack");
    const parsedCourse = generatedCourseSchema.parse(rawCourse);
    providers.text = reviewed?"reviewed-pack":ai.config.lessonProvider;
    providers.outline = reviewed?"reviewed-pack":ai.config.outlineProvider;
    providers.quiz = reviewed?"reviewed-pack":ai.config.quizProvider;
    captureTextMetrics();
    const imageProvider=reviewed?new SwappableImageProvider("wikimedia-only"):ai.image;

    const safetyDisclaimer = inferSafetyDisclaimer(effectiveTopic, parsedCourse.safetyDisclaimer);

    // Stage 2: Lesson Content, Full Narration Scripts, Cover, Illustrations & Optional Video
    logStage("slides", "Creating slides, study notes, narration scripts, and visuals", ai.config.imageProvider);
    await updateJobProgress(input, "slides", 48, "running", stageLog, providers);

    const preparedModules = parsedCourse.modules.map((mod, mi) => {
      const modId = newId("lmod");
      const preparedLessons = mod.lessons.map((les, li) => {
        const lessonId = newId("lles");
        const audioScript = toSpokenNarration(les.audioScript);
        const narrationRequired = Boolean(input.includeAudio && audioScript.trim().length > 0);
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
            imageSources: [] as import("@peebee/shared").LearnImageSource[],
          },
          contentJson: JSON.stringify({
            slides: les.slides,
            studyNotes: les.studyNotes,
            poll: les.poll,
          }),
          audioScript,
          narrationRequired,
          audioUrl: null as string | null,
          audioProvider: null as string | null,
          transcriptText: audioScript,
          transcriptProvider: providers.text,
          mediaUrl: null as string | null,
          mediaProvider: null as string | null,
          mediaAttribution: null as MediaAttribution | null,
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
    let coverSource: import("@peebee/shared").LearnImageSource | undefined;
    let coverAttribution: MediaAttribution | null = null;
    const mediaTasks: Array<Promise<void>> = [];

    if (input.includeImages && ai.config.imageProvider !== "disabled") {
      mediaTasks.push(
        imageProvider
          .generateImage(parsedCourse.title, {
            courseId: input.courseId,
            label: effectiveTopic,
            mode: input.imageMode,
            providerId: input.imageProvider,
            model: input.imageModel,
            isPaidUser: input.isPaidUser,
            userId: input.userId,
          })
          .then((cover) => {
            coverImageUrl = cover.url || null;
            coverProvider = cover.providerUsed;
            coverSource = cover.source;
            coverAttribution = cover.attribution ?? null;
            providers.image = cover.providerUsed;
          })
          .catch(() => {
            coverImageUrl = null;
          }),
      );

      let lessonImagesScheduled = 0;
      for (const mod of preparedModules) {
        for (const lesson of mod.lessons) {
          if (lessonImagesScheduled >= 10) break;
          lessonImagesScheduled += 1;
          const imgPrompt =
            lesson.visualPrompt ||
            `${lesson.title} ${parsedCourse.title}`;
          mediaTasks.push(
            imageProvider
              .generateImage(imgPrompt, {
                courseId: input.courseId,
                label: `${lesson.title} ${effectiveTopic}`,
                mode: input.imageMode,
                providerId: input.imageProvider,
                model: input.imageModel,
                isPaidUser: input.isPaidUser,
                userId: input.userId,
              })
              .then((img) => {
                lesson.mediaUrl = img.url || null;
                lesson.mediaProvider = img.providerUsed;
                lesson.mediaAttribution = img.attribution ?? null;
                if (img.source) lesson.rawContent.imageSources.push(img.source);
                if (img.url) providers.image = img.providerUsed;
              })
              .catch(() => {
                lesson.mediaUrl = null;
              }),
          );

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
                    usedUrls.add(thumb.url);
                    Object.assign(item, { imageUrl: thumb.url, imageSource: thumb });
                    lesson.rawContent.imageSources.push(thumb);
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
      // External generated video currently has no verified private storage or
      // entitlement-aware delivery. Use the existing animated lesson renderer.
      providers.video="private-video-not-ready";
      logStage("slides","Generated video unavailable; using the interactive lesson","private-video-not-ready");
    }

    if (mediaTasks.length > 0) {
      await Promise.allSettled(mediaTasks);
    }

    if (coverSource && preparedModules[0]?.lessons[0]) preparedModules[0].lessons[0].rawContent.imageSources.push(coverSource);
    for (const mod of preparedModules) for (const les of mod.lessons) {
      const sources = [...new Map(les.rawContent.imageSources.map(source => [source.id, source])).values()];
      if (sources.length) {
        les.rawContent.imageSources = sources;
        les.rawContent.studyNotes += "\n\nImage references:\n" + sources.map(source => `• ${source.attribution} — ${source.licenseUrl}`).join("\n");
      }
      les.contentJson = JSON.stringify(les.rawContent);
    }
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

    // Save curriculum, full narration scripts, quizzes & exam to D1 BEFORE narration rendering
    // so: (a) when Admin switch is OFF, the course is openable immediately while narration finishes;
    // (b) when Admin switch is ON or server restarts, completed lessons are preserved durably.
    logStage("quizzes", "Saving lessons, narration scripts, quizzes, and final exam", providers.text);
    await updateJobProgress(input, "quizzes", 56, "running", stageLog, providers);

    const totalNarratedLessons = preparedModules.reduce(
      (sum, mod) => sum + mod.lessons.filter((l) => l.narrationRequired).length,
      0,
    );
    const existingCourse = await oneRow(
      schema.courseCols
        ? "SELECT require_complete_narration, narration_revision FROM learn_courses WHERE id = ? LIMIT 1"
        : "SELECT id FROM learn_courses WHERE id = ? LIMIT 1",
      [input.courseId],
    );
    const requireCompleteNarration =
      input.requireCompleteNarration !== undefined
        ? input.requireCompleteNarration
        : schema.courseCols && existingCourse?.require_complete_narration !== null && existingCourse?.require_complete_narration !== undefined
          ? Number(existingCourse.require_complete_narration) === 1
          : true;
    const narrationRevision = schema.courseCols
      ? Math.max(1, Number(existingCourse?.narration_revision ?? 1))
      : 1;

    // If narration is required AND Admin switch is ON, keep course status 'generating' until all narration finishes.
    // If Admin switch is OFF (or no lessons require narration), mark course 'ready' immediately so text can open!
    const postContentStatus =
      totalNarratedLessons > 0 && requireCompleteNarration ? "generating" : "ready";
    const initialNarrationStatus = totalNarratedLessons > 0 ? "rendering" : "not_required";

    const statements: DbStatement[] = [
      schema.courseCols
        ? {
            sql: `UPDATE learn_courses
                  SET title = ?, description = ?, prompt_topic = ?, category = ?, difficulty = ?,
                      cover_image_url = ?, cover_provider = ?, safety_disclaimer = ?,
                      status = ?, platform_fee_pct = ?, llm_provider_used = ?,
                      require_complete_narration = ?, narration_revision = ?,
                      narration_status = ?, narration_total_lessons = ?,
                      narration_ready_lessons = 0, narration_failed_lessons = 0,
                      updated_at = datetime('now')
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
              postContentStatus,
              ai.config.platformFeePct,
              providers.text || ai.config.textProvider,
              requireCompleteNarration ? 1 : 0,
              narrationRevision,
              initialNarrationStatus,
              totalNarratedLessons,
              input.courseId,
            ],
          }
        : {
            sql: `UPDATE learn_courses
                  SET title = ?, description = ?, prompt_topic = ?, category = ?, difficulty = ?,
                      cover_image_url = ?, cover_provider = ?, safety_disclaimer = ?,
                      status = ?, platform_fee_pct = ?, llm_provider_used = ?, updated_at = datetime('now')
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
              postContentStatus,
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
        if (schema.lessonCols) {
          statements.push({
            sql: `INSERT INTO learn_lessons
                  (id, module_id, course_id, title, order_index, lesson_type, content_json, audio_script, audio_url, audio_provider, transcript_text, transcript_provider, media_url, media_provider, video_url, video_provider, estimated_minutes, narration_required, narration_status, narration_revision)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              les.id,
              les.moduleId,
              input.courseId,
              les.title,
              les.orderIndex,
              les.lessonType,
              les.contentJson,
              les.audioScript,
              null,
              null,
              les.transcriptText,
              les.transcriptProvider,
              les.mediaUrl,
              les.mediaProvider,
              les.videoUrl,
              les.videoProvider,
              les.estimatedMinutes,
              les.narrationRequired ? 1 : 0,
              les.narrationRequired ? "pending" : "not_required",
              narrationRevision,
            ],
          });
        } else {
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
              null,
              null,
              les.transcriptText,
              les.transcriptProvider,
              les.mediaUrl,
              les.mediaProvider,
              les.videoUrl,
              les.videoProvider,
              les.estimatedMinutes,
            ],
          });
        }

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

    // The content write and cancel/run fence are one transaction. A
    // superseded worker must never delete the replacement lesson tree.
    statements.unshift({sql:`UPDATE learn_generation_jobs SET updated_at=datetime('now')
      WHERE id=? AND status='running' AND COALESCE(error_message,'')<>?
        ${input.runNonce?"AND json_extract(job_payload_json, '$.runNonce')=?":""}`,
      args:[input.jobId,GENERATION_CANCELLED,...(input.runNonce?[input.runNonce]:[])]},requireChangedRow);
    await executeBatch(statements);

    // Persist attribution metadata when migration 0389 columns are present (non-blocking).
    const [hasCoverAttr, hasLessonAttr] = await Promise.all([
      hasColumn("learn_courses", "cover_attribution_json"),
      hasColumn("learn_lessons", "media_attribution_json"),
    ]);
    const attrStatements: DbStatement[] = [];
    if (hasCoverAttr && coverAttribution) {
      attrStatements.push({
        sql: "UPDATE learn_courses SET cover_attribution_json = ? WHERE id = ?",
        args: [JSON.stringify(coverAttribution), input.courseId],
      });
    }
    if (hasLessonAttr) {
      for (const mod of preparedModules) {
        for (const les of mod.lessons) {
          if (les.mediaAttribution) {
            attrStatements.push({
              sql: "UPDATE learn_lessons SET media_attribution_json = ? WHERE id = ?",
              args: [JSON.stringify(les.mediaAttribution), les.id],
            });
          }
        }
      }
    }
    if (attrStatements.length > 0) {
      await executeBatch(attrStatements).catch(() => undefined);
    }

    // Phase 2: Canonical Full-Lesson Narration Rendering (same-language verified voices, per-lesson durable saves)
    if (totalNarratedLessons > 0) {
      logStage("audio", `Preparing narration (0 of ${totalNarratedLessons} lessons)`, ai.config.ttsPrimary);
      await updateJobProgress(input, "audio", 60, "running", stageLog, providers);

      const { readiness } = await renderCourseNarration({
        courseId: input.courseId,
        jobId: input.jobId,
        userId: input.userId,
        useVoiceClone: input.useVoiceClone,
        voiceId: input.voiceId,
        skipLease: true, // already holding lease for this job
      });

      const usedProvider = readiness.lessons?.find((l) => l.provider)?.provider;
      if (usedProvider) providers.tts = usedProvider;

      if (readiness.phase === "setup_pending") {
        const msg =
          readiness.setupMessage ||
          "Narration setup is pending database migration (0212). Complete lesson narration cannot be verified yet.";
        logStage("audio", msg, providers.tts || ai.config.ttsPrimary);
        const pct = Math.min(95, 60 + Math.round((readiness.readyLessons / Math.max(1, readiness.totalLessons)) * 35));
        await updateJobProgress(input, "audio", pct, "failed", stageLog, providers, msg);
      } else if (readiness.totalLessons > 0 && readiness.readyLessons === readiness.totalLessons) {
        logStage("ready", "Ready to play", providers.tts || providers.text);
        await updateJobProgress(input, "ready", 100, "completed", stageLog, providers, null);
      } else {
        const msg = `${readiness.failedLessons} of ${readiness.totalLessons} narrated lessons need attention. Retry missing audio.`;
        logStage("audio", msg, providers.tts || ai.config.ttsPrimary);
        await updateJobProgress(input, "audio", 95, "failed", stageLog, providers, msg);
      }
    } else {
      await syncCourseNarrationSummary(input.courseId, { jobId: input.jobId, verifyAssets: false });
      logStage("ready", "Ready to play", providers.text);
      await updateJobProgress(input, "ready", 100, "completed", stageLog, providers, null);
    }
  } catch (err) {
    if(!await generationStillCurrent(input))return;
    captureTextMetrics();
    // Provider errors can include request details. Keep the user-facing
    // message useful without echoing untrusted service output or credentials.
    const saved=await oneRow("SELECT COUNT(*) AS n FROM learn_lessons WHERE course_id=?",[input.courseId]).catch(()=>null);
    const hasContent=Number(saved?.n??0)>0;
    const message=hasContent?"Course lessons are saved. Retry missing narration if needed.":input.generationProfile==="professional"?"Course generation did not finish. Retry the failed draft from Studio when capacity is available.":GENERATION_RETRY_MESSAGE;
    await db
      .execute({
        sql:`UPDATE learn_courses SET status='failed',updated_at=datetime('now') WHERE id=?
          AND NOT EXISTS(SELECT 1 FROM learn_lessons WHERE course_id=?)
          AND EXISTS(SELECT 1 FROM learn_generation_jobs WHERE id=? AND COALESCE(error_message,'')<>?
              ${input.runNonce?"AND json_extract(job_payload_json, '$.runNonce')=?":""})`,
        args:[input.courseId,input.courseId,input.jobId,GENERATION_CANCELLED,...(input.runNonce?[input.runNonce]:[])],
      })
      .catch(() => undefined);
    logStage(hasContent?"audio":"failed",message);
    await updateJobProgress(input, hasContent?"audio":"failed", hasContent?95:0, "failed", stageLog, providers, message).catch(
      () => undefined,
    );
  } finally {
    await releaseNarrationJobLease(input.jobId,input.runNonce);
  }
}

export async function waitForCourseGeneration(_courseId: string): Promise<void> {
  // Helper left for clarity if future queues are attached.
}

export async function lookupCourseRow(courseId: string) {
  return oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
}
