"use client";

import { EDUCATION_STREAMS, type EducationStream, type FeeInvoice, type LearnEnrollment, type LearnStudioCourseSummary, type LearnerBadge, type LearnerLesson, type TvDevice } from "@peebee/shared";
import { CourseCard as SharedCourseCard, CourseGlassBadge } from "@peebee/shared/course-card";
import { LearnOneFormModal } from "@peebee/shared/learn-one-form-studio";
import { SharedMyCoursesLibrary } from "@peebee/shared/my-courses-library";
import { LearnThumb } from "@peebee/shared/learn-thumb";
import {
  ArrowRight,
  Award,
  Backpack,
  BookOpen,
  ChevronRight,
  GraduationCap,
  Hammer,
  Landmark,
  MessageSquare,
  Play,
  Radio,
  Receipt,
  Sparkles,
  Sprout,
  Trophy,
  Tv,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { homeFont } from "../../components/home/home-font";
import { FilterSearchBar, FilterSearchDock } from "../../components/learn/FilterSearchBar";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

type CatalogCourse = Awaited<ReturnType<typeof api.getCatalogCourses>>["courses"][number];
type HomeConfig = Awaited<ReturnType<typeof api.getCatalogHomeConfig>>["home"];

/** Used until (or unless) Admin's home settings load, so the screen never waits on them. */
const DEFAULT_HOME: HomeConfig = { progress: true, tools: true, freeRail: true, railSize: 8, tv: true, certificates: true, fees: true, live: true, trialClasses: true };

const ugx = (n: number) => (n > 0 ? `UGX ${n.toLocaleString("en-UG")}` : "Free");
const LEARN_STUDIO_URL = process.env.NEXT_PUBLIC_LEARN_URL ?? "https://learn.peebee.online";
const HOME_RATIO = "16 / 10";

const LEVELS: { id: EducationStream; label: string; blurb: string; icon: LucideIcon }[] = [
  { id: "skills", label: "Skills", blurb: "Practical trades", icon: Hammer },
  { id: "sprouts", label: "Sprouts", blurb: "Ages 3–6", icon: Sprout },
  { id: "foundations", label: "Basics", blurb: "Primary", icon: Backpack },
  { id: "academy", label: "Academy", blurb: "Secondary", icon: Landmark },
  { id: "compass", label: "Campus", blurb: "University & college", icon: GraduationCap },
];

function greeting(name: string | undefined) {
  const hour = new Date().getHours();
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = name?.trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

function nextLesson(modules: { lessons: LearnerLesson[] }[]): LearnerLesson | null {
  for (const m of modules) for (const l of m.lessons) if (!l.completed && !l.locked) return l;
  return null;
}

type Hero = {
  enrollment: LearnEnrollment;
  others: number;
  next: LearnerLesson | null;
  liveNow: LearnerLesson | null;
};

function ProgressRing({ percent }: { percent: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="ln-ring" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Course progress">
      <svg viewBox="0 0 64 64" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="5.5" stroke="rgba(255,255,255,0.18)" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="5.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - percent / 100)}
          className="stroke-gold transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none"
        />
      </svg>
      <span>{percent}%</span>
    </div>
  );
}

function ContinueHero({ hero }: { hero: Hero }) {
  const { enrollment: e, next, others } = hero;
  const href = next ? `/learn/course/${e.courseId}/lesson/${next.id}` : `/learn/course/${e.courseId}`;
  return (
    <section className="ln-active-card" aria-label="Continue learning">
      <div className="ln-active-top">
        <ProgressRing percent={e.progressPercent} />
        <div className="ln-active-meta">
          <small>{e.schoolName}</small>
          <h2>{e.title}</h2>
          <p>
            {e.completedLessons} of {e.lessonCount} lessons done
            {others > 0 ? ` · +${others} more` : ""}
          </p>
        </div>
      </div>
      {next && (
        <div className="ln-upnext">
          <div className="ln-upnext-copy">
            <small>Up next{next.durationMinutes > 0 ? ` · ${next.durationMinutes} min` : ""}</small>
            <strong>{next.title}</strong>
          </div>
          <Play size={18} className="shrink-0 text-gold" aria-hidden />
        </div>
      )}
      <Link href={href} className="ph-primary">
        {e.progressPercent === 0 ? "Start course" : next ? "Resume lesson" : "Open course"} <ArrowRight size={18} aria-hidden />
      </Link>
    </section>
  );
}

function UrgentBanner({ live, dueCount }: { live: { courseId: string; lesson: LearnerLesson } | null; dueCount: number }) {
  if (live) {
    return (
      <Link href={`/learn/course/${live.courseId}/lesson/${live.lesson.id}`} role="status" className="ln-alert-row">
        <span className="ln-live-dot" aria-hidden />
        <span className="ln-alert-copy">
          <strong>{live.lesson.title}</strong>
          <small>Live lesson open now</small>
        </span>
        <span className="ln-pill-gold">Join</span>
      </Link>
    );
  }
  if (dueCount > 0) {
    return (
      <Link href="/learn/my" role="status" className="ln-alert-row">
        <span className="ph-icon-chip" aria-hidden>
          <Receipt size={20} />
        </span>
        <span className="ln-alert-copy">
          <strong>
            {dueCount} school fee{dueCount === 1 ? "" : "s"} due
          </strong>
          <small>Pay safely from your Peebee wallet</small>
        </span>
        <span className="ln-pill-gold">Pay</span>
      </Link>
    );
  }
  return null;
}

function ProgressStrip({ badges }: { badges: LearnerBadge[] }) {
  const earned = badges.filter((b) => b.awardedAt);
  const next = badges.find((b) => !b.awardedAt);
  return (
    <Link href="/learn/certificates" className="ln-alert-row is-quiet">
      <span className="ph-icon-chip" aria-hidden>
        <Trophy size={20} />
      </span>
      <span className="ln-alert-copy">
        <strong>
          {earned.length} of {badges.length} badges earned
        </strong>
        <small>{next ? `Next: ${next.title}` : "You have earned every badge"}</small>
      </span>
      <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
    </Link>
  );
}

function JoinLiveClass({ showTrials }: { showTrials: boolean }) {
  const router = useRouter();
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [trials, setTrials] = useState<{ code: string; title: string }[]>([]);

  useEffect(() => {
    if (!showTrials) return;
    let cancelled = false;
    api
      .classroomTrial()
      .then((res) => !cancelled && setTrials(res.classes))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [showTrials]);

  const open = useCallback((code: string) => router.push(`/learn/live?code=${code}`), [router]);

  function setAt(i: number, value: string) {
    const clean = value.replace(/\D/g, "");
    const next = [...digits];
    if (clean.length > 1) {
      clean.slice(0, 6).split("").forEach((d, k) => (next[k] = d));
      setDigits(next);
      const last = Math.min(clean.length, 6) - 1;
      refs.current[Math.min(last + 1, 5)]?.focus();
      if (next.every(Boolean)) open(next.join(""));
      return;
    }
    next[i] = clean;
    setDigits(next);
    if (clean && i < 5) refs.current[i + 1]?.focus();
    if (next.every(Boolean)) open(next.join(""));
  }

  return (
    <section aria-labelledby="join-h" className="ln-section">
      <div className="ln-section-head">
        <h2 id="join-h">Join a live class</h2>
        <Link href="/learn/live" className="ln-see-all">
          Open lobby
        </Link>
      </div>
      <div className="ln-card">
        <div className="flex items-center gap-3">
          <span className="ph-icon-chip" aria-hidden>
            <Radio size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <strong className="block text-base font-bold text-ink">Enter class code</strong>
            <small className="block text-xs text-ink-500">6-digit code on your tutor&apos;s screen</small>
          </div>
        </div>
        <div className="field-box ln-code-box" role="group" aria-label="Class code">
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                refs.current[i] = el;
              }}
              value={d}
              inputMode="numeric"
              autoComplete={i === 0 ? "one-time-code" : "off"}
              maxLength={6}
              placeholder="•"
              aria-label={`Digit ${i + 1}`}
              onChange={(e) => setAt(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Backspace" && !digits[i] && i > 0) refs.current[i - 1]?.focus();
              }}
            />
          ))}
        </div>
        {trials.length > 0 && (
          <button type="button" onClick={() => open(trials[0].code)} className="ph-secondary !min-h-[48px] !text-[15px]">
            <Sparkles size={17} aria-hidden /> Try a practice class
          </button>
        )}
      </div>
    </section>
  );
}

function CourseCard({ course }: { course: CatalogCourse }) {
  const href = `/learn/course/${course.id}`;
  const isPaid = course.priceUgx > 0;
  return (
    <SharedCourseCard
      href={href}
      title={course.title}
      coverNode={
        <LearnThumb
          src={api.learnArtUrl("course", course.id)}
          ratio="16 / 9"
          className="h-full w-full"
        />
      }
      badge={course.schoolName}
      topRightBadges={
        <CourseGlassBadge tone={isPaid ? "gold" : "green"}>
          {ugx(course.priceUgx)}
        </CourseGlassBadge>
      }
      metaLeft={
        <>
          {course.lessonCount} {course.lessonCount === 1 ? "lesson" : "lessons"}
        </>
      }
      footer={
        <div className="flex flex-nowrap items-center justify-between gap-2">
          <span className="truncate text-xs font-extrabold text-ink">
            {ugx(course.priceUgx)}
          </span>
          <Link
            href={href}
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl bg-gold px-3 text-xs font-extrabold text-ink-gold shadow-sm transition hover:brightness-95 active:scale-[0.97]"
          >
            <Play className="h-3 w-3 shrink-0 fill-current" aria-hidden />
            <span>Study</span>
          </Link>
        </div>
      }
    />
  );
}

function LearnHome() {
  const router = useRouter();
  const { user } = useAuth();
  const [courses, setCourses] = useState<CatalogCourse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<HomeConfig>(DEFAULT_HOME);
  const [enrollments, setEnrollments] = useState<LearnEnrollment[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [invoices, setInvoices] = useState<FeeInvoice[]>([]);
  const [badges, setBadges] = useState<LearnerBadge[]>([]);
  const [certCount, setCertCount] = useState(0);
  const [tvs, setTvs] = useState<TvDevice[]>([]);
  const [hero, setHero] = useState<Hero | null>(null);
  const [hello, setHello] = useState("Learn");
  const [createOpen, setCreateOpen] = useState(false);
  const [aiCreatedCourses, setAiCreatedCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [aiEnrolledCourses, setAiEnrolledCourses] = useState<LearnStudioCourseSummary[]>([]);

  const reloadAiCourses = useCallback(async () => {
    try {
      const res = await api.learnStudioMyCourses();
      setAiCreatedCourses(res.created);
      setAiEnrolledCourses(res.enrolled);
    } catch {
      /* signed out or offline */
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setAiCreatedCourses([]);
      setAiEnrolledCourses([]);
      return;
    }
    void reloadAiCourses();
  }, [user, reloadAiCourses]);

  const searchParams = useSearchParams();
  const asked = searchParams.get("stream");
  const stream: EducationStream | "all" = EDUCATION_STREAMS.some((s) => s.id === asked) ? (asked as EducationStream) : "all";
  const [school, setSchool] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<"free" | "all" | null>(() => (asked === "free" ? "free" : null));

  useEffect(() => {
    setSchool(null);
    if (stream !== "all") setOnly(null);
  }, [stream]);

  useEffect(() => setHello(greeting(user?.name)), [user?.name]);

  useEffect(() => {
    let cancelled = false;
    api
      .getCatalogCourses()
      .then((res) => !cancelled && setCourses(res.courses))
      .catch((err) => {
        if (cancelled) return;
        setCourses([]);
        setError(errorMessage(err));
      });
    api
      .getCatalogHomeConfig()
      .then((res) => !cancelled && setConfig(res.home))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .learnEnrollments()
      .then(async (res) => {
        if (cancelled) return;
        setEnrollments(res.enrollments);
        const open = res.enrollments.filter((e) => e.progressPercent < 100);
        const pick = open.find((e) => e.progressPercent > 0) ?? open[0] ?? res.enrollments[0];
        if (!pick) return;
        const others = res.enrollments.length - 1;
        setHero({ enrollment: pick, others, next: null, liveNow: null });
        try {
          const detail = await api.learnCourse(pick.courseId);
          if (cancelled) return;
          const lessons = detail.course.modules.flatMap((m) => m.lessons);
          setHero({
            enrollment: pick,
            others,
            next: nextLesson(detail.course.modules),
            liveNow: lessons.find((l) => l.live?.joinOpen && !l.completed && !l.locked) ?? null,
          });
        } catch {
          /* Hero works without next lesson details */
        }
      })
      .catch(() => {
        if (cancelled) return;
        setEnrollments([]);
        setSignedOut(true);
      });
    api.learnInvoices().then((r) => !cancelled && setInvoices(r.invoices)).catch(() => undefined);
    api.learnBadges().then((r) => !cancelled && r.enabled && setBadges(r.badges)).catch(() => undefined);
    api.learnCertificates().then((r) => !cancelled && setCertCount(r.certificates.length)).catch(() => undefined);
    api.tvDevices().then((r) => !cancelled && setTvs(r.devices)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const pickStream = useCallback(
    (s: EducationStream | "all") => {
      router.replace(s === "all" ? "/learn" : `/learn?stream=${s}`, { scroll: false });
      setSchool(null);
      setOnly(null);
    },
    [router],
  );

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of courses ?? []) out[c.stream] = (out[c.stream] ?? 0) + 1;
    return out;
  }, [courses]);

  const freeAll = useMemo(() => (courses ?? []).filter((c) => c.priceUgx === 0), [courses]);
  const freePreview = useMemo(() => freeAll.slice(0, Math.min(config.railSize, 4)), [freeAll, config.railSize]);
  const newest = useMemo(() => {
    const shown = new Set(config.freeRail ? freePreview.map((c) => c.id) : []);
    return (courses ?? []).filter((c) => !shown.has(c.id)).slice(0, config.railSize);
  }, [courses, config.railSize, config.freeRail, freePreview]);

  const inStream = useMemo(() => (courses ?? []).filter((c) => stream === "all" || c.stream === stream), [courses, stream]);

  const schools = useMemo(() => {
    const map = new Map<string, { id: string; slug: string; name: string; count: number }>();
    for (const c of inStream) {
      const entry = map.get(c.schoolSlug) ?? { id: c.schoolId, slug: c.schoolSlug, name: c.schoolName, count: 0 };
      entry.count += 1;
      map.set(c.schoolSlug, entry);
    }
    return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [inStream]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inStream.filter(
      (c) =>
        (!school || c.schoolSlug === school) &&
        (only !== "free" || c.priceUgx === 0) &&
        (!q || [c.title, c.summary, c.schoolName, c.className, c.classLevel].some((t) => t.toLowerCase().includes(q))),
    );
  }, [inStream, school, query, only]);

  const browsing = stream !== "all" || query.trim() !== "" || only !== null;
  const activeTab = only === "free" ? "free" : stream !== "all" ? stream : "all";
  const filterTabs = useMemo(
    () => [
      { id: "free", label: `Free (${freeAll.length})` },
      { id: "all", label: `All (${courses?.length ?? 0})` },
      ...LEVELS.map((l) => ({ id: l.id, label: `${l.label} (${counts[l.id] ?? 0})` })),
    ],
    [freeAll.length, courses?.length, counts],
  );

  const dueInvoices = invoices.filter((i) => i.status === "unpaid" || i.status === "partial");
  const dueTotal = dueInvoices.reduce((sum, i) => sum + i.balanceUgx, 0);
  const newLearner = enrollments !== null && enrollments.length === 0;
  const linkedTv = tvs[0];
  const showTools = config.tools && !signedOut;

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">{browsing || newLearner || signedOut ? "Learn" : hello}</h1>
      </header>

      {browsing ? (
        <>
          <FilterSearchDock>
            <FilterSearchBar
              tabs={filterTabs}
              activeId={activeTab}
              onSelect={(id) => {
              if (id === "free") {
                router.replace("/learn", { scroll: false });
                setOnly("free");
                setSchool(null);
              } else if (id === "all") {
                router.replace("/learn", { scroll: false });
                setOnly("all");
                setSchool(null);
              } else {
                pickStream(id as EducationStream);
              }
              }}
              query={query}
              onQueryChange={setQuery}
              placeholder="Search courses, schools or subjects"
              ariaLabel="Filter courses"
              searchAriaLabel="Search courses"
            />
          </FilterSearchDock>

          {schools.length > 1 && (
            <div role="tablist" aria-label="Schools" className="ln-seg-track">
              <button
                type="button"
                role="tab"
                aria-selected={school === null}
                onClick={() => setSchool(null)}
                className={`ln-seg-tab ${school === null ? "is-on" : ""}`}
              >
                All schools
              </button>
              {schools.map((s) => (
                <button
                  key={s.slug}
                  type="button"
                  role="tab"
                  aria-selected={school === s.slug}
                  onClick={() => setSchool(school === s.slug ? null : s.slug)}
                  className={`ln-seg-tab ${school === s.slug ? "is-on" : ""}`}
                >
                  {s.name} ({s.count})
                </button>
              ))}
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
              {error}
            </p>
          )}

          <section aria-labelledby="browse-h" className="ln-section">
            <div className="ln-section-head">
              <h2 id="browse-h">
                {stream !== "all" ? `${LEVELS.find((l) => l.id === stream)?.label ?? "Level"} courses` : only === "free" ? "Free courses" : "All courses"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setSchool(null);
                  setOnly(null);
                  router.replace("/learn", { scroll: false });
                }}
                className="ln-see-all"
              >
                Back to Learn
              </button>
            </div>

            {courses === null ? (
              <div className="ln-grid-2">
                <div className="ph-skeleton h-48" />
                <div className="ph-skeleton h-48" />
              </div>
            ) : visible.length === 0 ? (
              <div className="ph-empty">
                <span className="ph-icon-chip" aria-hidden>
                  <BookOpen size={22} />
                </span>
                <strong className="text-base font-bold text-ink">{courses.length === 0 ? "No courses are published yet" : "No courses match"}</strong>
                <p className="max-w-xs text-sm text-ink-500">
                  {courses.length === 0 ? "When schools and tutors publish courses they appear here." : "Try another level, school, or search term."}
                </p>
              </div>
            ) : (
              <div className="ln-grid-2">
                {visible.map((c) => (
                  <CourseCard key={c.id} course={c} />
                ))}
              </div>
            )}
          </section>
        </>
      ) : (
        <>
          <UrgentBanner live={hero?.liveNow ? { courseId: hero.enrollment.courseId, lesson: hero.liveNow } : null} dueCount={dueInvoices.length} />

          {enrollments === null ? (
            <div className="ph-skeleton ph-hero-skeleton" aria-label="Loading learning status" />
          ) : hero ? (
            <ContinueHero hero={hero} />
          ) : (
            <section className="ph-hero ph-hero--photographic" aria-label="Explore Peebee Learn">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/home-screensaver/learn-hero.webp" alt="" fetchPriority="high" />
              <div className="ph-hero-shade" />
              <div className="ph-hero-copy">
                <h2>Learn something useful today</h2>
                <p className="ph-hero-reason">Skills, school subjects, and live classes.</p>
              </div>
              <button type="button" onClick={() => setOnly("all")} className="ph-primary">
                Explore courses
              </button>
            </section>
          )}

          {config.progress && hero && badges.length > 0 && <ProgressStrip badges={badges} />}

          <section aria-labelledby="ai-course-h" className="ln-section">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="ln-card w-full text-left transition hover:border-gold"
            >
              <div className="flex items-center gap-3">
                <span className="ph-icon-chip is-gold" aria-hidden>
                  <Sparkles size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 id="ai-course-h" className="text-base font-bold text-ink">
                    Create a course with AI
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Write what you want to study and AI creates the entire course.
                  </p>
                </div>
                <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
              </div>
              <span className="ph-primary">
                Start creating <ArrowRight size={18} aria-hidden />
              </span>
            </button>
          </section>

          {aiCreatedCourses.length > 0 || aiEnrolledCourses.length > 0 ? (
            <section className="ln-section">
              <SharedMyCoursesLibrary
                api={api}
                createdCourses={aiCreatedCourses}
                enrolledCourses={aiEnrolledCourses}
                currentUserId={user?.id}
                playHref={(id) => `/learn/play/${encodeURIComponent(id)}`}
                shareBasePath="/learn/play"
                onRefresh={reloadAiCourses}
                layout="carousel"
                maxItems={5}
                seeAllHref="/learn/ai-courses"
              />
            </section>
          ) : (
            <section className="ln-section">
              <div className="ln-section-head">
                <h2>AI Courses</h2>
                <Link href="/learn/ai-courses" className="ln-see-all">
                  Browse library
                </Link>
              </div>
              <Link
                href="/learn/ai-courses"
                className="flex items-center justify-between gap-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-sm transition hover:border-gold"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-base font-extrabold text-ink">Global AI Course Library</p>
                  <p className="text-xs text-ink-500">
                    Study public AI courses created and shared by other Peebee learners.
                  </p>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 text-gold" aria-hidden />
              </Link>
            </section>
          )}

          <section aria-labelledby="levels-h" className="ln-section">
            <div className="ln-section-head">
              <h2 id="levels-h">Choose your level</h2>
              <button type="button" onClick={() => setOnly("all")} className="ln-see-all">
                See all
              </button>
            </div>
            <div className="ln-grid-2">
              {LEVELS.map((l) => {
                const Icon = l.icon;
                const n = counts[l.id] ?? 0;
                return (
                  <button key={l.id} type="button" onClick={() => pickStream(l.id)} className="ln-tile">
                    <span className="ph-icon-chip" aria-hidden>
                      <Icon size={21} strokeWidth={2} />
                    </span>
                    <span className="ln-tile-copy">
                      <strong>{l.label}</strong>
                      <small>{n > 0 ? `${n} ${n === 1 ? "course" : "courses"}` : l.blurb}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {showTools && (
            <section aria-labelledby="tools-h" className="ln-section">
              <h2 id="tools-h" className="ln-section-title">
                Your learning
              </h2>
              <div className="ln-grid-2">
                <Link href="/learn/my" className="ln-tile">
                  <span className="ph-icon-chip" aria-hidden>
                    <BookOpen size={21} strokeWidth={2} />
                  </span>
                  <span className="ln-tile-copy">
                    <strong>My courses</strong>
                    <small>{enrollments && enrollments.length > 0 ? `${enrollments.length} joined` : "Pick your first"}</small>
                  </span>
                </Link>
                {config.certificates && (
                  <Link href="/learn/certificates" className="ln-tile">
                    <span className="ph-icon-chip" aria-hidden>
                      <Award size={21} strokeWidth={2} />
                    </span>
                    <span className="ln-tile-copy">
                      <strong>Certificates</strong>
                      <small>{certCount > 0 ? `${certCount} earned` : "Earn your first"}</small>
                    </span>
                  </Link>
                )}
                {config.tv && (
                  <Link href="/learn/tv" className="ln-tile">
                    <span className="ph-icon-chip" aria-hidden>
                      <Tv size={21} strokeWidth={2} />
                    </span>
                    <span className="ln-tile-copy">
                      <strong>Watch on TV</strong>
                      <small>{linkedTv ? linkedTv.name : "Link with QR"}</small>
                    </span>
                  </Link>
                )}
                {config.fees && (
                  <Link href="/learn/my" className="ln-tile">
                    <span className="ph-icon-chip" aria-hidden>
                      <Receipt size={21} strokeWidth={2} />
                    </span>
                    <span className="ln-tile-copy">
                      <strong>Fees</strong>
                      <small>{dueTotal > 0 ? `${ugx(dueTotal)} due` : "Nothing due"}</small>
                    </span>
                  </Link>
                )}
              </div>
            </section>
          )}

          {config.live && <JoinLiveClass showTrials={config.trialClasses} />}

          {error && (
            <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
              {error}
            </p>
          )}

          {courses === null ? (
            <div className="ln-grid-2">
              <div className="ph-skeleton h-48" />
              <div className="ph-skeleton h-48" />
            </div>
          ) : (
            <>
              {config.freeRail && freePreview.length > 0 && (
                <section aria-labelledby="free-h" className="ln-section">
                  <div className="ln-section-head">
                    <h2 id="free-h">Free to start</h2>
                    <button type="button" onClick={() => setOnly("free")} className="ln-see-all">
                      See all
                    </button>
                  </div>
                  <div className="ln-grid-2">
                    {freePreview.map((c) => (
                      <CourseCard key={c.id} course={c} />
                    ))}
                  </div>
                </section>
              )}

              {newest.length > 0 && (
                <section aria-labelledby="new-h" className="ln-section">
                  <div className="ln-section-head">
                    <h2 id="new-h">New on Learn</h2>
                    <button type="button" onClick={() => setOnly("all")} className="ln-see-all">
                      See all
                    </button>
                  </div>
                  <div className="ln-grid-2">
                    {newest.slice(0, 4).map((c) => (
                      <CourseCard key={c.id} course={c} />
                    ))}
                  </div>
                </section>
              )}

              {courses.length === 0 && (
                <div className="ph-empty">
                  <span className="ph-icon-chip" aria-hidden>
                    <BookOpen size={22} />
                  </span>
                  <strong className="text-base font-bold text-ink">No courses are published yet</strong>
                  <p className="max-w-xs text-sm text-ink-500">When schools and tutors publish courses they appear here.</p>
                </div>
              )}
            </>
          )}

          <section aria-labelledby="more-h" className="ln-section">
            <h2 id="more-h" className="ln-section-title">
              More on Learn
            </h2>
            <ul className="ph-list-rows">
              {!signedOut && (
                <li>
                  <Link href="/learn/messages">
                    <span className="ph-icon-chip" aria-hidden>
                      <MessageSquare size={21} />
                    </span>
                    <span>
                      <strong>Learn messages</strong>
                      <small>Messages from schools and tutors</small>
                    </span>
                    <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
                  </Link>
                </li>
              )}
              <li>
                <a href={LEARN_STUDIO_URL}>
                  <span className="ph-icon-chip" aria-hidden>
                    <GraduationCap size={21} />
                  </span>
                  <span>
                    <strong>Educator Studio</strong>
                    <small>Publish courses or run a school</small>
                  </span>
                  <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
                </a>
              </li>
              <li>
                <Link href="/learn/demo">
                  <span className="ph-icon-chip" aria-hidden>
                    <Sparkles size={21} />
                  </span>
                  <span>
                    <strong>Try the demo school</strong>
                    <small>Explore sample classes first</small>
                  </span>
                  <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
                </Link>
              </li>
            </ul>
          </section>
        </>
      )}

      <LearnOneFormModal
        open={createOpen}
        onClose={() => { setCreateOpen(false); void reloadAiCourses(); }}
        api={api}
        playHref={(id) => `/learn/play/${encodeURIComponent(id)}`}
        onCourseReady={(id) => router.push(`/learn/play/${encodeURIComponent(id)}`)}
      />
    </div>
  );
}

export default function LearnHomePage() {
  return (
    <Suspense fallback={null}>
      <LearnHome />
    </Suspense>
  );
}
