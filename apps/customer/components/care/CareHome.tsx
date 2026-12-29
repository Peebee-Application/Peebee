"use client";

import { Ambulance, Bell, CalendarDays, Clock, FlaskConical, FolderLock, Globe, HandCoins, HandHeart, Languages, MapPin, Phone, Pill, Plus, Siren, Stethoscope, Syringe } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { CareAppointment, CareDependant, CareLocale } from "@peebee/shared";
import { api } from "../../lib/api";
import { CARE_LOCALES, setCareLocale, useCareLocale } from "../../lib/care-locale";
import { isUpcoming, isoDate, timeLabel, visitTag } from "../../lib/care-ui";
import { careHref, CareAvatar, CareDateBlock, CareDock, CareOption, CareRoundButton, CareSearch, CareSheet, CareTag, CareTitle } from "./CareUi";

const TILES = [
  { id: "doctors", label: "Doctors", icon: Stethoscope, href: "/care/doctors" },
  { id: "visits", label: "Visits", icon: CalendarDays, href: "/care/visits" },
  { id: "tests", label: "Tests", icon: FlaskConical, href: "/care/tests" },
  { id: "records", label: "Records", icon: FolderLock, href: "/care/records" },
  { id: "refills", label: "Refills", icon: Pill, href: "/care/refills" },
  { id: "nurse", label: "Nurse", icon: HandHeart, href: "/care/nurse" },
  { id: "fund", label: "Fund", icon: HandCoins, href: "/care/fund" },
  { id: "reminders", label: "Reminders", icon: Syringe, href: "/care/reminders" },
] as const;

export function CareHome() {
  const router = useRouter();
  const go = (href: string) => router.push(careHref(href));
  const locale = useCareLocale();
  const [query, setQuery] = useState("");
  const [langOpen, setLangOpen] = useState(false);
  const [lang, setLang] = useState<CareLocale>(locale);
  const [next, setNext] = useState<CareAppointment | null>(null);
  const [dependants, setDependants] = useState<CareDependant[]>([]);
  const [counts, setCounts] = useState({ notes: 0, visits: 0, reminders: 0 });

  useEffect(() => {
    let live = true;
    const today = isoDate(new Date());
    void Promise.allSettled([api.careMyAppointments(), api.careDependants(), api.careNotifications(), api.careWaitlist(), api.careReminders()]).then(([a, d, n, w, r]) => {
      if (!live) return;
      const upcoming = a.status === "fulfilled" ? a.value.appointments.filter((x) => isUpcoming(x, today)).sort((x, y) => (x.appointment_date + x.slot_start).localeCompare(y.appointment_date + y.slot_start)) : [];
      setNext(upcoming[0] ?? null);
      setDependants(d.status === "fulfilled" ? d.value.dependants : []);
      const soon = isoDate(new Date(Date.now() + 14 * 86400000));
      setCounts({
        notes: n.status === "fulfilled" ? n.value.notifications.length : 0,
        visits: w.status === "fulfilled" ? w.value.waitlist.filter((x) => x.status === "offered").length : 0,
        reminders: r.status === "fulfilled" ? r.value.reminders.filter((x) => x.status === "scheduled" && x.due_date <= soon).length : 0,
      });
    });
    return () => { live = false; };
  }, []);

  const badge = (id: string) => id === "visits" ? counts.visits : id === "reminders" ? counts.reminders : 0;
  const tag = next ? visitTag(next.status) : null;
  return <div className="care">
    <CareTitle title="Care">
      <CareRoundButton icon={Languages} label="Language" onClick={() => { setLang(locale); setLangOpen(true); }} />
      <CareRoundButton icon={Bell} label="Updates" badge={counts.notes} onClick={() => go("/care/updates")} />
    </CareTitle>
    <form onSubmit={(e) => { e.preventDefault(); go("/care/doctors" + (query.trim() ? "?q=" + encodeURIComponent(query.trim()) : "")); }}>
      <CareSearch value={query} onChange={setQuery} placeholder="Search doctors, tests, clinics" onFilter={() => go("/care/doctors?filters=1")} />
    </form>
    <div className="care-emerg">
      <span className="ico" aria-hidden><Siren size={22} /></span>
      <a href="tel:999"><Phone size={18} aria-hidden /> Call 999</a>
      <Link className="solid" href={careHref("/ride/ambulance")}><Ambulance size={18} aria-hidden /> Ambulance</Link>
    </div>
    {next && <button type="button" className="care-card care-up" onClick={() => go("/care/visits?id=" + encodeURIComponent(next.id))}>
      <CareDateBlock iso={next.appointment_date} />
      <span className="care-tx">
        <b>{next.practitioner_name}</b>
        <span className="care-line"><Clock size={14} aria-hidden /><span>{timeLabel(next.slot_start)} · for {next.dependant_name ?? "me"}</span></span>
        <span className="care-line"><MapPin size={14} aria-hidden /><span>{next.facility_name}</span></span>
      </span>
      {tag && <CareTag tone={tag.tone}>{tag.label}</CareTag>}
    </button>}
    <nav className="care-tiles" aria-label="Care sections">
      {TILES.map((t) => <Link key={t.id} href={careHref(t.href)} className="care-tile">
        <span className="ci"><t.icon size={26} aria-hidden />{badge(t.id) ? <span className="care-badge">{badge(t.id)}</span> : null}</span>{t.label}
      </Link>)}
    </nav>
    <div className="care-card care-fam">
      <b>Family</b>
      {dependants.slice(0, 3).map((d) => <Link key={d.id} href={careHref("/care/family")} aria-label={d.full_name}><CareAvatar name={d.full_name} /></Link>)}
      <Link href={careHref("/care/family?add=1")} aria-label="Add family"><span className="care-av grey"><Plus size={22} aria-hidden /></span></Link>
    </div>
    {langOpen && <CareSheet title="Language" close={() => setLangOpen(false)}>
      <div className="care-list" role="radiogroup" aria-label="Language">
        {CARE_LOCALES.map((l) => <CareOption key={l.value} on={lang === l.value} onClick={() => setLang(l.value)} icon={Globe} label={l.label} />)}
      </div>
      <CareDock label={"Use " + (CARE_LOCALES.find((l) => l.value === lang)?.label ?? "English")} onClick={() => { setCareLocale(lang); setLangOpen(false); }} />
    </CareSheet>}
  </div>;
}
