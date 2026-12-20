"use client";
import { providerHosted, providerPath } from "@peebee/shared/provider-path";
import { RedirectToHubAccount } from "@peebee/shared/provider-zone-shell";
import { usePathname } from "next/navigation";
import { useCallback } from "react";
import { GraduationCap, Pencil } from "lucide-react";
import type { StudioSchool } from "@peebee/shared";
import { Badge, ButtonLink, Card, EmptyState, InfoBox, ListRow, ListRows, PageHeader, SectionTitle, Toggle } from "@peebee/shared/provider-ui";
import { api, errorMessage } from "../../lib/api";
import { plural } from "../../lib/streams";


import { exitPracticeMode, isPracticeMode, launchPractice } from "@peebee/shared";
import { ChevronRight, FlaskConical, Laptop, LogOut, Moon, Sun, LifeBuoy } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Chip, cardCls } from "../../components/ui";
import { useLearnAuth } from "../../lib/auth-context";
import { STREAM_UI } from "../../lib/streams";

type Theme = "light" | "dark" | "auto";

export default function AccountPage() {
  const pathname = usePathname();
  // Account lives only on the Provider hub; inside Provider this screen is the Learn Business settings at /business.
  if (providerHosted) return pathname === "/business" ? <LearnBusinessSettings /> : <RedirectToHubAccount />;
  return <StandaloneAccount />;
}

const KIND_LABEL: Record<string, string> = { school: "School", academy: "Academy", college: "College", training_centre: "Training centre", independent_tutor: "Independent tutor" };

/** Learn business settings inside Provider: the educator's schools, sandbox and help. Name, photo and email live on the Provider profile. */
function LearnBusinessSettings() {
  const [schools, setSchools] = useState<StudioSchool[] | null>(null);
  const load = useCallback(() => {
    api.studioSchools().then((r) => setSchools(r.schools)).catch(() => setSchools([]));
  }, []);
  useEffect(() => { load(); }, [load]);
  const [practice, setPractice] = useState(false);
  useEffect(() => { setPractice(isPracticeMode()); }, []);
  // "Accepting enrolment" is separate from the Online / Offline toggle in the header.
  const [enrolReady, setEnrolReady] = useState<boolean | null>(null);
  const [onlineReady, setOnlineReady] = useState<boolean | null>(null);
  const [onlineBusy, setOnlineBusy] = useState<string | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [enrolBusy, setEnrolBusy] = useState<string | null>(null);
  const [enrolError, setEnrolError] = useState<string | null>(null);
  useEffect(() => {
    api.studioEnrolment().then((r) => setEnrolReady(r.ready)).catch(() => setEnrolReady(false));
    api.studioAvailability().then((r) => setOnlineReady(r.availabilityReady ?? r.ready)).catch(() => setOnlineReady(false));
  }, []);
  useEffect(() => {
    window.addEventListener("peebee-learn-availability", load);
    return () => window.removeEventListener("peebee-learn-availability", load);
  }, [load]);
  async function setOnline(school: StudioSchool, online: boolean) {
    setOnlineBusy(school.id);
    setOnlineError(null);
    try {
      await api.studioSetAvailability(online, school.id);
      setSchools((list) => list?.map((x) => x.id === school.id ? { ...x, availableOnline: online } : x) ?? list);
      window.dispatchEvent(new Event("peebee-learn-availability"));
    } catch (err) {
      setOnlineError(errorMessage(err));
    } finally {
      setOnlineBusy(null);
    }
  }
  async function setEnrolment(school: StudioSchool, accepting: boolean) {
    setEnrolBusy(school.id);
    setEnrolError(null);
    try {
      await api.studioSetEnrolment(accepting, school.id);
      setSchools((list) => list?.map((x) => (x.id === school.id ? { ...x, acceptingEnrolment: accepting } : x)) ?? list);
    } catch (err) {
      setEnrolError(errorMessage(err));
    } finally {
      setEnrolBusy(null);
    }
  }

  return (
    <div className="pz-page">
      <PageHeader kicker="Learn" title="Business settings" />
      <div className="pv-cols-main-side">
        <div className="pv-col">
          <SectionTitle title="Your schools" action={<Link href="/schools?new=1" className="pv-link">New school</Link>} />
          {schools === null ? (
            <Card><p className="text-ink-500">Loading…</p></Card>
          ) : schools.length === 0 ? (
            <EmptyState icon={<GraduationCap />} title="No school yet" action={<ButtonLink href="/schools?new=1" variant="primary">Create a school</ButtonLink>}>
              Classes, courses and lessons live in a school.
            </EmptyState>
          ) : (
            <ListRows>
              {schools.map((school) => (
                <ListRow
                  key={school.id}
                  href={'/schools/' + school.id}
                  icon={<GraduationCap />}
                  title={school.name}
                  subtitle={[KIND_LABEL[school.kind] ?? school.kind, plural(school.classCount, "class", "classes"), plural(school.courseCount, "course")].join(" · ")}
                  trailing={school.status === "suspended" ? <Badge tone="red">Suspended</Badge> : school.acceptingEnrolment === false ? <Badge tone="gold">Enrolment closed</Badge> : <Badge tone="green">Accepting enrolment</Badge>}
                  chevron
                />
              ))}
            </ListRows>
          )}
        </div>
        <div className="pv-col">
          {schools !== null && schools.length > 0 && (
            <>
              <SectionTitle title="Online for chat and live lessons" />
              <ListRows>
                {schools.map((school) => (
                  <div key={school.id} className="pv-row">
                    <span className="pv-well"><GraduationCap size={20} aria-hidden /></span>
                    <span className="pv-row-text"><strong>{school.name}</strong><small>{school.status === "suspended" ? "Suspended by Peebee" : onlineReady !== true ? "Availability unavailable" : school.availableOnline === false ? "Offline" : "Online"}</small></span>
                    {onlineReady === true && <Toggle checked={school.availableOnline !== false} disabled={school.status === "suspended" || onlineBusy !== null} onChange={(next) => void setOnline(school, next)} label={'Online for ' + school.name} />}
                  </div>
                ))}
              </ListRows>
              <p className="text-ink-500" style={{ fontSize: 14 }}>This changes one school. Existing sessions, recordings and enrolment are not changed.</p>
              {onlineReady === false && <InfoBox tone="note">Changing school availability isn&apos;t available yet.</InfoBox>}
              {onlineError && <InfoBox tone="error">{onlineError}</InfoBox>}
              <SectionTitle title="Accepting enrolment" />
              <ListRows>
                {schools.map((school) => {
                  const on = school.acceptingEnrolment !== false;
                  return (
                    <div key={school.id} className="pv-row">
                      <span className="pv-well"><GraduationCap size={20} aria-hidden /></span>
                      <span className="pv-row-text"><strong>{school.name}</strong><small>{school.status === "suspended" ? "Suspended by Peebee" : on ? "New students can enrol" : "New enrolments are closed"}</small></span>
                      <Toggle checked={on} disabled={school.status === "suspended" || enrolBusy === school.id || enrolReady !== true} onChange={(next) => void setEnrolment(school, next)} label={'Accepting enrolment for ' + school.name} />
                    </div>
                  );
                })}
              </ListRows>
              <p className="text-ink-500" style={{ fontSize: 14 }}>Separate from Online / Offline. Current students keep their courses either way.</p>
              {enrolReady === false && <InfoBox tone="note">Changing enrolment isn&apos;t available yet.</InfoBox>}
              {enrolError && <InfoBox tone="error">{enrolError}</InfoBox>}
            </>
          )}
          <SectionTitle title="Profile" />
          <ListRows>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Provider root profile. */}
            <a href="/?tab=account#learn" className="pv-row">
              <span className="pv-well"><Pencil size={18} aria-hidden /></span>
              <span className="pv-row-text"><strong>School details on your profile</strong><small>Name, tagline, about and location</small></span>
            </a>
          </ListRows>
          <SectionTitle title="Sandbox" />
          <Card className="pv-card--stack">
            <p className="text-ink-500">Practise with demo schools. Nothing real changes.</p>
            <div className="pv-actions">
              <ButtonLink href="/practice" variant="primary">Practice guide</ButtonLink>
              {practice ? (
                <button type="button" className="pv-button" onClick={() => { exitPracticeMode("learner"); window.location.reload(); }}>Exit sandbox</button>
              ) : (
                <button type="button" className="pv-button" onClick={() => { void launchPractice("learner").then((path) => window.location.assign(providerPath(path))); }}>Turn on sandbox</button>
              )}
            </div>
          </Card>
          <ListRows>
            <ListRow href="/help" icon={<LifeBuoy />} title="Help & support" chevron />
          </ListRows>
        </div>
      </div>
    </div>
  );
}

function StandaloneAccount() {
  const { user, activeStream, logout } = useLearnAuth();
  const [theme, setTheme] = useState<Theme>("auto");
  const [practice, setPractice] = useState(false);

  useEffect(() => {
    setPractice(isPracticeMode());
    try {
      const stored = localStorage.getItem("peebee-theme");
      if (stored === "light" || stored === "dark" || stored === "auto") setTheme(stored);
    } catch {
      /* private mode */
    }
  }, []);

  function changeTheme(next: Theme) {
    setTheme(next);
    try {
      localStorage.setItem("peebee-theme", next);
      const effective = next === "auto" ? (new Date().getHours() >= 6 && new Date().getHours() < 19 ? "light" : "dark") : next;
      document.documentElement.setAttribute("data-theme", effective);
    } catch {
      /* private mode */
    }
  }

  if (!user) return null;
  const themes: { id: Theme; label: string; icon: typeof Sun }[] = [
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
    { id: "auto", label: "Auto", icon: Laptop },
  ];

  return (
    <div className="space-y-5 pb-6">
      <section className={`${cardCls} flex items-center gap-4 p-5`}>
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gold/20 text-xl font-bold text-gold" aria-hidden>
          {user.name.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-2xl font-black text-ink">{user.name}</h1>
          <p className="truncate text-base text-ink-500">{user.email || user.phone}</p>
          <Chip tone="gold">{STREAM_UI[activeStream].title}</Chip>
        </div>
      </section>

      <section className={`${cardCls} space-y-3 p-5`}>
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
            <FlaskConical className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <h3 className="text-xl font-bold text-ink">Sandbox</h3>
            <p className="mt-0.5 text-base text-ink-500">
              Practise with demo schools. Nothing real changes.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/practice" className="inline-flex min-h-14 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-lg font-semibold text-ink-gold">
            Practice guide <ChevronRight className="h-5 w-5" aria-hidden />
          </Link>
          {practice ? (
            <Button
              variant="secondary"
              onClick={() => {
                exitPracticeMode("learner");
                window.location.reload();
              }}
            >
              Exit sandbox
            </Button>
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                void launchPractice("learner").then((path) => window.location.assign(providerPath(path)));
              }}
            >
              Turn on sandbox
            </Button>
          )}
        </div>
      </section>

      <section className={`${cardCls} space-y-3 p-5`}>
        <h3 className="text-xl font-bold text-ink">Appearance</h3>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
          {themes.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={theme === t.id}
              onClick={() => changeTheme(t.id)}
              className={`flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border p-3 text-lg font-bold transition ${
                theme === t.id ? "border-gold bg-gold/10 text-gold" : "border-[var(--border-faint)] text-ink-500 hover:text-ink"
              }`}
            >
              <t.icon className="h-6 w-6" aria-hidden />
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <Link href="/help" className="home-card flex min-h-16 items-center gap-3 !rounded-2xl text-xl font-bold text-ink">
        <LifeBuoy className="h-7 w-7 text-gold" strokeWidth={1.75} aria-hidden />
        <span className="flex-1">Help &amp; support</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-500/60" strokeWidth={1.75} aria-hidden />
      </Link>
      <Button variant="danger" className="w-full" onClick={logout}>
        <LogOut className="h-6 w-6" aria-hidden /> Sign out
      </Button>
    </div>
  );
}
