"use client";

import type { LearnStudioCourseDetail } from "@peebee/shared";
import { providerHosted } from "@peebee/shared/provider-path";
import { LearnOneFormStudio } from "@peebee/shared/learn-one-form-studio";
import { CourseCreationStudio, VoiceCloningStudio } from "@peebee/shared/course-studio";
import { learnCourseStudioAdapter } from "../../lib/course-studio-adapter";
import { LearningCreator } from "@peebee/shared/learning-creator";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  Globe,
  Image as ImageIcon,
  Mic,
  Play,
  RefreshCw,
  Save,
  Upload,
  Video,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { PublishModal } from "../../components/learn-studio/PublishModal";
import { ProfessionalProviderComposer, ProfessionalReviewPanel } from "../../components/learn-studio/ProfessionalProviderComposer";
import { Chip, Notice, Skeleton, cardCls } from "../../components/ui";
import { api, errorMessage, getStoredToken } from "../../lib/api";

const VOICE_API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";
const voiceAuthHeaders = (): Record<string, string> => {
  const token = getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

function StudioCourseEditor({ courseId }: { courseId: string }) {
  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [platformFeePct, setPlatformFeePct] = useState(15);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [voiceUploading, setVoiceUploading] = useState(false);
  const [voiceSampleCaption, setVoiceSampleCaption] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reloadCourse = useCallback(async () => {
    try {
      const res = await api.learnStudioCourseDetail(courseId);
      setCourse(res.course);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [courseId]);

  useEffect(() => {
    api
      .learnStudioConfig()
      .then((cfg) => setPlatformFeePct(cfg.platformFeePct))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!courseId) return;
    let active = true;
    (async () => {
      try {
        const res = await api.learnStudioCourseDetail(courseId);
        if (active) {
          setCourse(res.course);
          setError(null);
        }
      } catch (err) {
        if (active) setError(errorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [courseId]);

  const handleSaveCourse = async () => {
    if (!course || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.learnStudioUpdateCourse(course.id, {
        expectedRevision:course.currentRevision,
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

  const moveLesson = (modIdx: number, lessonIdx: number, delta: -1 | 1) => {
    if (!course) return;
    const mod = course.modules[modIdx];
    const target = lessonIdx + delta;
    if (!mod || target < 0 || target >= mod.lessons.length) return;
    const nextLessons = [...mod.lessons];
    const [moved] = nextLessons.splice(lessonIdx, 1);
    nextLessons.splice(target, 0, moved);
    const nextModules = course.modules.map((m, idx) => (idx === modIdx ? { ...m, lessons: nextLessons } : m));
    setCourse({ ...course, modules: nextModules });
  };

  const handleVoiceSampleUpload = async (file: File) => {
    if (!course) return;
    setVoiceUploading(true);
    setError(null);
    try {
      const res = await api.learnStudioUploadVoiceSample(file, course.language);
      setVoiceSampleCaption(res.transcript || "Voice sample saved.");
      setNotice("Voice sample saved.");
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
      await api.learnStudioRegenerateLessonMedia(course.id, lessonId, kind);
      await reloadCourse();
      setNotice(`Updated lesson ${kind}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRegenerating(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!course) {
    return (
      <div className="space-y-4">
        <Notice tone="error">
          <p className="text-sm">{error || "Course could not be loaded."}</p>
        </Notice>
        <Link href="/create" className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold">
          Create a course
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-10">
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

      <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-gold">Course Editor · {course.visibility}</p>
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
            href={`/play/${encodeURIComponent(course.id)}?mode=studio`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-gold bg-gold/15 px-4 text-sm font-bold text-ink"
          >
            <Eye className="h-4 w-4 text-gold" aria-hidden />
            <span>Stage Studio</span>
          </Link>
          <button
            type="button"
            onClick={() => setPublishOpen(true)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-gold px-4 text-sm font-extrabold text-ink-gold"
          >
            <Globe className="h-4 w-4" aria-hidden />
            <span>Publish</span>
          </button>
        </div>
      </div>

      <ProfessionalReviewPanel course={course} onReload={reloadCourse}/>
      <section className={`${cardCls} space-y-4 p-4`}>
        <h2 className="text-base font-extrabold text-ink">Course details</h2>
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
              <span>Voice narration</span>
            </p>
            <p className="text-xs text-ink-500">
              {voiceSampleCaption || "Optional: upload a short voice sample to narrate lessons in your own voice."}
            </p>
          </div>
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-bold text-ink-gold">
            <Upload className="h-3.5 w-3.5" aria-hidden />
            <span>{voiceUploading ? "Uploading…" : "Upload sample"}</span>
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

      <div className="space-y-4">
        {course.modules.map((mod, mi) => (
          <section key={mod.id} className={`${cardCls} space-y-3 p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                value={mod.title}
                aria-label={`Module ${mi + 1} title`}
                onChange={(e) => {
                  const next = course.modules.map((m, idx) => (idx === mi ? { ...m, title: e.target.value } : m));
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
                                lessons: m.lessons.map((l, lIdx) => (lIdx === li ? { ...l, title: e.target.value } : l)),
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
                    <span>Lesson audio script</span>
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
                      <span>Regenerate image</span>
                    </button>
                    <button
                      type="button"
                      disabled={regenerating === `${les.id}:audio`}
                      onClick={() => void handleRegenerateMedia(les.id, "audio")}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-gold" aria-hidden />
                      <span>Regenerate audio</span>
                    </button>
                    <button
                      type="button"
                      disabled={regenerating === `${les.id}:video`}
                      onClick={() => void handleRegenerateMedia(les.id, "video")}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                    >
                      <Video className="h-3.5 w-3.5 text-gold" aria-hidden />
                      <span>Video clip</span>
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
        <Link
          href="/create"
          className="inline-flex min-h-12 items-center justify-center rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 font-bold text-ink"
        >
          Create another course
        </Link>
      </div>

      {publishOpen && (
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
  const router = useRouter();
  const isClassic = Boolean(
    params.get("class") || params.get("course") || params.get("review") === "1" || params.get("classic") === "1",
  );
  const editCourseId = params.get("edit") || "";

  if (isClassic) {
    return (
      <LearningCreator
        api={api}
        initialClassId={params.get("class") || undefined}
        initialCourseId={params.get("course") || undefined}
        reviewOnly={params.get("review") === "1"}
      />
    );
  }

  if (editCourseId) {
    return <StudioCourseEditor courseId={editCourseId} />;
  }
  const blueprintId=params.get("blueprint")||undefined;
  const voicesMode = params.get("mode") === "voices" && providerHosted;
  if (voicesMode) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-sm">
          <Link
            href="/create?studio=1"
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-ink-500 transition hover:bg-[rgb(var(--surface-muted))] hover:text-ink"
          >
            Professional Studio
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink shadow-sm">
            <span>Voices</span>
            <span className="rounded-full bg-black/15 px-1.5 py-0.5 text-[10px] font-bold text-ink">Pro</span>
          </span>
        </div>
        <VoiceCloningStudio
          apiBaseUrl={VOICE_API_BASE}
          getAuthHeaders={voiceAuthHeaders}
          mode="provider"
        />
      </div>
    );
  }
  if(blueprintId||params.get("studio")==="1"||(providerHosted&&params.get("explore")!=="1")){
    return (
      <div className="space-y-4">
        {providerHosted && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-sm">
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-xs font-bold text-ink shadow-sm">
              Professional Studio
            </span>
            <Link
              href="/create?mode=voices"
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-ink-500 transition hover:bg-[rgb(var(--surface-muted))] hover:text-ink"
            >
              <span>Voices</span>
              <span className="rounded-full bg-gold/15 px-1.5 py-0.5 text-[10px] font-bold text-gold">Pro</span>
            </Link>
          </div>
        )}
        <ProfessionalProviderComposer initialTopic={params.get("topic")||""} draftId={blueprintId}/>
      </div>
    );
  }

  return (
    <CourseCreationStudio
      adapter={learnCourseStudioAdapter}
      promptLabel="From Prompt"
      videoLabel="From Videos"
      initialTab={params.get("mode") === "video" ? "video" : params.get("mode") === "voices" && providerHosted ? "voices" : "prompt"}
      onCourseDraftReady={(id) => router.push(`/create?edit=${encodeURIComponent(id)}`)}
      extraTabs={
        providerHosted
          ? [
              {
                id: "voices",
                label: "Voices",
                badge: "Pro",
                render: () => (
                  <VoiceCloningStudio
                    apiBaseUrl={VOICE_API_BASE}
                    getAuthHeaders={voiceAuthHeaders}
                    mode="provider"
                  />
                ),
              },
            ]
          : []
      }
      promptTab={
        <>
          <Link className="mb-3 inline-flex min-h-10 items-center font-bold text-gold" href="/create?studio=1">
            Open Professional Provider Studio
          </Link>
          <LearnOneFormStudio
            api={api}
            initialTopic={params.get("topic") || ""}
            autoStart={params.get("auto") === "1"}
            title="Create a course"
            playHref={(id) => `/play/${encodeURIComponent(id)}`}
            onBackground={() => router.push("/my-courses")}
            onCourseReady={(id) => router.push(`/play/${encodeURIComponent(id)}`)}
          />
        </>
      }
    />
  );
}

export default function CreatePage() {
  const inner = (
    <Suspense fallback={<p className="p-4 text-sm text-ink-500">Loading…</p>}>
      <CreateRouter />
    </Suspense>
  );
  return providerHosted ? <div className="pz-page">{inner}</div> : inner;
}
