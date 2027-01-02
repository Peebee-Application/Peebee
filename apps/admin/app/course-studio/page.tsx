"use client";

import { Select } from "@peebee/shared/select";
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  GraduationCap,
  Layers,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SettingsPageShell } from "../../components/SettingsPageShell";
import { Switch } from "../../components/ui/Switch";
import { adminRequest, requestErrorMessage } from "../../lib/admin-request";
import { getStoredToken } from "../../lib/api";
import {
  CourseCreationStudio,
  StudioCourseCard,
  VoiceCloningStudio,
} from "@peebee/shared/course-studio";
import { adminCourseStudioAdapter } from "../../lib/course-studio-adapter";
import { ScheduledJobsTab } from "./ScheduledJobsTab";
import { SchoolsTab } from "./SchoolsTab";

const ADMIN_API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";
const adminVoiceAuthHeaders = (): Record<string, string> => {
  const token = getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

type StudioTab = "prompt" | "video" | "courses";
type DraftsSubTab = "courses" | "voices" | "schools" | "jobs";
type CourseDepth = "short" | "standard" | "deep";
type MonetizationType = "free" | "paid" | "certificate_paid";

type AdminRef = { id: string; name: string; email: string } | null;

type CourseAudit = {
  createdBy: AdminRef;
  editedBy: AdminRef;
  approvedBy: AdminRef;
  approvedAt: string | null;
  publishedBy: AdminRef;
  publishedAt: string | null;
};

type StudioSchoolSummary = {
  id: string;
  name: string;
  slug: string;
  status: string;
  tagline: string;
  totalCourses: number;
  publishedCourses: number;
};

type BatchItem = {
  id: string;
  position: number;
  topic: string;
  status: "queued" | "running" | "completed" | "failed";
  courseId: string | null;
  courseTitle: string | null;
  courseSlug: string | null;
  courseStatus: string | null;
  courseVisibility: string | null;
  courseSchoolId: string | null;
  jobId: string | null;
  errorMessage: string | null;
  attempts: number;
  updatedAt: string;
};

type StudioBatch = {
  id: string;
  title: string;
  schoolId: string | null;
  schoolName: string | null;
  schoolSlug: string | null;
  audience: string;
  learningGoal: string;
  misconceptions: string;
  language: string;
  depth: CourseDepth;
  category: string;
  difficulty: string;
  includeImages: boolean;
  includeAudio: boolean;
  status: "queued" | "running" | "completed" | "partial" | "failed";
  totalItems: number;
  completedItems: number;
  failedItems: number;
  createdByAdmin: AdminRef;
  createdAt: string;
  updatedAt: string;
  items: BatchItem[];
};

type StudioCourseItem = {
  id: string;
  title: string;
  slug: string;
  promptTopic: string;
  description: string;
  category: string;
  difficulty: string;
  language: string;
  audience: string;
  moduleLength: CourseDepth;
  status: "draft" | "generating" | "ready" | "published" | "failed";
  visibility: "private" | "unlisted" | "public";
  creatorName: string;
  isPeebeeAuthored?: boolean;
  schoolId?: string | null;
  schoolName?: string | null;
  schoolSlug?: string | null;
  monetizationType: MonetizationType;
  priceAmount: number;
  certificatePriceAmount: number;
  currency: string;
  moduleCount: number;
  lessonCount: number;
  enrollCount: number;
  createdAt: string;
  updatedAt: string;
  audit: CourseAudit;
};

type EditableCourseDetail = StudioCourseItem & {
  modules: Array<{
    id: string;
    title: string;
    summary: string;
    orderIndex: number;
    lessons: Array<{
      id: string;
      title: string;
      orderIndex: number;
      estimatedMinutes: number;
      audioScript: string;
    }>;
  }>;
};

type OverviewPayload = {
  publicAuthorLabel: string;
  stats: {
    totalCourses: number;
    draftCount: number;
    publishedCount: number;
    failedCount: number;
    batchCount: number;
    schoolCount: number;
  };
  options: {
    languages: string[];
    depths: CourseDepth[];
  };
  schools: StudioSchoolSummary[];
  batches: StudioBatch[];
};

const AUDIENCE_PROFILES = [
  { id: "self", label: "Self-learner", value: "Curious adult reading for themselves" },
  { id: "school", label: "School class", value: "Secondary school class" },
  { id: "university", label: "University", value: "University seminar" },
  { id: "community", label: "Community", value: "Church, fellowship, or community group" },
  { id: "business", label: "Work team", value: "Business or professional team" },
] as const;

const DEPTH_OPTIONS: Array<{ value: CourseDepth; label: string; hint: string }> = [
  { value: "short", label: "Quick (~15m)", hint: "3 tight modules" },
  { value: "standard", label: "Standard (~45m)", hint: "4 focused modules" },
  { value: "deep", label: "Deep (90m+)", hint: "4-5 mastery modules" },
];

const CATEGORIES = [
  "General",
  "Business & Finance",
  "Technology & AI",
  "Health & First Aid",
  "Agriculture & Trade",
  "Career & Communication",
  "Languages & Culture",
  "Science & Math",
  "Personal Growth",
] as const;

const DIFFICULTIES = ["Beginner", "Intermediate", "Advanced"] as const;

function learnBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_LEARN_URL) {
    return process.env.NEXT_PUBLIC_LEARN_URL.replace(/\/$/, "");
  }
  if (typeof window !== "undefined" && window.location.hostname === "localhost") {
    return "http://localhost:3011";
  }
  return "https://learn.peebee.online";
}

function statusBadgeCls(status: string, visibility?: string): string {
  if (status === "published" && visibility === "public") {
    return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  }
  if (status === "failed") {
    return "bg-red-500/15 text-red-600 dark:text-red-400";
  }
  if (status === "partial" || status === "running" || status === "generating") {
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
  }
  return "bg-[rgb(var(--surface-muted))] text-ink-500";
}

export default function PeebeeCourseStudioPage() {
  const [activeTab, setActiveTab] = useState<StudioTab>("courses");
  const [draftsSubTab, setDraftsSubTab] = useState<DraftsSubTab>("courses");
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [courses, setCourses] = useState<StudioCourseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Generator form state
  const [genMode, setGenMode] = useState<"single" | "batch">("single");
  const [batchTitle, setBatchTitle] = useState("");
  const [singleTopic, setSingleTopic] = useState("");
  const [topicsText, setTopicsText] = useState("");
  const [destinationSchoolId, setDestinationSchoolId] = useState<string>("");
  const [audience, setAudience] = useState<string>(AUDIENCE_PROFILES[0].value);
  const [learningGoal, setLearningGoal] = useState("");
  const [misconceptions, setMisconceptions] = useState("");
  const [language, setLanguage] = useState("English");
  const [depth, setDepth] = useState<CourseDepth>("standard");
  const [category, setCategory] = useState("General");
  const [difficulty, setDifficulty] = useState("Beginner");
  const [includeImages, setIncludeImages] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(false);
  const [submittingBatch, setSubmittingBatch] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  // Library filters
  const [courseStatusFilter, setCourseStatusFilter] = useState<"all" | "draft" | "published" | "failed">("all");
  const [courseSchoolFilter, setCourseSchoolFilter] = useState<string>("all");
  const [courseSearch, setCourseSearch] = useState("");
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Inline course editor modal
  const [editingCourse, setEditingCourse] = useState<EditableCourseDetail | null>(null);
  const [loadingEditor, setLoadingEditor] = useState(false);
  const [savingEditor, setSavingEditor] = useState(false);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const params = new URLSearchParams();
        if (courseStatusFilter !== "all") params.set("status", courseStatusFilter);
        if (courseSchoolFilter !== "all") params.set("schoolId", courseSchoolFilter);
        if (courseSearch.trim()) params.set("q", courseSearch.trim());

        const [ov, list] = await Promise.all([
          adminRequest<OverviewPayload>("/admin/course-studio/overview"),
          adminRequest<{ courses: StudioCourseItem[] }>(
            `/admin/course-studio/courses${params.toString() ? `?${params.toString()}` : ""}`,
          ),
        ]);
        setOverview(ov);
        setCourses(list.courses);
        setError(null);
      } catch (e) {
        setError(requestErrorMessage(e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [courseStatusFilter, courseSchoolFilter, courseSearch],
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const activeSchools = useMemo(
    () => (overview?.schools ?? []).filter((s) => s.status === "active"),
    [overview],
  );

  const parsedBatchTopics = useMemo(() => {
    if (genMode === "single") {
      return singleTopic.trim() ? [singleTopic.trim()] : [];
    }
    return topicsText
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim())
      .filter((l) => l.length >= 2);
  }, [genMode, singleTopic, topicsText]);

  async function handleGenerateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (parsedBatchTopics.length === 0) {
      setError("Enter at least one course topic to generate.");
      return;
    }
    setSubmittingBatch(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminRequest<{ ok: boolean; batch: StudioBatch }>("/admin/course-studio/batches", {
        method: "POST",
        body: {
          title: batchTitle.trim() || undefined,
          ...(genMode === "single" ? { topic: singleTopic.trim() } : { topicsText }),
          schoolId: destinationSchoolId || null,
          audience,
          learningGoal: learningGoal.trim(),
          misconceptions: misconceptions.trim(),
          language,
          depth,
          category,
          difficulty,
          includeImages,
          includeAudio,
          runNow: true,
        },
      });
      const b = res.batch;
      setNotice(
        `Run finished: ${b.completedItems} of ${b.totalItems} saved as private drafts${
          b.failedItems > 0 ? ` (${b.failedItems} failed — you can retry only failed items below)` : ""
        }.`,
      );
      setSingleTopic("");
      setTopicsText("");
      setBatchTitle("");
      await loadAll(true);
    } catch (err) {
      setError(requestErrorMessage(err));
    } finally {
      setSubmittingBatch(false);
    }
  }

  async function handleRetryBatchFailed(batchId: string) {
    setRetryingId(batchId);
    setError(null);
    setNotice(null);
    try {
      const res = await adminRequest<{ ok: boolean; retriedCount: number; batch: StudioBatch }>(
        `/admin/course-studio/batches/${encodeURIComponent(batchId)}/retry-failed`,
        { method: "POST" },
      );
      setNotice(
        `Retried ${res.retriedCount} failed ${res.retriedCount === 1 ? "item" : "items"}. Completed: ${res.batch.completedItems}/${res.batch.totalItems}.`,
      );
      await loadAll(true);
    } catch (err) {
      setError(requestErrorMessage(err));
    } finally {
      setRetryingId(null);
    }
  }

  async function handleRetrySingleItem(batchId: string, itemId: string) {
    setRetryingId(itemId);
    setError(null);
    setNotice(null);
    try {
      await adminRequest(`/admin/course-studio/batches/${encodeURIComponent(batchId)}/items/${encodeURIComponent(itemId)}/retry`, {
        method: "POST",
      });
      setNotice("Retried failed course item.");
      await loadAll(true);
    } catch (err) {
      setError(requestErrorMessage(err));
    } finally {
      setRetryingId(null);
    }
  }

  async function openEditor(courseId: string) {
    setLoadingEditor(true);
    setError(null);
    try {
      const res = await adminRequest<{ course: EditableCourseDetail; audit: CourseAudit }>(
        `/admin/course-studio/courses/${encodeURIComponent(courseId)}`,
      );
      setEditingCourse({ ...res.course, audit: res.audit });
    } catch (err) {
      setError(requestErrorMessage(err));
    } finally {
      setLoadingEditor(false);
    }
  }

  async function saveEditor() {
    if (!editingCourse) return;
    setSavingEditor(true);
    setError(null);
    setNotice(null);
    try {
      await adminRequest(`/admin/course-studio/courses/${encodeURIComponent(editingCourse.id)}`, {
        method: "PATCH",
        body: {
          title: editingCourse.title,
          description: editingCourse.description,
          category: editingCourse.category,
          difficulty: editingCourse.difficulty,
          language: editingCourse.language,
          audience: editingCourse.audience,
          schoolId: editingCourse.schoolId ?? null,
          monetizationType: editingCourse.monetizationType,
          priceAmount: Number(editingCourse.priceAmount) || 0,
          certificatePriceAmount: Number(editingCourse.certificatePriceAmount) || 0,
          modules: editingCourse.modules.map((m) => ({
            id: m.id,
            title: m.title,
            summary: m.summary,
            orderIndex: m.orderIndex,
            lessons: m.lessons.map((l) => ({
              id: l.id,
              title: l.title,
              orderIndex: l.orderIndex,
              estimatedMinutes: l.estimatedMinutes,
              audioScript: l.audioScript,
            })),
          })),
        },
      });
      setNotice(`Saved edits to "${editingCourse.title}".`);
      setEditingCourse(null);
      await loadAll(true);
    } catch (err) {
      setError(requestErrorMessage(err));
    } finally {
      setSavingEditor(false);
    }
  }

  async function handleCourseAction(courseId: string, action: "approve" | "publish" | "unpublish") {
    setActionBusyId(`${courseId}:${action}`);
    setError(null);
    setNotice(null);
    try {
      await adminRequest(`/admin/course-studio/courses/${encodeURIComponent(courseId)}/${action}`, {
        method: "POST",
      });
      setNotice(
        action === "publish"
          ? 'Published course to the public catalogue as "Course by Peebee".'
          : action === "unpublish"
            ? "Moved course back to private drafts."
            : "Marked course as approved.",
      );
      await loadAll(true);
    } catch (err) {
      setError(requestErrorMessage(err));
    } finally {
      setActionBusyId(null);
    }
  }

  return (
    <SettingsPageShell
      title="Peebee Course Studio"
      description='Generate unlimited courses in single, batch, or scheduled runs, review private drafts, organize Peebee Schools, and publish explicitly as "Course by Peebee".'
      loading={loading}
    >
      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-ink">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-ink">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {overview && (
        <CourseCreationStudio
          adapter={adminCourseStudioAdapter}
          activeTab={activeTab}
          onTabChange={(id) => setActiveTab(id as StudioTab)}
          settingsHref="/settings/learn-media"
          headerAction={
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadAll(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 text-xs font-bold text-ink disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          }
          onCourseDraftReady={() => {
            setActiveTab("courses");
            setDraftsSubTab("courses");
            void loadAll(true);
          }}
          draftsTab={
            <div className="space-y-4">
              {/* Admin-only sub-tabs inside Drafts & Courses (Parity Screen 05) */}
              <div className="flex flex-wrap items-center gap-4 border-b border-[var(--border-faint)]">
                {(
                  [
                    { id: "courses", label: "Courses", icon: BookOpen },
                    { id: "voices", label: "Voices", icon: Mic, adminBadge: true },
                    { id: "schools", label: "Schools", icon: GraduationCap, adminBadge: true },
                    { id: "jobs", label: "Scheduled jobs", icon: CalendarClock, adminBadge: true },
                  ] as Array<{ id: DraftsSubTab; label: string; icon: typeof BookOpen; adminBadge?: boolean }>
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = draftsSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setDraftsSubTab(sub.id)}
                      className={`inline-flex items-center gap-1.5 border-b-2 px-1 py-2.5 text-xs font-extrabold transition sm:text-sm ${
                        active
                          ? "border-gold text-ink"
                          : "border-transparent text-ink-500 hover:text-ink"
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                      <span>{sub.label}</span>
                      {sub.adminBadge && (
                        <span className="rounded-md bg-gold/20 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#7A5E08] dark:text-[#F0CF65]">
                          Admin
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {draftsSubTab === "voices" && (
                <VoiceCloningStudio
                  apiBaseUrl={ADMIN_API_BASE}
                  getAuthHeaders={adminVoiceAuthHeaders}
                  mode="admin"
                />
              )}

              {draftsSubTab === "schools" && (
                <SchoolsTab
                  learnBaseUrl={learnBaseUrl()}
                  courses={courses}
                  onMutated={() => loadAll(true)}
                  onError={setError}
                  onNotice={setNotice}
                />
              )}

              {draftsSubTab === "jobs" && (
                <ScheduledJobsTab
                  schools={overview.schools}
                  languages={overview.options.languages}
                  onMutated={() => loadAll(true)}
                  onError={setError}
                  onNotice={setNotice}
                />
              )}

              {draftsSubTab === "courses" && (
                <div className="space-y-4">
                  <div className="flex flex-col gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500" />
                      <input
                        type="search"
                        value={courseSearch}
                        onChange={(e) => setCourseSearch(e.target.value)}
                        placeholder="Search courses"
                        className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] pl-9 pr-3 text-sm text-ink"
                      />
                    </div>
                    <Select
                      sizing="stretch"
                      value={courseSchoolFilter}
                      onValueChange={(__val) => setCourseSchoolFilter(__val)}
                      className="min-h-10 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink sm:w-44"
                    >
                      <option value="all">Visibility: All</option>
                      <option value="standalone">Standalone only</option>
                      {overview.schools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: "all", label: "All", count: overview.stats.totalCourses },
                        { id: "draft", label: "Draft", count: overview.stats.draftCount },
                        { id: "published", label: "Published", count: overview.stats.publishedCount },
                        { id: "failed", label: "Failed", count: overview.stats.failedCount },
                      ] as const
                    ).map((st) => {
                      const active = courseStatusFilter === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setCourseStatusFilter(st.id)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                            active
                              ? "bg-[#0A0A0A] text-[#E6C554] dark:bg-gold dark:text-[#0A0A0A]"
                              : "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 hover:text-ink"
                          }`}
                        >
                          <span>{st.label}</span>
                          <span className="opacity-70">{st.count}</span>
                        </button>
                      );
                    })}
                  </div>

                  {courses.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border-faint)] p-8 text-center text-sm text-ink-500">
                      No Peebee courses match this filter yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                      {courses.map((course) => {
                        const isPublished = course.status === "published" && course.visibility === "public";
                        const auditParts = [
                          course.audit.createdBy ? `Created · ${course.audit.createdBy.name}` : null,
                          course.audit.editedBy ? `Edited · ${course.audit.editedBy.name}` : null,
                          course.audit.approvedBy ? `Approved · ${course.audit.approvedBy.name}` : null,
                        ].filter(Boolean);
                        return (
                          <StudioCourseCard
                            key={course.id}
                            id={course.id}
                            title={course.title}
                            status={isPublished ? "published" : course.status}
                            visibility={course.visibility}
                            sourceLabel="AI-generated"
                            providerName={course.schoolName || course.creatorName}
                            lessonCount={course.lessonCount}
                            durationLabel={course.moduleCount ? `${course.moduleCount} modules` : null}
                            auditLine={auditParts.join(" · ") || `Updated ${new Date(course.updatedAt).toLocaleDateString()}`}
                            busy={actionBusyId?.startsWith(`${course.id}:`) ?? false}
                            onClick={() => void openEditor(course.id)}
                            onApprove={
                              !course.audit.approvedBy && course.status !== "failed"
                                ? () => void handleCourseAction(course.id, "approve")
                                : undefined
                            }
                            onReject={
                              isPublished
                                ? () => void handleCourseAction(course.id, "unpublish")
                                : undefined
                            }
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          }
          promptTab={
            <div className="space-y-6">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="admin-card p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Total Peebee Courses</p>
              <p className="mt-1 text-2xl font-black text-ink">{overview.stats.totalCourses}</p>
              <p className="text-[11px] text-ink-500">No lifetime cap</p>
            </div>
            <div className="admin-card p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Private Drafts</p>
              <p className="mt-1 text-2xl font-black text-ink">{overview.stats.draftCount}</p>
              <p className="text-[11px] text-ink-500">Hidden from public catalogue</p>
            </div>
            <div className="admin-card p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Published Live</p>
              <p className="mt-1 text-2xl font-black text-emerald-700 dark:text-emerald-400">{overview.stats.publishedCount}</p>
              <p className="text-[11px] text-ink-500">Shown as “{overview.publicAuthorLabel}”</p>
            </div>
            <div className="admin-card p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Failed / Needs Retry</p>
              <p className="mt-1 text-2xl font-black text-ink">{overview.stats.failedCount}</p>
              <p className="text-[11px] text-ink-500">{overview.stats.batchCount} recent runs</p>
            </div>
          </div>

          {/* Single & Batch Course Generator */}
          <section className="admin-card space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                  <Sparkles className="h-4 w-4 text-gold" />
                  Generate Courses (Single or Batch)
                </h2>
                <p className="text-xs text-ink-500">
                  Every generated course is saved as a <strong>private draft</strong> attributed publicly as{" "}
                  <strong>“Course by Peebee”</strong>. Staff must review and explicitly publish.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-0.5">
                <button
                  type="button"
                  onClick={() => setGenMode("single")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    genMode === "single" ? "bg-gold text-ink-gold" : "text-ink-500"
                  }`}
                >
                  Single course
                </button>
                <button
                  type="button"
                  onClick={() => setGenMode("batch")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    genMode === "batch" ? "bg-gold text-ink-gold" : "text-ink-500"
                  }`}
                >
                  Batch list
                </button>
              </div>
            </div>

            <form onSubmit={(e) => void handleGenerateSubmit(e)} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-ink">Destination</span>
                  <Select sizing="stretch" value={destinationSchoolId} onValueChange={(__val) => setDestinationSchoolId(__val)} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink">
                    <option value="">Standalone (no school)</option>
                    {activeSchools.map((s) => (
                      <option key={s.id} value={s.id}>
                        Peebee School: {s.name} ({s.publishedCourses} published)
                      </option>
                    ))}
                  </Select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-ink">Batch label (optional)</span>
                  <input
                    type="text"
                    value={batchTitle}
                    onChange={(e) => setBatchTitle(e.target.value)}
                    placeholder="e.g. Q1 Practical Business Skills"
                    className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
                  />
                </label>
              </div>

              {genMode === "single" ? (
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-ink">Course topic</span>
                  <input
                    type="text"
                    value={singleTopic}
                    onChange={(e) => setSingleTopic(e.target.value)}
                    placeholder="e.g. Small Shop Bookkeeping and Cash Flow for East African Retailers"
                    className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 text-sm text-ink"
                    required
                  />
                </label>
              ) : (
                <label className="block space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-ink">Topic list (one course topic per line)</span>
                    <span className="text-[11px] font-semibold text-ink-500">
                      {parsedBatchTopics.length} {parsedBatchTopics.length === 1 ? "topic" : "topics"} ready
                    </span>
                  </div>
                  <textarea
                    rows={5}
                    value={topicsText}
                    onChange={(e) => setTopicsText(e.target.value)}
                    placeholder={
                      "Small Shop Bookkeeping and Cash Flow\nPractical Customer Service for Growing Teams\nDigital Marketing on WhatsApp and Social Media"
                    }
                    className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 text-xs leading-relaxed text-ink"
                    required
                  />
                </label>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Audience</span>
                  <Select sizing="stretch" value={audience} onValueChange={(__val) => setAudience(__val)} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink">
                    {AUDIENCE_PROFILES.map((p) => (
                      <option key={p.id} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </Select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Depth</span>
                  <Select sizing="stretch" value={depth} onValueChange={(__val) => setDepth(__val as CourseDepth)} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink">
                    {DEPTH_OPTIONS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label} — {d.hint}
                      </option>
                    ))}
                  </Select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Language</span>
                  <Select sizing="stretch" value={language} onValueChange={(__val) => setLanguage(__val)} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink">
                    {(overview.options.languages.length > 0 ? overview.options.languages : ["English", "Luganda", "Swahili"]).map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </Select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Category &amp; Level</span>
                  <div className="flex gap-1.5">
                    <Select sizing="stretch" value={category} onValueChange={(__val) => setCategory(__val)} className="min-h-10 w-3/5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2 text-xs font-semibold text-ink">
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                    <Select sizing="stretch" value={difficulty} onValueChange={(__val) => setDifficulty(__val)} className="min-h-10 w-2/5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2 text-xs font-semibold text-ink">
                      {DIFFICULTIES.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </Select>
                  </div>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                    Learning goal (optional)
                  </span>
                  <input
                    type="text"
                    value={learningGoal}
                    onChange={(e) => setLearningGoal(e.target.value)}
                    placeholder="What should learners be able to do after finishing?"
                    className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                    Common misconceptions to address (optional)
                  </span>
                  <input
                    type="text"
                    value={misconceptions}
                    onChange={(e) => setMisconceptions(e.target.value)}
                    placeholder="Mistakes or myths the course should clear up"
                    className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-faint)] pt-4">
                <div className="flex flex-wrap items-center gap-5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
                    <Switch checked={includeImages} onChange={(e) => setIncludeImages(e.target.checked)} />
                    <span>Generate cover &amp; slide visuals</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
                    <Switch checked={includeAudio} onChange={(e) => setIncludeAudio(e.target.checked)} />
                    <span>Pre-synthesize TTS audio</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submittingBatch || parsedBatchTopics.length === 0}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-extrabold text-ink-gold transition active:scale-[0.98] disabled:opacity-50"
                >
                  {submittingBatch ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
                  <span>
                    {submittingBatch
                      ? "Generating drafts…"
                      : parsedBatchTopics.length > 1
                        ? `Generate ${parsedBatchTopics.length} Private Drafts`
                        : "Generate Private Draft"}
                  </span>
                </button>
              </div>
            </form>
          </section>

          {/* Recent Batches with Per-Course Progress & Retry Failed */}
          {overview.batches.length > 0 && (
            <section className="admin-card space-y-4 p-5">
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                  <Layers className="h-4 w-4 text-gold" />
                  Recent Generation Runs ({overview.batches.length})
                </h2>
                <p className="text-xs text-ink-500">
                  Per-course progress is persisted. Failed items never block successful ones and can be retried without duplicating completed drafts.
                </p>
              </div>

              <div className="space-y-3">
                {overview.batches.map((batch) => {
                  const pct = Math.round((batch.completedItems / Math.max(1, batch.totalItems)) * 100);
                  return (
                    <div
                      key={batch.id}
                      className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-extrabold text-ink">{batch.title}</span>
                            <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusBadgeCls(batch.status)}`}>
                              {batch.status}
                            </span>
                            <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[10px] font-bold text-ink">
                              {batch.schoolName ? `School: ${batch.schoolName}` : "Standalone"}
                            </span>
                          </div>
                          <p className="text-[11px] text-ink-500">
                            {batch.completedItems}/{batch.totalItems} completed · {batch.failedItems} failed · {batch.language} · {batch.depth}
                            {batch.createdByAdmin ? ` · Started by ${batch.createdByAdmin.name}` : ""}
                          </p>
                        </div>

                        {batch.failedItems > 0 && (
                          <button
                            type="button"
                            disabled={retryingId === batch.id}
                            onClick={() => void handleRetryBatchFailed(batch.id)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                          >
                            {retryingId === batch.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            <span>Retry failed ({batch.failedItems})</span>
                          </button>
                        )}
                      </div>

                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                        <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${pct}%` }} />
                      </div>

                      <div className="divide-y divide-[var(--border-faint)] rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))]">
                        {batch.items.map((item) => (
                          <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-ink">
                                  {item.position + 1}. {item.courseTitle || item.topic}
                                </span>
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadgeCls(item.status)}`}>
                                  {item.status}
                                </span>
                                {item.attempts > 1 && (
                                  <span className="text-[10px] text-ink-500">Attempt #{item.attempts}</span>
                                )}
                              </div>
                              {item.errorMessage && (
                                <p className="text-[11px] font-medium text-red-600 dark:text-red-400">{item.errorMessage}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {item.courseId && item.status === "completed" && (
                                <>
                                  <a
                                    href={`${learnBaseUrl()}/play/${encodeURIComponent(item.courseId)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-faint)] px-2.5 text-[11px] font-bold text-ink"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    <span>Preview</span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => void openEditor(item.courseId!)}
                                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-faint)] px-2.5 text-[11px] font-bold text-ink"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    <span>Edit</span>
                                  </button>
                                </>
                              )}
                              {item.status === "failed" && (
                                <button
                                  type="button"
                                  disabled={retryingId === item.id}
                                  onClick={() => void handleRetrySingleItem(batch.id, item.id)}
                                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 text-[11px] font-bold text-ink disabled:opacity-50"
                                >
                                  {retryingId === item.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <RotateCcw className="h-3 w-3" />
                                  )}
                                  <span>Retry</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Peebee Courses Library (Drafts & Published) */}
          <section className="admin-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                  <BookOpen className="h-4 w-4 text-gold" />
                  Peebee Courses ({courses.length})
                </h2>
                <p className="text-xs text-ink-500">
                  Publicly attributed as <strong>“Course by Peebee”</strong>. Staff audit trail is visible only inside Admin.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-500" />
                  <input
                    type="search"
                    value={courseSearch}
                    onChange={(e) => setCourseSearch(e.target.value)}
                    placeholder="Search courses…"
                    className="min-h-9 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] pl-8 pr-3 text-xs text-ink"
                  />
                </div>
                <Select sizing="stretch" value={courseSchoolFilter} onValueChange={(__val) => setCourseSchoolFilter(__val)} className="min-h-9 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-xs font-semibold text-ink">
                  <option value="all">All destinations</option>
                  <option value="standalone">Standalone only</option>
                  {overview.schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(["all", "draft", "published", "failed"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setCourseStatusFilter(st)}
                  className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${
                    courseStatusFilter === st
                      ? "bg-gold text-ink-gold"
                      : "border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
                  }`}
                >
                  {st === "draft" ? "Private drafts" : st}
                </button>
              ))}
            </div>

            {courses.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-faint)] p-8 text-center text-xs text-ink-500">
                No Peebee courses match this filter yet. Generate a single course or batch above.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-faint)]">
                {courses.map((course) => {
                  const isPublished = course.status === "published" && course.visibility === "public";
                  return (
                    <div key={course.id} className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${statusBadgeCls(course.status, course.visibility)}`}>
                            {isPublished ? "Published" : course.status === "failed" ? "Failed" : "Private Draft"}
                          </span>
                          <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[10px] font-bold text-ink">
                            {course.schoolName ? `School: ${course.schoolName}` : "Standalone"}
                          </span>
                          <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[10px] font-semibold text-ink-500">
                            {course.category} · {course.language} · {course.moduleLength}
                          </span>
                        </div>

                        <p className="text-sm font-extrabold text-ink">{course.title}</p>
                        <p className="line-clamp-2 text-xs text-ink-500">{course.description || course.promptTopic}</p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-500">
                          <span className="font-semibold text-ink">Public byline: {course.creatorName}</span>
                          <span>
                            {course.moduleCount} modules · {course.lessonCount} lessons
                          </span>
                          <span>
                            {course.monetizationType === "paid" && course.priceAmount > 0
                              ? `${course.currency} ${course.priceAmount.toLocaleString("en-UG")}`
                              : "Free"}
                          </span>
                          {course.audit.createdBy && <span>Created: {course.audit.createdBy.name}</span>}
                          {course.audit.editedBy && <span>Edited: {course.audit.editedBy.name}</span>}
                          {course.audit.approvedBy && (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <ShieldCheck className="h-3 w-3" />
                              Approved: {course.audit.approvedBy.name}
                            </span>
                          )}
                          {course.audit.publishedBy && <span>Published: {course.audit.publishedBy.name}</span>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`${learnBaseUrl()}/play/${encodeURIComponent(course.id)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Preview</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void openEditor(course.id)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        {!course.audit.approvedBy && course.status !== "failed" && (
                          <button
                            type="button"
                            disabled={actionBusyId === `${course.id}:approve`}
                            onClick={() => void handleCourseAction(course.id, "approve")}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-bold text-emerald-700 dark:text-emerald-300 disabled:opacity-50"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Approve</span>
                          </button>
                        )}
                        {isPublished ? (
                          <button
                            type="button"
                            disabled={actionBusyId === `${course.id}:unpublish`}
                            onClick={() => void handleCourseAction(course.id, "unpublish")}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink disabled:opacity-50"
                          >
                            <EyeOff className="h-3.5 w-3.5" />
                            <span>Unpublish</span>
                          </button>
                        ) : (
                          course.status !== "failed" && (
                            <button
                              type="button"
                              disabled={actionBusyId === `${course.id}:publish`}
                              onClick={() => void handleCourseAction(course.id, "publish")}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Publish</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
          }
        />
      )}

      {/* Course Editor Modal */}
      {(loadingEditor || editingCourse) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 shadow-2xl">
            {loadingEditor || !editingCourse ? (
              <div className="flex items-center gap-2 py-8 text-sm text-ink-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading course editor…
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black text-ink">Edit Peebee Course</h3>
                    <p className="text-xs text-ink-500">
                      Public author is locked to <strong>“Course by Peebee”</strong>. Saving edits does not publish drafts automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingCourse(null)}
                    className="rounded-xl p-2 text-ink-500 hover:bg-[rgb(var(--surface-muted))]"
                    aria-label="Close editor"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-bold text-ink">Title</span>
                    <input
                      type="text"
                      value={editingCourse.title}
                      onChange={(e) => setEditingCourse({ ...editingCourse, title: e.target.value })}
                      className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm font-semibold text-ink"
                    />
                  </label>

                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-bold text-ink">Description</span>
                    <textarea
                      rows={3}
                      value={editingCourse.description}
                      onChange={(e) => setEditingCourse({ ...editingCourse, description: e.target.value })}
                      className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 text-xs text-ink"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-ink">Destination School</span>
                    <Select sizing="stretch" value={editingCourse.schoolId || ""} onValueChange={(__val) => setEditingCourse({ ...editingCourse, schoolId: __val || null })} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink">
                      <option value="">Standalone (no school)</option>
                      {activeSchools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-ink">Category</span>
                    <input
                      type="text"
                      value={editingCourse.category}
                      onChange={(e) => setEditingCourse({ ...editingCourse, category: e.target.value })}
                      className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-ink">Pricing model</span>
                    <Select sizing="stretch" value={editingCourse.monetizationType} onValueChange={(__val) => setEditingCourse({ ...editingCourse, monetizationType: __val as MonetizationType })} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink">
                      <option value="free">Free</option>
                      <option value="paid">Paid individual course</option>
                      <option value="certificate_paid">Free study · Paid certificate</option>
                    </Select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-ink">Individual price (UGX)</span>
                    <input
                      type="number"
                      min={0}
                      value={editingCourse.priceAmount}
                      onChange={(e) => setEditingCourse({ ...editingCourse, priceAmount: Number(e.target.value) || 0 })}
                      className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
                    />
                  </label>
                </div>

                {editingCourse.modules.length > 0 && (
                  <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
                    <p className="text-xs font-extrabold text-ink">Modules &amp; Lessons</p>
                    <div className="space-y-2">
                      {editingCourse.modules.map((mod, mi) => (
                        <div key={mod.id} className="space-y-2 rounded-2xl border border-[var(--border-faint)] p-3">
                          <input
                            type="text"
                            value={mod.title}
                            onChange={(e) => {
                              const next = [...editingCourse.modules];
                              next[mi] = { ...mod, title: e.target.value };
                              setEditingCourse({ ...editingCourse, modules: next });
                            }}
                            className="min-h-9 w-full rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-xs font-bold text-ink"
                          />
                          <div className="space-y-1.5 pl-3">
                            {mod.lessons.map((les, li) => (
                              <input
                                key={les.id}
                                type="text"
                                value={les.title}
                                onChange={(e) => {
                                  const next = [...editingCourse.modules];
                                  const nextLessons = [...mod.lessons];
                                  nextLessons[li] = { ...les, title: e.target.value };
                                  next[mi] = { ...mod, lessons: nextLessons };
                                  setEditingCourse({ ...editingCourse, modules: next });
                                }}
                                className="min-h-8 w-full rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 text-xs text-ink"
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 border-t border-[var(--border-faint)] pt-4">
                  <button
                    type="button"
                    onClick={() => setEditingCourse(null)}
                    className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-faint)] px-4 text-xs font-bold text-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingEditor}
                    onClick={() => void saveEditor()}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-5 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                  >
                    {savingEditor ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    <span>Save changes</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </SettingsPageShell>
  );
}
