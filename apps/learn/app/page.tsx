"use client";

import { LearnOneFormModal } from "@peebee/shared/learn-one-form-studio";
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
  CheckCircle2,
  Circle,
  Compass,
  Download,
  Eye,
  MessageSquare,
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

export default function HomePage() {
  return providerHosted ? <HostedHome /> : <StandaloneHome />;
}

/**
 * Learn home inside Peebee Provider. Desktop: pv-cols-main-side — the next step, the stream filter and the educator's
 * schools in the main column; studio numbers, setup checklist and tools in the side column. Tablet and phone stack.
 */
function HostedHome() {
  const router = useRouter();
  const { user, activeStream, setActiveStream } = useLearnAuth();
  const [createOpen, setCreateOpen] = useState(false);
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
            <button type="button" onClick={() => setCreateOpen(true)} className="pv-button pv-button--primary">
              <Sparkles className="h-5 w-5" aria-hidden /> AI Course Studio
            </button>
            <ButtonLink href="/classroom" variant="secondary">
              <Radio className="h-5 w-5" aria-hidden /> Host a live class
            </ButtonLink>
          </div>
        }
      />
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
          <Card className="pv-card--stack">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold" aria-hidden>
                <Sparkles className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-xl font-bold text-ink">Create a course with AI</h2>
                <p className="text-ink-500">Write what you want to study and AI creates the entire course.</p>
              </div>
            </div>
            <div className="pv-actions">
              <button type="button" onClick={() => setCreateOpen(true)} className="pv-button pv-button--primary">
                <Sparkles className="h-5 w-5" aria-hidden /> Start creating
              </button>
            </div>
          </Card>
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

      <LearnOneFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        api={api}
        playHref={(id) => `/play/${encodeURIComponent(id)}`}
        onCourseReady={(id) => router.push(`/play/${encodeURIComponent(id)}`)}
      />
    </div>
  );
}

function StandaloneHome() {
  const router = useRouter();
  const { user, activeStream, setActiveStream } = useLearnAuth();
  const [createOpen, setCreateOpen] = useState(false);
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

  const mergedStudioCourses = useMemo(() => {
    const seen = new Set<string>();
    const list: LearnStudioCourseSummary[] = [];
    for (const c of [...continueList, ...createdCourses]) {
      if (!seen.has(c.id) && (c.status === "ready" || c.status === "published")) {
        seen.add(c.id);
        list.push(c);
      }
    }
    return list;
  }, [continueList, createdCourses]);

  return (
    <div className="space-y-6 pb-8">
      <section aria-labelledby="ai-course-card-heading">
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className={`${cardCls} flex w-full flex-col gap-4 p-5 text-left transition hover:border-gold`}
        >
          <div className="flex items-start gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gold text-ink-gold" aria-hidden>
              <Sparkles className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <h1 id="ai-course-card-heading" className="text-2xl font-black tracking-tight text-ink">
                Create a course with AI
              </h1>
              <p className="text-sm text-ink-500">
                Write what you want to study and AI creates the entire course.
              </p>
            </div>
          </div>
          <span className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gold px-5 text-base font-extrabold text-ink-gold sm:w-fit">
            <span>Start creating</span>
            <ArrowRight className="h-4 w-4" aria-hidden />
          </span>
        </button>
      </section>

      {error && (
        <Notice tone="error">
          <p className="text-sm">{error}</p>
        </Notice>
      )}

      {!studioLoading && mergedStudioCourses.length > 0 && (
        <section aria-labelledby="courses-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="courses-heading" className="text-xl font-extrabold text-ink">
              Your courses
            </h2>
            <div className="flex items-center gap-3 text-sm font-bold text-gold">
              <Link href="/explore" className="hover:underline">
                Explore
              </Link>
              <Link href="/earnings" className="hover:underline">
                Earnings
              </Link>
            </div>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {mergedStudioCourses.slice(0, 6).map((course) => {
              const offline = isCourseOffline(course.id);
              const progress = course.progressPct ?? 0;
              return (
                <Link
                  key={course.id}
                  href={`/play/${encodeURIComponent(course.id)}`}
                  className={`${cardCls} flex w-64 shrink-0 flex-col justify-between gap-3 p-4 transition hover:border-gold`}
                >
                  <div className="space-y-1.5">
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
                      {course.moduleCount} modules · {course.lessonCount} lessons
                    </p>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                    <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${progress}%` }} />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {mergedStudioCourses.length === 0 && (
        <div className="flex gap-2">
          <LinkButton href="/explore" variant="secondary" className="flex-1">
            Explore
          </LinkButton>
          <LinkButton href="/earnings" variant="secondary" className="flex-1">
            Earnings
          </LinkButton>
        </div>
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

      <LearnOneFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        api={api}
        playHref={(id) => `/play/${encodeURIComponent(id)}`}
        onCourseReady={(id) => router.push(`/play/${encodeURIComponent(id)}`)}
      />
    </div>
  );
}
