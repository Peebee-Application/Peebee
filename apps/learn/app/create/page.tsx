"use client";

import type {
  CourseDepth,
  LearnStudioCourseDetail,
  LearnStudioJobStatus,
  LearnStudioModule,
} from "@peebee/shared";
import { LearningCreator } from "@peebee/shared/learning-creator";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Circle,
  Eye,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
  Video,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { PublishModal } from "../../components/learn-studio/PublishModal";
import { VoiceMicButton } from "../../components/learn-studio/VoiceMicButton";
import { Chip, Notice, cardCls } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";

const LANGUAGES = ["English", "Luganda", "Runyankole", "Acholi", "Ateso", "Swahili"];
const DEPTHS: Array<{ id: CourseDepth; title: string; sub: string }> = [
  { id: "short", title: "Short", sub: "3 modules · Quick mastery" },
  { id: "standard", title: "Standard", sub: "5 modules · Complete guide" },
  { id: "deep", title: "Deep", sub: "8 modules · Full mastery" },
];

const PIPELINE_STEPS = [
  { key: "research", label: "Researching topic & learning goals" },
  { key: "outline", label: "Structuring modules & syllabus" },
  { key: "slides", label: "Writing slides, study notes & polls" },
  { key: "audio", label: "Rendering audio lessons (4-tier TTS)" },
  { key: "quizzes", label: "Generating lesson quizzes" },
  { key: "exam", label: "Building final exam & certification" },
];

function stageIndex(stage: string): number {
  const idx = PIPELINE_STEPS.findIndex((s) => s.key === stage);
  if (stage === "ready") return PIPELINE_STEPS.length;
  return idx >= 0 ? idx : 0;
}

function AiCourseStudioFlow({
  initialTopic,
  autoStart,
  editCourseId,
}: {
  initialTopic: string;
  autoStart: boolean;
  editCourseId: string;
}) {
  const [step, setStep] = useState<"prompt" | "generating" | "editor">(
    editCourseId ? "editor" : "prompt",
  );
  const [topic, setTopic] = useState(initialTopic);
  const [audience, setAudience] = useState("Everyday learners");
  const [language, setLanguage] = useState("English");
  const [depth, setDepth] = useState<CourseDepth>("standard");
  const [includeImages, setIncludeImages] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [includeVideo, setIncludeVideo] = useState(false);
  const [useVoiceClone, setUseVoiceClone] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [platformFeePct, setPlatformFeePct] = useState(15);

  const [courseId, setCourseId] = useState<string>(editCourseId);
  const [job, setJob] = useState<LearnStudioJobStatus | null>(null);
  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [voiceUploading, setVoiceUploading] = useState(false);
  const [voiceSampleCaption, setVoiceSampleCaption] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState<string | null>(null);
  const autoTriggered = useRef(false);

  useEffect(() => {
    api
      .learnStudioConfig()
      .then((cfg) => setPlatformFeePct(cfg.platformFeePct))
      .catch(() => undefined);
  }, []);

  const loadCourseForEditor = useCallback(async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.learnStudioCourseDetail(id);
      setCourse(res.course);
      setStep("editor");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!editCourseId) return;
    let active = true;
    (async () => {
      try {
        const res = await api.learnStudioCourseDetail(editCourseId);
        if (active) {
          setCourse(res.course);
          setStep("editor");
          setError(null);
        }
      } catch (err) {
        if (active) setError(errorMessage(err));
      }
    })();
    return () => {
      active = false;
    };
  }, [editCourseId]);

  const startGeneration = useCallback(
    async (topicOverride?: string) => {
      const finalTopic = (topicOverride ?? topic).trim();
      if (!finalTopic && !audioFile) {
        setError("Enter or speak a topic first.");
        return;
      }
      setBusy(true);
      setError(null);
      setNotice(null);
      setStep("generating");
      try {
        const res = await api.learnStudioGenerateCourse({
          topic: finalTopic || "Spoken Voice Note Course",
          audience,
          language,
          depth,
          includeImages,
          includeAudio,
          includeVideo,
          useVoiceClone,
          audioFile: audioFile ?? undefined,
          audioFilename: audioFile?.name,
        });
        setCourseId(res.courseId);
        setJob(res.job);
        if (res.job.status === "completed") {
          await loadCourseForEditor(res.courseId);
        }
      } catch (err) {
        setError(errorMessage(err));
        setStep("prompt");
      } finally {
        setBusy(false);
      }
    },
    [
      topic,
      audioFile,
      audience,
      language,
      depth,
      includeImages,
      includeAudio,
      includeVideo,
      useVoiceClone,
      loadCourseForEditor,
    ],
  );

  useEffect(() => {
    if (autoStart && initialTopic && !editCourseId && !autoTriggered.current) {
      autoTriggered.current = true;
      void startGeneration(initialTopic);
    }
  }, [autoStart, initialTopic, editCourseId, startGeneration]);

  // Poll generation status until completed or failed
  useEffect(() => {
    if (step !== "generating" || !courseId) return;
    if (job && (job.status === "completed" || job.status === "failed")) return;

    let cancelled = false;
    const timer = window.setInterval(() => {
      api
        .learnStudioCourseStatus(courseId)
        .then((res) => {
          if (cancelled) return;
          setJob(res.job);
          if (res.job.status === "completed") {
            void loadCourseForEditor(courseId);
          } else if (res.job.status === "failed") {
            setError(res.job.errorMessage || "Generation failed.");
          }
        })
        .catch(() => undefined);
    }, 1200);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [step, courseId, job, loadCourseForEditor]);

  const handleSaveCourse = async () => {
    if (!course) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.learnStudioUpdateCourse(course.id, {
        title: course.title,
        description: course.description,
        category: course.category,
        difficulty: course.difficulty,
        language: course.language,
        audience: course.audience,
        modules: course.modules.map((m, mi) => ({
          id: m.id,
          title: m.title,
          summary: m.summary,
          orderIndex: mi,
          lessons: m.lessons.map((l, li) => ({
            id: l.id,
            title: l.title,
            orderIndex: li,
            estimatedMinutes: l.estimatedMinutes,
            audioScript: l.audioScript,
            content: l.content,
          })),
        })),
      });
      setCourse(res.course);
      setNotice("Course changes saved.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const moveLesson = (modIdx: number, lessonIdx: number, dir: -1 | 1) => {
    if (!course) return;
    const targetIdx = lessonIdx + dir;
    const mod = course.modules[modIdx];
    if (!mod || targetIdx < 0 || targetIdx >= mod.lessons.length) return;
    const nextLessons = [...mod.lessons];
    [nextLessons[lessonIdx], nextLessons[targetIdx]] = [nextLessons[targetIdx], nextLessons[lessonIdx]];
    const nextModules: LearnStudioModule[] = course.modules.map((m, i) =>
      i === modIdx ? { ...m, lessons: nextLessons } : m,
    );
    setCourse({ ...course, modules: nextModules });
  };

  const handleVoiceSampleUpload = async (file: File) => {
    setVoiceUploading(true);
    setError(null);
    try {
      const res = await api.learnStudioUploadVoiceSample(file, course?.language || language);
      setVoiceSampleCaption(
        res.transcript
          ? `Voice sample verified (${res.providerUsed}): "${res.transcript}"`
          : "Voice sample saved for Kyutai Pocket TTS voice cloning.",
      );
      setNotice("Custom voice sample uploaded! Click 'Audio' on any lesson to re-render narration in your voice.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setVoiceUploading(false);
    }
  };

  const handleRegenerateMedia = async (lessonId: string, kind: "image" | "audio" | "video") => {
    if (!course) return;
    setRegenerating(`${lessonId}:${kind}`);
    setError(null);
    try {
      const res = await api.learnStudioRegenerateLessonMedia(course.id, lessonId, kind);
      await loadCourseForEditor(course.id);
      setNotice(`Updated ${kind} using ${res.providerUsed}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRegenerating(null);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <Notice tone="error" onClose={() => setError(null)}>
          <p className="text-sm">{error}</p>
        </Notice>
      )}
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          <p className="text-sm">{notice}</p>
        </Notice>
      )}

      {step === "prompt" && (
        <section className={`${cardCls} space-y-5 p-5`}>
          <div className="space-y-1">
            <h1 className="text-2xl font-black text-ink">AI Course Studio</h1>
            <p className="text-sm text-ink-500">
              Describe or speak your topic, or upload a voice lecture. Peebee creates modules, slides, spoken audio, polls, notes, quizzes, and a certificate exam.
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="studio-topic" className="block text-sm font-bold text-ink">
              Topic or teaching goal
            </label>
            <div className="field-box min-h-14 px-2">
              <input
                id="studio-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Malaria: causes, prevention, symptoms, and treatment"
                className="w-full px-2 py-2.5 text-base text-ink"
              />
              <VoiceMicButton
                inline
                language={language}
                label="Dictate course topic"
                onTranscript={(spoken) => setTopic((prev) => (prev ? `${prev} ${spoken}` : spoken))}
                onError={setError}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1 text-sm font-bold text-ink">
              <span>Target learners</span>
              <input
                type="text"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="e.g. Community health volunteers, shop owners"
                className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink outline-none focus:border-gold"
              />
            </label>
            <div className="space-y-1">
              <span className="block text-sm font-bold text-ink">Language</span>
              <div className="filter-bar flex gap-1.5 overflow-x-auto pb-1" role="radiogroup" aria-label="Course language">
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    role="radio"
                    aria-checked={language === lang}
                    onClick={() => setLanguage(lang)}
                    className={`min-h-11 shrink-0 rounded-xl border px-3 text-xs font-bold ${
                      language === lang
                        ? "border-gold bg-gold text-ink-gold"
                        : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-bold text-ink">Course depth</span>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Course length">
              {DEPTHS.map((d) => {
                const selected = depth === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setDepth(d.id)}
                    className={`rounded-2xl border p-3 text-left transition ${
                      selected
                        ? "border-gold bg-gold/15 text-ink"
                        : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                    }`}
                  >
                    <p className="font-extrabold">{d.title}</p>
                    <p className="text-xs text-ink-500">{d.sub}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Formats &amp; Voice AI</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
                <input type="checkbox" checked={includeImages} onChange={(e) => setIncludeImages(e.target.checked)} />
                <span>Illustrations &amp; diagrams (FLUX.1 / SVG)</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
                <input type="checkbox" checked={includeAudio} onChange={(e) => setIncludeAudio(e.target.checked)} />
                <span>Audio lessons (4-tier TTS fallback)</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
                <input type="checkbox" checked={includeVideo} onChange={(e) => setIncludeVideo(e.target.checked)} />
                <span>Optional micro-video clips</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm font-semibold text-ink">
                <input type="checkbox" checked={useVoiceClone} onChange={(e) => setUseVoiceClone(e.target.checked)} />
                <span>Use my cloned voice (Kyutai Pocket TTS)</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-faint)] p-3.5">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-ink">Or upload a voice note / lecture (Whisper STT)</p>
              <p className="text-xs text-ink-500">
                {audioFile ? `Attached: ${audioFile.name}` : "WebM, MP3, MP4, or WAV up to 10 MB."}
              </p>
            </div>
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 text-xs font-bold text-ink">
              <Upload className="h-4 w-4" aria-hidden />
              <span>{audioFile ? "Change audio" : "Upload audio"}</span>
              <input
                type="file"
                accept="audio/webm,audio/mp4,audio/mpeg,audio/wav,.mp3,.m4a,.wav,.webm"
                className="sr-only"
                onChange={(e) => setAudioFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <button
            type="button"
            disabled={busy || (!topic.trim() && !audioFile)}
            onClick={() => void startGeneration()}
            className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gold px-6 text-base font-extrabold text-ink-gold disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" aria-hidden />}
            <span>Generate Complete Course</span>
          </button>
        </section>
      )}

      {step === "generating" && (
        <section className={`${cardCls} space-y-5 p-6`} aria-live="polite">
          <div className="space-y-1 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gold/20 text-gold">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
            </span>
            <h1 className="text-2xl font-black text-ink">Building your course…</h1>
            <p className="text-sm text-ink-500">
              {job?.stage === "failed"
                ? job.errorMessage
                : `Stage: ${job?.stage ?? "research"} (${job?.progressPct ?? 10}%)`}
            </p>
          </div>

          <div className="h-3 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
            <div
              className="h-full rounded-full bg-gold transition-all duration-300"
              style={{ width: `${job?.progressPct ?? 12}%` }}
            />
          </div>

          <ol className="space-y-2.5">
            {PIPELINE_STEPS.map((st, idx) => {
              const current = stageIndex(job?.stage || "research");
              const isDone = current > idx || job?.status === "completed";
              const isCurrent = current === idx && job?.status !== "completed";
              return (
                <li
                  key={st.key}
                  className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold ${
                    isCurrent ? "border-gold bg-gold/10 text-ink" : "border-[var(--border-faint)] text-ink-500"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-green" aria-hidden />
                  ) : isCurrent ? (
                    <Loader2 className="h-5 w-5 shrink-0 animate-spin text-gold" aria-hidden />
                  ) : (
                    <Circle className="h-5 w-5 shrink-0" aria-hidden />
                  )}
                  <span>{st.label}</span>
                </li>
              );
            })}
          </ol>

          {job?.providers && Object.keys(job.providers).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(job.providers).map(([slot, name]) => (
                <Chip key={slot} tone="muted">
                  {slot}: {name}
                </Chip>
              ))}
            </div>
          )}

          {job?.status === "failed" && (
            <button
              type="button"
              onClick={() => setStep("prompt")}
              className="min-h-12 w-full rounded-2xl bg-gold font-bold text-ink-gold"
            >
              Back to prompt
            </button>
          )}
        </section>
      )}

      {step === "editor" && course && (
        <div className="space-y-5">
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3 p-4`}>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gold">
                Course Studio · {course.visibility} · {course.llmProviderUsed}
              </p>
              <h1 className="text-xl font-black text-ink">{course.title}</h1>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveCourse()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink disabled:opacity-50"
              >
                <Save className="h-4 w-4" aria-hidden />
                <span>{saving ? "Saving…" : "Save"}</span>
              </button>
              <Link
                href={`/play/${encodeURIComponent(course.id)}`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink"
              >
                <Eye className="h-4 w-4" aria-hidden />
                <span>Preview player</span>
              </Link>
              <button
                type="button"
                onClick={() => setPublishOpen(true)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-gold px-4 text-sm font-extrabold text-ink-gold"
              >
                <Globe className="h-4 w-4" aria-hidden />
                <span>Publish &amp; Monetize</span>
              </button>
            </div>
          </div>

          {/* Course basics + Voice cloning sample */}
          <section className={`${cardCls} space-y-4 p-4`}>
            <h2 className="text-base font-extrabold text-ink">Course overview &amp; creator voice</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>Title</span>
                <input
                  value={course.title}
                  onChange={(e) => setCourse({ ...course, title: e.target.value })}
                  className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
                />
              </label>
              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>Category</span>
                <input
                  value={course.category}
                  onChange={(e) => setCourse({ ...course, category: e.target.value })}
                  className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs font-bold text-ink-500">
              <span>Description</span>
              <textarea
                rows={3}
                value={course.description}
                onChange={(e) => setCourse({ ...course, description: e.target.value })}
                className="w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-3.5">
              <div className="space-y-0.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <Mic className="h-4 w-4 text-gold" aria-hidden />
                  <span>Custom Voice Narration (Kyutai Pocket TTS)</span>
                </p>
                <p className="text-xs text-ink-500">
                  {voiceSampleCaption || "Upload a consented 10-30s voice sample to narrate lessons in your own voice."}
                </p>
              </div>
              <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-bold text-ink-gold">
                <Upload className="h-3.5 w-3.5" aria-hidden />
                <span>{voiceUploading ? "Uploading…" : "Upload voice sample"}</span>
                <input
                  type="file"
                  accept="audio/webm,audio/mp4,audio/mpeg,audio/wav,.mp3,.m4a,.wav,.webm"
                  className="sr-only"
                  disabled={voiceUploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleVoiceSampleUpload(f);
                  }}
                />
              </label>
            </div>
          </section>

          {/* Modules & Lessons visual editor */}
          <div className="space-y-4">
            {course.modules.map((mod, mi) => (
              <section key={mod.id} className={`${cardCls} space-y-3 p-4`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    value={mod.title}
                    aria-label={`Module ${mi + 1} title`}
                    onChange={(e) => {
                      const next = course.modules.map((m, idx) =>
                        idx === mi ? { ...m, title: e.target.value } : m,
                      );
                      setCourse({ ...course, modules: next });
                    }}
                    className="min-h-11 flex-1 rounded-xl border border-[var(--border-faint)] text-base font-extrabold text-ink"
                  />
                  <Chip tone="muted">{mod.lessons.length} lessons</Chip>
                </div>

                <div className="space-y-3">
                  {mod.lessons.map((les, li) => (
                    <div key={les.id} className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={les.title}
                          aria-label={`Lesson ${li + 1} title`}
                          onChange={(e) => {
                            const nextMods = course.modules.map((m, mIdx) =>
                              mIdx === mi
                                ? {
                                    ...m,
                                    lessons: m.lessons.map((l, lIdx) =>
                                      lIdx === li ? { ...l, title: e.target.value } : l,
                                    ),
                                  }
                                : m,
                            );
                            setCourse({ ...course, modules: nextMods });
                          }}
                          className="min-h-10 min-w-0 flex-1 rounded-xl border border-[var(--border-faint)] text-sm font-bold text-ink"
                        />
                        <button
                          type="button"
                          disabled={li === 0}
                          onClick={() => moveLesson(mi, li, -1)}
                          aria-label="Move lesson up"
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink disabled:opacity-40"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={li === mod.lessons.length - 1}
                          onClick={() => moveLesson(mi, li, 1)}
                          aria-label="Move lesson down"
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink disabled:opacity-40"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                      </div>

                      {/* Slides inline editor */}
                      <div className="space-y-2">
                        {les.content.slides.map((slide, si) => (
                          <div key={slide.id} className="space-y-2 rounded-xl bg-[rgb(var(--surface-card))] p-3">
                            <input
                              value={slide.heading}
                              aria-label={`Slide ${si + 1} heading`}
                              onChange={(e) => {
                                const nextSlides = les.content.slides.map((s, sIdx) =>
                                  sIdx === si ? { ...s, heading: e.target.value } : s,
                                );
                                const nextMods = course.modules.map((m, mIdx) =>
                                  mIdx === mi
                                    ? {
                                        ...m,
                                        lessons: m.lessons.map((l, lIdx) =>
                                          lIdx === li ? { ...l, content: { ...l.content, slides: nextSlides } } : l,
                                        ),
                                      }
                                    : m,
                                );
                                setCourse({ ...course, modules: nextMods });
                              }}
                              className="w-full rounded-lg border border-[var(--border-faint)] text-sm font-bold text-ink"
                            />
                            <textarea
                              rows={3}
                              value={slide.bullets.join("\n")}
                              aria-label={`Slide ${si + 1} bullets`}
                              onChange={(e) => {
                                const nextSlides = les.content.slides.map((s, sIdx) =>
                                  sIdx === si ? { ...s, bullets: e.target.value.split("\n") } : s,
                                );
                                const nextMods = course.modules.map((m, mIdx) =>
                                  mIdx === mi
                                    ? {
                                        ...m,
                                        lessons: m.lessons.map((l, lIdx) =>
                                          lIdx === li ? { ...l, content: { ...l.content, slides: nextSlides } } : l,
                                        ),
                                      }
                                    : m,
                                );
                                setCourse({ ...course, modules: nextMods });
                              }}
                              className="w-full rounded-lg border border-[var(--border-faint)] text-xs text-ink"
                            />
                          </div>
                        ))}
                      </div>

                      <label className="block space-y-1 text-xs font-bold text-ink-500">
                        <span>Spoken audio narration script</span>
                        <textarea
                          rows={2}
                          value={les.audioScript}
                          onChange={(e) => {
                            const nextMods = course.modules.map((m, mIdx) =>
                              mIdx === mi
                                ? {
                                    ...m,
                                    lessons: m.lessons.map((l, lIdx) =>
                                      lIdx === li ? { ...l, audioScript: e.target.value } : l,
                                    ),
                                  }
                                : m,
                            );
                            setCourse({ ...course, modules: nextMods });
                          }}
                          className="w-full rounded-xl border border-[var(--border-faint)] text-xs text-ink"
                        />
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={regenerating === `${les.id}:image`}
                          onClick={() => void handleRegenerateMedia(les.id, "image")}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                        >
                          <ImageIcon className="h-3.5 w-3.5 text-gold" aria-hidden />
                          <span>{les.mediaUrl ? "Regenerate image" : "Generate image"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={regenerating === `${les.id}:audio`}
                          onClick={() => void handleRegenerateMedia(les.id, "audio")}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                        >
                          <Volume2 className="h-3.5 w-3.5 text-gold" aria-hidden />
                          <span>Render audio ({les.audioProvider || "auto"})</span>
                        </button>
                        <button
                          type="button"
                          disabled={regenerating === `${les.id}:video`}
                          onClick={() => void handleRegenerateMedia(les.id, "video")}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                        >
                          <Video className="h-3.5 w-3.5 text-gold" aria-hidden />
                          <span>Video clip ({les.videoProvider || "optional"})</span>
                        </button>
                        {regenerating?.startsWith(`${les.id}:`) && (
                          <RefreshCw className="h-4 w-4 animate-spin text-gold" aria-hidden />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href={`/play/${encodeURIComponent(course.id)}`}
              className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-gold px-5 font-extrabold text-ink-gold"
            >
              <Play className="h-5 w-5" aria-hidden />
              <span>Open Course Player</span>
            </Link>
            <button
              type="button"
              onClick={() => setStep("prompt")}
              className="min-h-12 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 font-bold text-ink"
            >
              Create another course
            </button>
          </div>
        </div>
      )}

      {publishOpen && course && (
        <PublishModal
          course={course}
          platformFeePct={platformFeePct}
          onClose={() => setPublishOpen(false)}
          onSaved={(updated) => {
            setCourse(updated);
            setNotice("Publishing settings updated.");
          }}
        />
      )}
    </div>
  );
}

function CreateRouter() {
  const params = useSearchParams();
  const hasClassicParams = Boolean(
    params.get("class") || params.get("course") || params.get("review") === "1" || params.get("classic") === "1",
  );
  const [tab, setTab] = useState<"ai" | "classic">(hasClassicParams ? "classic" : "ai");

  return (
    <div className="space-y-4 pb-8">
      <div role="tablist" aria-label="Course creation mode" className="filter-bar flex gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "ai"}
          onClick={() => setTab("ai")}
          className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-extrabold ${
            tab === "ai" ? "bg-gold text-ink-gold shadow-sm" : "text-ink-500"
          }`}
        >
          AI Course Studio
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "classic"}
          onClick={() => setTab("classic")}
          className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-extrabold ${
            tab === "classic" ? "bg-gold text-ink-gold shadow-sm" : "text-ink-500"
          }`}
        >
          School &amp; LMS Authoring
        </button>
      </div>

      {tab === "ai" ? (
        <AiCourseStudioFlow
          initialTopic={params.get("topic") || ""}
          autoStart={params.get("auto") === "1"}
          editCourseId={params.get("edit") || ""}
        />
      ) : (
        <LearningCreator
          api={api}
          initialClassId={params.get("class") || undefined}
          initialCourseId={params.get("course") || undefined}
          reviewOnly={params.get("review") === "1"}
        />
      )}
    </div>
  );
}

export default function CreatePage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-ink-500">Opening course studio…</p>}>
      <CreateRouter />
    </Suspense>
  );
}
