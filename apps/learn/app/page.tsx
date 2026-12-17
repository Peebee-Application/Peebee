"use client";

import { LearnThumb } from "@peebee/shared/learn-thumb";
import {
  EDUCATION_STREAMS,
  type EducationStream,
  type LearnStudioCourseSummary,
  type StudioSchool,
} from "@peebee/shared";
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Circle,
  Compass,
  Download,
  Eye,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Radio,
  School as SchoolIcon,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Accordion } from "../components/Accordion";
import { isCourseOffline } from "../components/learn-studio/OfflineCourseManager";
import { PwaInstallPrompt } from "../components/learn-studio/PwaInstallPrompt";
import { VoiceMicButton } from "../components/learn-studio/VoiceMicButton";
import { Chip, EmptyState, LinkButton, Notice, Skeleton, cardCls } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { LearningCreatorLink } from "@peebee/shared/learning-creator-link";
import { useLearnAuth } from "../lib/auth-context";
import { STREAM_UI, plural } from "../lib/streams";
import { providerHosted } from "@peebee/shared/provider-path";
import {
  Badge,
  ButtonLink,
  Card,
  EmptyState as KitEmptyState,
  FilterSearchBar,
  InfoBox,
  ListRow,
  ListRows,
  PageHeader,
  SectionTitle,
  SkeletonCards,
  Stat,
  Stats,
} from "@peebee/shared/provider-ui";

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

const QUICK_TOPICS = [
  "Malaria: causes, prevention, symptoms, and treatment",
  "How to keep financial records for a small shop",
  "First Aid Basics for Everyday Emergencies",
  "Mobile Money Safety & Scam Prevention",
];

export default function HomePage() {
  return providerHosted ? <HostedHome /> : <StandaloneHome />;
}

/**
 * Learn home inside Peebee Provider. Desktop: pv-cols-main-side — the next step, the stream filter and the educator's
 * schools in the main column; studio numbers, setup checklist and tools in the side column. Tablet and phone stack.
 */
function HostedHome() {
  const { user, activeStream, setActiveStream } = useLearnAuth();
  const [schools, setSchools] = useState<StudioSchool[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      setSchools((await api.studioSchools()).schools);
    } catch (err) {
      setSchools([]);
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await api.studioSchools();
        if (active) {
          setSchools(res.schools);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setSchools([]);
          setError(errorMessage(err));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const totals = useMemo(() => {
    const list = schools ?? [];
    return {
      schools: list.length,
      classes: list.reduce((n, s) => n + s.classCount, 0),
      courses: list.reduce((n, s) => n + s.courseCount, 0),
      published: list.reduce((n, s) => n + s.publishedCourseCount, 0),
      lessons: list.reduce((n, s) => n + s.lessonCount, 0),
    };
  }, [schools]);
  const q = query.trim().toLowerCase();
  const streamSchools = (schools ?? []).filter(
    (s) => s.streams.includes(activeStream) && (!q || s.name.toLowerCase().includes(q)),
  );
  const firstName = user?.name.split(" ")[0] ?? "there";
  const first = schools?.[0];
  const steps = [
    { done: totals.schools > 0, label: "Create your school", hint: "Name it and choose who you teach", href: "/schools?new=1" },
    {
      done: totals.classes > 0,
      label: "Add a class or masterclass",
      hint: "Pick the level and the syllabus",
      href: first ? "/schools/" + first.id + "?new=1" : "/schools?new=1",
    },
    { done: totals.courses > 0, label: "Create a course", hint: "A subject taught in that class", href: first ? "/schools/" + first.id : "/schools" },
    { done: totals.lessons > 0, label: "Add modules and lessons", hint: "Build the syllabus, lesson by lesson", href: first ? "/schools/" + first.id : "/schools" },
    { done: totals.published > 0, label: "Publish", hint: "Make the course visible to learners", href: first ? "/schools/" + first.id : "/schools" },
  ];
  const next = steps.find((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <div className="pz-page">
      <PageHeader
        kicker={greeting() + ", " + firstName}
        title="Learn"
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/create" variant="primary">
              <Sparkles className="h-5 w-5" aria-hidden /> AI Course Studio
            </ButtonLink>
            <ButtonLink href="/classroom" variant="secondary">
              <Radio className="h-5 w-5" aria-hidden /> Host a live class
            </ButtonLink>
          </div>
        }
      />
      <LearningCreatorLink api={api} href="/create?classic=1" label="AI-assisted course authoring" />
      {error && (
        <InfoBox
          tone="error"
          action={
            <button type="button" className="pv-button pv-button--sm" onClick={() => void load()}>
              Try again
            </button>
          }
        >
          {error}
        </InfoBox>
      )}

      <div className="pv-cols-main-side">
        <div className="pv-col">
          {schools !== null && next && (
            <Card className="pv-card--stack">
              <p className="pv-kicker">Next step · {doneCount}/{steps.length}</p>
              <h2 className="text-xl font-bold text-ink">{totals.schools === 0 ? "Create your school" : next.label}</h2>
              <p className="text-ink-500">{next.hint}</p>
              <div className="pv-actions">
                <ButtonLink href={next.href} variant="primary">
                  {totals.schools === 0 ? (
                    <>
                      <Plus className="h-5 w-5" aria-hidden /> Create your school
                    </>
                  ) : (
                    <>
                      {next.label} <ArrowRight className="h-5 w-5" aria-hidden />
                    </>
                  )}
                </ButtonLink>
              </div>
            </Card>
          )}
          <SectionTitle title="Your schools" action={<Link href="/schools" className="pv-link">See all</Link>} />
          <FilterSearchBar
            tabs={EDUCATION_STREAMS.map((stream) => ({ id: stream.id, label: STREAM_UI[stream.id].title }))}
            activeId={activeStream}
            onSelect={(id) => setActiveStream(id as EducationStream)}
            query={query}
            onQueryChange={setQuery}
            placeholder="Search schools"
            ariaLabel="Learning streams"
          />
          <p className="text-ink-500">{STREAM_UI[activeStream].audience}</p>
          {schools === null ? (
            <SkeletonCards count={2} />
          ) : streamSchools.length === 0 ? (
            <KitEmptyState
              icon={<SchoolIcon />}
              title={totals.schools === 0 ? "No school yet" : q ? "No schools match" : "None teach " + STREAM_UI[activeStream].title}
              action={
                totals.schools === 0 || !q ? (
                  <ButtonLink href="/schools?new=1" variant="primary">
                    <Plus className="h-5 w-5" aria-hidden /> Create a school
                  </ButtonLink>
                ) : undefined
              }
            >
              {totals.schools === 0 ? "Takes about a minute." : q ? "Try another name or stream." : "Add it to a school or start a new one."}
            </KitEmptyState>
          ) : (
            <ul className="ln-schools">
              {streamSchools.slice(0, 6).map((school) => (
                <li key={school.id}>
                  <Link href={"/schools/" + school.id} className="pv-card block overflow-hidden">
                    <LearnThumb src={api.learnArtUrl("school", school.id)} />
                    <div className="ln-stack p-4">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="min-w-0 truncate text-lg font-bold text-ink">{school.name}</h3>
                        {school.status === "suspended" ? (
                          <Badge tone="red">Suspended</Badge>
                        ) : school.acceptingEnrolment === false ? (
                          <Badge tone="gold">Enrolment closed</Badge>
                        ) : null}
                      </div>
                      <p className="text-ink-500">
                        {plural(school.classCount, "class", "classes")} · {plural(school.courseCount, "course")} · {plural(school.lessonCount, "lesson")}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="pv-col">
          <SectionTitle title="Studio at a glance" />
          <Stats>
            <Stat label="Schools" value={schools === null ? "–" : totals.schools} />
            <Stat label="Classes" value={schools === null ? "–" : totals.classes} />
            <Stat label="Live courses" value={schools === null ? "–" : totals.published + "/" + totals.courses} />
            <Stat label="Lessons" value={schools === null ? "–" : totals.lessons} />
          </Stats>
          {schools !== null && next && (
            <>
              <SectionTitle title="Get your first course live" />
              <ListRows>
                {steps.map((step) => (
                  <ListRow
                    key={step.label}
                    href={step.href}
                    icon={step.done ? <CheckCircle2 className="text-green" aria-label="Done" /> : <Circle aria-label="To do" />}
                    title={step.label}
                    subtitle={step.hint}
                    trailing={step === next ? <Badge tone="gold">Next</Badge> : undefined}
                    chevron={!step.done}
                  />
                ))}
              </ListRows>
            </>
          )}
          <SectionTitle title="Tools" />
          <ListRows>
            <ListRow href="/create" icon={<Sparkles />} title="AI Course Studio" subtitle="Build a complete course from one prompt or voice note" chevron />
            <ListRow href="/explore" icon={<Compass />} title="Marketplace" subtitle="Browse published courses" chevron />
            <ListRow href="/earnings" icon={<Award />} title="Creator earnings" subtitle="Course sales and payouts" chevron />
            <ListRow href="/classroom" icon={<Radio />} title="Live classes" subtitle="Host a class with a join code" chevron />
            <ListRow href="/chat" icon={<MessageSquare />} title="Chat" subtitle="Messages from learners and parents" chevron />
            <ListRow href="/streams" icon={<Eye />} title="Preview" subtitle="See what learners see" chevron />
            <ListRow href="/business" icon={<Sparkles />} title="Business settings" subtitle="Your schools and sandbox" chevron />
          </ListRows>
        </div>
      </div>
    </div>
  );
}

function StandaloneHome() {
  const router = useRouter();
  const { user, activeStream, setActiveStream } = useLearnAuth();
  const [topic, setTopic] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [createdCourses, setCreatedCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [enrolledCourses, setEnrolledCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [studioLoading, setStudioLoading] = useState(true);
  const [schools, setSchools] = useState<StudioSchool[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setError(null);
    setStudioLoading(true);
    try {
      const [myRes, schoolRes] = await Promise.all([
        api.learnStudioMyCourses().catch(() => ({ created: [], enrolled: [] })),
        api.studioSchools(),
      ]);
      setCreatedCourses(myRes.created);
      setEnrolledCourses(myRes.enrolled);
      setSchools(schoolRes.schools);
    } catch (err) {
      setSchools([]);
      setError(errorMessage(err));
    } finally {
      setStudioLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [myRes, schoolRes] = await Promise.all([
          api.learnStudioMyCourses().catch(() => ({ created: [], enrolled: [] })),
          api.studioSchools().catch(() => ({ schools: [] as StudioSchool[] })),
        ]);
        if (active) {
          setCreatedCourses(myRes.created);
          setEnrolledCourses(myRes.enrolled);
          setSchools(schoolRes.schools);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setSchools([]);
          setError(errorMessage(err));
        }
      } finally {
        if (active) setStudioLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const firstName = user?.name.split(" ")[0] ?? "there";

  const handleLaunchTopic = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = topic.trim();
    if (!cleaned) {
      router.push("/create");
      return;
    }
    router.push(`/create?topic=${encodeURIComponent(cleaned)}&auto=1`);
  };

  const continueList = useMemo(
    () => enrolledCourses.filter((c) => c.status === "ready" || c.status === "published"),
    [enrolledCourses],
  );

  const totals = useMemo(() => {
    const list = schools ?? [];
    return {
      schools: list.length,
      classes: list.reduce((n, s) => n + s.classCount, 0),
      courses: list.reduce((n, s) => n + s.courseCount, 0),
      published: list.reduce((n, s) => n + s.publishedCourseCount, 0),
      lessons: list.reduce((n, s) => n + s.lessonCount, 0),
    };
  }, [schools]);

  const streamSchools = useMemo(
    () => (schools ?? []).filter((s) => s.streams.includes(activeStream)),
    [schools, activeStream],
  );

  const first = schools?.[0];
  const steps = [
    { done: totals.schools > 0, label: "Create your school", hint: "Name it and choose who you teach", href: "/schools?new=1" },
    {
      done: totals.classes > 0,
      label: "Add a class or masterclass",
      hint: "Pick the level and the syllabus",
      href: first ? `/schools/${first.id}?new=1` : "/schools?new=1",
    },
    { done: totals.courses > 0, label: "Create a course", hint: "A subject taught in that class", href: first ? `/schools/${first.id}` : "/schools" },
    { done: totals.lessons > 0, label: "Add modules and lessons", hint: "Build the syllabus, lesson by lesson", href: first ? `/schools/${first.id}` : "/schools" },
    { done: totals.published > 0, label: "Publish", hint: "Make the course visible to learners", href: first ? `/schools/${first.id}` : "/schools" },
  ];
  const next = steps.find((s) => !s.done);
  const allDone = !next && schools !== null;

  return (
    <div className="space-y-6 pb-8">
      <PwaInstallPrompt />

      <section className={`${cardCls} space-y-4 p-5`}>
        <div className="space-y-1">
          <p className="text-sm font-bold text-gold">
            {greeting()}, {firstName}
          </p>
          <h1 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">
            What do you want to learn or teach today?
          </h1>
          <p className="text-sm text-ink-500">
            Type or speak a single topic and Peebee builds slides, audio lessons, quizzes, exams, and certificates.
          </p>
        </div>

        <form onSubmit={handleLaunchTopic} className="flex flex-col gap-2.5 sm:flex-row">
          <div className="field-box min-h-14 flex-1 px-2">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Malaria prevention, small shop bookkeeping…"
              aria-label="What do you want to learn or teach today?"
              className="w-full px-2 py-2.5 text-base text-ink"
            />
            <VoiceMicButton
              inline
              label="Speak topic"
              onTranscript={(spoken) => {
                setVoiceError(null);
                setTopic((prev) => (prev ? `${prev} ${spoken}` : spoken));
              }}
              onError={setVoiceError}
            />
          </div>
          <button
            type="submit"
            className="inline-flex min-h-14 shrink-0 items-center justify-center gap-2 rounded-2xl bg-gold px-6 text-base font-extrabold text-ink-gold transition active:scale-[0.98]"
          >
            <Sparkles className="h-5 w-5" aria-hidden />
            <span>Build course</span>
          </button>
        </form>

        {voiceError && (
          <Notice tone="error" onClose={() => setVoiceError(null)}>
            <p className="text-sm">{voiceError}</p>
          </Notice>
        )}

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Quick start topics</p>
          <div className="filter-bar flex gap-2 overflow-x-auto pb-1">
            {QUICK_TOPICS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={topic === item}
                onClick={() => router.push(`/create?topic=${encodeURIComponent(item)}&auto=1`)}
                className="shrink-0 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-2 text-xs font-bold text-ink transition hover:border-gold"
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      </section>

      {error && (
        <Notice tone="error">
          <p className="text-sm">{error}</p>
        </Notice>
      )}

      {/* Continue Learning horizontal rail */}
      <section aria-labelledby="continue-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="continue-heading" className="text-xl font-extrabold text-ink">
            Continue Learning
          </h2>
          <Link href="/explore" className="text-sm font-bold text-gold hover:underline">
            Explore marketplace
          </Link>
        </div>
        {studioLoading ? (
          <div className="flex gap-3 overflow-x-auto pb-2">
            <Skeleton className="h-44 w-72 shrink-0" />
            <Skeleton className="h-44 w-72 shrink-0" />
          </div>
        ) : continueList.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="Start your first course"
            body="Create a course from any topic above or pick a published course from Explore."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <LinkButton href="/create">
                  <Sparkles className="h-5 w-5" aria-hidden /> AI Course Studio
                </LinkButton>
                <LinkButton href="/explore" variant="secondary">
                  <Compass className="h-5 w-5" aria-hidden /> Browse courses
                </LinkButton>
              </div>
            }
          />
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {continueList.map((course) => {
              const offline = isCourseOffline(course.id);
              const progress = course.progressPct ?? 0;
              return (
                <Link
                  key={course.id}
                  href={`/play/${encodeURIComponent(course.id)}`}
                  className={`${cardCls} flex w-72 shrink-0 flex-col justify-between gap-3 p-4 transition hover:border-gold`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Chip tone="gold">{course.category}</Chip>
                      {offline && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-green">
                          <Download className="h-3.5 w-3.5" aria-hidden /> Offline
                        </span>
                      )}
                    </div>
                    <h3 className="line-clamp-2 text-base font-extrabold text-ink">{course.title}</h3>
                    <p className="text-xs text-ink-500">
                      {course.moduleCount} modules · {course.lessonCount} lessons · {course.language}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-ink-500">Progress</span>
                      <span className="text-ink">{progress}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                      <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${progress}%` }} />
                    </div>
                    {course.certificateCode && (
                      <p className="flex items-center gap-1 text-xs font-bold text-green">
                        <Award className="h-3.5 w-3.5" aria-hidden /> Certified ({course.certificateCode})
                      </p>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Created Courses */}
      {createdCourses.length > 0 && (
        <section aria-labelledby="created-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="created-heading" className="text-xl font-extrabold text-ink">
              Your Studio Courses
            </h2>
            <Link href="/create" className="text-sm font-bold text-gold hover:underline">
              New course
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {createdCourses.slice(0, 4).map((course) => (
              <div key={course.id} className={`${cardCls} flex flex-col justify-between gap-3 p-4`}>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Chip tone={course.visibility === "public" ? "green" : "muted"}>
                      {course.visibility === "public" ? "Marketplace" : course.visibility === "unlisted" ? "Shared link" : "Private"}
                    </Chip>
                    <span className="text-xs font-semibold text-ink-500">{course.llmProviderUsed}</span>
                  </div>
                  <h3 className="text-lg font-bold text-ink">{course.title}</h3>
                  <p className="text-xs text-ink-500">
                    {course.moduleCount} modules · {course.enrollCount} learners ·{" "}
                    {course.monetizationType === "free"
                      ? "Free"
                      : `UGX ${(course.monetizationType === "certificate_paid" ? course.certificatePriceAmount : course.priceAmount).toLocaleString("en-UG")}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/create?edit=${encodeURIComponent(course.id)}`}
                    className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm font-bold text-ink"
                  >
                    <Pencil className="h-4 w-4" aria-hidden /> Edit
                  </Link>
                  <Link
                    href={`/play/${encodeURIComponent(course.id)}`}
                    className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gold px-3 text-sm font-bold text-ink-gold"
                  >
                    <Play className="h-4 w-4" aria-hidden /> Play
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Classic Educator Schools, Streams (Sprouts, Basics, Academy, Compass, Skills), Checklist & Tools */}
      <section aria-label="Educator Studio" className="space-y-4">
        <LearningCreatorLink api={api} href="/create?classic=1" label="AI-assisted course authoring" />

        <div className="space-y-3">
          {totals.schools === 0 && schools !== null ? (
            <LinkButton href="/schools?new=1" className="w-full !min-h-16 !text-xl">
              <Plus className="h-6 w-6" aria-hidden /> Create your school
            </LinkButton>
          ) : (
            next && (
              <LinkButton href={next.href} className="w-full !min-h-16 !text-xl">
                {next.label} <ArrowRight className="h-6 w-6" aria-hidden />
              </LinkButton>
            )
          )}
          <LinkButton href="/classroom" variant="secondary" className="w-full">
            <Radio className="h-6 w-6 text-gold" aria-hidden /> Host a live class
          </LinkButton>
        </div>

        {error && (
          <Notice tone="error">
            <p>{error}</p>
            <button type="button" onClick={() => void reload()} className="mt-1 min-h-12 text-lg font-bold text-gold underline">
              Try again
            </button>
          </Notice>
        )}

        {/* Streams */}
        <section aria-labelledby="streams-heading" className="space-y-2">
          <h2 id="streams-heading" className="text-xl font-bold text-ink">
            What do you teach?
          </h2>
          <div role="tablist" aria-label="Learning streams" className="filter-bar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {EDUCATION_STREAMS.map((stream) => {
              const ui = STREAM_UI[stream.id];
              const Icon = ui.icon;
              const selected = activeStream === stream.id;
              return (
                <button
                  key={stream.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveStream(stream.id as EducationStream)}
                  className={`flex min-h-16 shrink-0 items-center gap-2 rounded-2xl border px-4 text-lg font-bold transition ${
                    selected ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink"
                  }`}
                >
                  <Icon className="h-6 w-6" aria-hidden />
                  {ui.title}
                </button>
              );
            })}
          </div>
          <p className="text-lg text-ink-500">{STREAM_UI[activeStream].audience}</p>
        </section>

        {/* Progress or numbers */}
        {schools === null ? (
          <Skeleton className="h-40" />
        ) : allDone ? (
          <section aria-label="Your studio at a glance" className="grid grid-cols-4 gap-2">
            {[
              { label: "Schools", value: totals.schools },
              { label: "Classes", value: totals.classes },
              { label: "Live", value: `${totals.published}/${totals.courses}` },
              { label: "Lessons", value: totals.lessons },
            ].map((kpi) => (
              <div key={kpi.label} className={`${cardCls} px-1 py-3 text-center`}>
                <p className="text-2xl font-black text-ink">{kpi.value}</p>
                <p className="text-base text-ink-500">{kpi.label}</p>
              </div>
            ))}
          </section>
        ) : (
          <Accordion title="Get your first course live" icon={Sparkles} summary={`${steps.filter((s) => s.done).length}/${steps.length}`} defaultOpen>
            <ol className="space-y-2">
              {steps.map((step) => {
                const isNext = step === next;
                return (
                  <li key={step.label}>
                    <Link
                      href={step.href}
                      aria-current={isNext ? "step" : undefined}
                      className={`flex min-h-16 items-center gap-3 rounded-xl border px-3.5 py-3 transition ${
                        isNext ? "border-gold bg-gold/10" : "border-[var(--border-faint)]"
                      }`}
                    >
                      {step.done ? <CheckCircle2 className="h-6 w-6 shrink-0 text-green" aria-label="Done" /> : <Circle className="h-6 w-6 shrink-0 text-ink-500" aria-label="To do" />}
                      <span className={`min-w-0 flex-1 text-lg font-bold ${step.done ? "text-ink-500 line-through" : "text-ink"}`}>{step.label}</span>
                      {isNext && <ArrowRight className="h-5 w-5 shrink-0 text-gold" aria-hidden />}
                    </Link>
                  </li>
                );
              })}
            </ol>
          </Accordion>
        )}

        {/* Schools */}
        <section aria-labelledby="schools-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="schools-heading" className="text-xl font-bold text-ink">
              Your schools
            </h2>
            <Link href="/schools" className="flex min-h-12 items-center text-lg font-bold text-gold">
              See all
            </Link>
          </div>
          {schools === null ? (
            <Skeleton className="h-28" />
          ) : streamSchools.length === 0 ? (
            <EmptyState
              icon={SchoolIcon}
              title={totals.schools === 0 ? "No school yet" : `None teach ${STREAM_UI[activeStream].title}`}
              body={totals.schools === 0 ? "Takes about a minute." : "Add it to a school or start a new one."}
              action={
                <LinkButton href="/schools?new=1">
                  <Plus className="h-5 w-5" aria-hidden /> Create a school
                </LinkButton>
              }
            />
          ) : (
            <div className="space-y-3">
              {streamSchools.slice(0, 4).map((school) => (
                <Link key={school.id} href={`/schools/${school.id}`} className={`${cardCls} block space-y-2 p-4`}>
                  <LearnThumb src={api.learnArtUrl("school", school.id)} className="rounded-xl" />
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 truncate text-xl font-bold text-ink">{school.name}</h3>
                    {school.status === "suspended" && <Chip tone="gold">Suspended</Chip>}
                  </div>
                  <p className="text-lg text-ink-500">
                    {plural(school.classCount, "class", "classes")} · {plural(school.courseCount, "course")} · {plural(school.lessonCount, "lesson")}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Tools */}
        <section aria-label="More tools" className="grid grid-cols-3 gap-3">
          {[
            { href: "/classroom", icon: Radio, title: "Live" },
            { href: "/chat", icon: MessageSquare, title: "Chat" },
            { href: "/streams", icon: Eye, title: "Preview" },
          ].map((tool) => (
            <Link key={tool.href} href={tool.href} className={`${cardCls} flex min-h-24 flex-col items-center justify-center gap-2 p-3 text-center`}>
              <tool.icon className="h-8 w-8 text-gold" aria-hidden />
              <span className="text-lg font-bold text-ink">{tool.title}</span>
            </Link>
          ))}
        </section>
      </section>
    </div>
  );
}
