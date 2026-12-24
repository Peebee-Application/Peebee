"use client";

import { EDUCATION_STREAMS, isPracticeMode, type StudioSchool } from "@peebee/shared";
import { GraduationCap, Plus } from "lucide-react";
import { LearnThumb } from "@peebee/shared/learn-thumb";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { SchoolForm, type SchoolInput } from "../../components/studio/forms";
import { Button, Chip, EmptyState, Notice, Skeleton, cardCls } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";
import { useStudioSettings } from "../../lib/studio-config";
import { STREAM_UI, plural } from "../../lib/streams";
import { providerHosted } from "@peebee/shared/provider-path";
import { Badge, Button as KitButton, ButtonLink, EmptyState as KitEmptyState, FilterSearchBar, InfoBox, ListRow, ListRows, PageHeader, SectionTitle, SkeletonCards } from "@peebee/shared/provider-ui";

export default function SchoolsPage() {
  const [caregiver,setCaregiver]=useState(false),[staff,setStaff]=useState(false);
  useEffect(()=>{if(isPracticeMode())return;void api.sproutsStaff().then(r=>setCaregiver(r.ready&&r.members.length>0)).catch(()=>{});void api.mySchoolStaff().then(r=>setStaff(r.ready&&r.enabled&&r.appointments.length>0)).catch(()=>{})},[]);
  return <>{staff&&<Link className="block m-4 rounded-xl border p-3 font-semibold" href="/schools/staff">Institutional staff desk</Link>}{caregiver&&<Link className="block m-4 rounded-xl border p-3 font-semibold" href="/schools/sprouts-shifts">Sprouts caregiver workspace</Link>}{providerHosted ? <HostedSchools /> : <StandaloneSchools />}</>;
}

/**
 * Schools inside Peebee Provider. Desktop: pv-cols-3 card grid (two on tablet). While creating, pv-cols-main-side puts
 * the new-school form beside the existing schools.
 */
function HostedSchools() {
  const router = useRouter();
  const settings = useStudioSettings();
  const [schools, setSchools] = useState<StudioSchool[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shared, setShared] = useState<{ id: string; title: string; schoolName: string; status: string }[]>([]);
  const [stream, setStream] = useState("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    api.studioSharedCourses().then((r) => setShared(r.courses)).catch(() => setShared([]));
  }, []);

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
    void load();
    if (new URLSearchParams(window.location.search).has("new")) setCreating(true);
  }, [load]);

  async function create(input: SchoolInput) {
    setBusy(true);
    setFormError(null);
    try {
      const res = await api.studioCreateSchool(input);
      router.push('/schools/' + res.school.id + '?new=1');
    } catch (err) {
      setFormError(errorMessage(err));
      setBusy(false);
    }
  }

  const atLimit = (schools?.length ?? 0) >= settings.maxSchoolsPerUser;
  const q = query.trim().toLowerCase();
  const shown = (schools ?? []).filter((s) => (stream === "all" || s.streams.includes(stream as never)) && (!q || s.name.toLowerCase().includes(q)));

  const list = schools === null ? (
    <SkeletonCards count={3} />
  ) : schools.length === 0 ? (
    !creating && (
      <KitEmptyState icon={<GraduationCap />} title="Start with a school" action={<KitButton variant="primary" onClick={() => setCreating(true)}><Plus className="h-5 w-5" aria-hidden /> Create your school</KitButton>}>
        Classes, courses and lessons live in it.
      </KitEmptyState>
    )
  ) : shown.length === 0 ? (
    <KitEmptyState icon={<GraduationCap />} title="No schools match">Try another name or stream.</KitEmptyState>
  ) : (
    <ul className={creating ? "ln-schools" : "ln-schools is-three"}>
      {shown.map((school) => (
        <li key={school.id}>
          <Link href={'/schools/' + school.id} className="pv-card block overflow-hidden">
            <div className="h-28 overflow-hidden [&>*]:!aspect-auto [&>*]:!h-full [&_img]:h-full [&_img]:w-full [&_img]:object-cover">
              <LearnThumb src={api.learnArtUrl("school", school.id)} />
            </div>
            <div className="ln-stack p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-bold text-ink">{school.name}</h3>
                  <p className="truncate text-ink-500">{school.tagline || school.location || "No description yet"}</p>
                </div>
                {school.status === "suspended" ? <Badge tone="red">Suspended</Badge> : school.acceptingEnrolment === false ? <Badge tone="gold">Enrolment closed</Badge> : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EDUCATION_STREAMS.filter((s) => school.streams.includes(s.id)).map((s) => <Badge key={s.id}>{STREAM_UI[s.id].title}</Badge>)}
              </div>
              <p className="text-ink-500">
                {plural(school.classCount, "class", "classes")} · {plural(school.courseCount, "course")} ({school.publishedCourseCount} live) · {plural(school.lessonCount, "lesson")}
              </p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );

  const sharedBlock = shared.length > 0 && (
    <>
      <SectionTitle title="Courses you teach with others" />
      <ListRows>
        {shared.map((c) => (
          <ListRow key={c.id} href={'/courses/' + c.id} title={c.title} subtitle={c.schoolName} trailing={<Badge tone={c.status === "published" ? "green" : "neutral"}>{c.status === "published" ? "Live" : "Draft"}</Badge>} chevron />
        ))}
      </ListRows>
    </>
  );

  return (
    <div className="pz-page">
      <PageHeader kicker="Learn" title="Schools" actions={!creating && (
        <KitButton variant="primary" onClick={() => setCreating(true)} disabled={atLimit || !settings.enabled}><Plus className="h-5 w-5" aria-hidden /> New school</KitButton>
      )} />
      {!settings.enabled && <InfoBox tone="note">The Studio is off right now. Published courses stay visible.</InfoBox>}
      {atLimit && settings.enabled && !creating && <InfoBox tone="note">Limit of {settings.maxSchoolsPerUser} schools reached.</InfoBox>}
      {error && <InfoBox tone="error">{error}</InfoBox>}

      {creating ? (
        <div className="pv-cols-main-side">
          <div className="pv-col">
            <SchoolForm settings={settings} title="Create your school" submitLabel="Create school" busy={busy} error={formError} onSubmit={create}
              onCancel={() => { setCreating(false); setFormError(null); }} />
          </div>
          <div className="pv-col">
            <SectionTitle title="Your schools" />
            {list}
          </div>
        </div>
      ) : (
        <>
          {schools !== null && schools.length > 0 && (
            <FilterSearchBar
              tabs={[{ id: "all", label: "All" }, ...EDUCATION_STREAMS.map((s) => ({ id: s.id, label: STREAM_UI[s.id].title }))]}
              activeId={stream}
              onSelect={setStream}
              query={query}
              onQueryChange={setQuery}
              placeholder="Search schools"
              ariaLabel="Filter schools by stream"
            />
          )}
          {list}
          {sharedBlock}
        </>
      )}
    </div>
  );
}

function StandaloneSchools() {
  const router = useRouter();
  const settings = useStudioSettings();
  const [schools, setSchools] = useState<StudioSchool[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shared, setShared] = useState<{ id: string; title: string; schoolName: string; status: string }[]>([]);

  useEffect(() => {
    api.studioSharedCourses().then((r) => setShared(r.courses)).catch(() => setShared([]));
  }, []);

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
    void load();
    // "?new=1" opens the form straight away (used by the home page's next step).
    if (new URLSearchParams(window.location.search).has("new")) setCreating(true);
  }, [load]);

  async function create(input: SchoolInput) {
    setBusy(true);
    setFormError(null);
    try {
      const res = await api.studioCreateSchool(input);
      router.push(`/schools/${res.school.id}?new=1`);
    } catch (err) {
      setFormError(errorMessage(err));
      setBusy(false);
    }
  }

  const atLimit = (schools?.length ?? 0) >= settings.maxSchoolsPerUser;

  return (
    <div className="space-y-5 pb-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-black text-ink"><GraduationCap className="h-7 w-7 text-gold" aria-hidden /> Schools</h1>
        {!creating && (
          <Button onClick={() => setCreating(true)} disabled={atLimit || !settings.enabled}>
            <Plus className="h-6 w-6" aria-hidden /> New school
          </Button>
        )}
      </header>

      {!settings.enabled && <Notice tone="info">The Studio is off right now. Published courses stay visible.</Notice>}
      {atLimit && settings.enabled && !creating && (
        <Notice tone="info">Limit of {settings.maxSchoolsPerUser} schools reached.</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}

      {creating && (
        <SchoolForm
          settings={settings}
          title="Create your school"
          submitLabel="Create school"
          busy={busy}
          error={formError}
          onSubmit={create}
          onCancel={() => {
            setCreating(false);
            setFormError(null);
          }}
        />
      )}

      {schools === null ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : schools.length === 0 ? (
        !creating && (
          <EmptyState
            icon={GraduationCap}
            title="Start with a school"
            body="Classes, courses and lessons live in it."
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus className="h-6 w-6" aria-hidden /> Create your school
              </Button>
            }
          />
        )
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {schools.map((school) => (
            <li key={school.id}>
              <Link href={`/schools/${school.id}`} className={`${cardCls} block space-y-3 overflow-hidden transition hover:border-gold/50 hover:shadow-[var(--shadow-card-hover)]`}>
                <div className="h-28 overflow-hidden [&>*]:!aspect-auto [&>*]:!h-full [&_img]:h-full [&_img]:w-full [&_img]:object-cover">
                  <LearnThumb src={api.learnArtUrl("school", school.id)} />
                </div>
                <div className="space-y-3 px-4 pb-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-xl font-bold text-ink">{school.name}</h3>
                    <p className="truncate text-base text-ink-500">{school.tagline || school.location || "No description yet"}</p>
                  </div>
                  {school.status === "suspended" && <Chip tone="gold">Suspended</Chip>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {EDUCATION_STREAMS.filter((s) => school.streams.includes(s.id)).map((s) => (
                    <Chip key={s.id}>{STREAM_UI[s.id].title}</Chip>
                  ))}
                </div>
                <p className="text-base text-ink-500">
                  {plural(school.classCount, "class", "classes")} · {plural(school.courseCount, "course")} ({school.publishedCourseCount} live) · {plural(school.lessonCount, "lesson")}
                </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {shared.length > 0 && (
        <section aria-labelledby="shared-heading" className="space-y-2">
          <h3 id="shared-heading" className="text-lg font-semibold text-ink">Courses you teach with others</h3>
          <ul className="space-y-2">
            {shared.map((c) => (
              <li key={c.id}>
                <Link href={`/courses/${c.id}`} className={`${cardCls} flex items-center justify-between gap-3 p-3 hover:border-gold/50`}>
                  <span className="min-w-0"><span className="block truncate text-lg font-semibold text-ink">{c.title}</span><span className="block text-base text-ink-500">{c.schoolName}</span></span>
                  <Chip tone={c.status === "published" ? "green" : "muted"}>{c.status === "published" ? "Live" : "Draft"}</Chip>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
