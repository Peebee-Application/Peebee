"use client";
/* eslint-disable @next/next/no-img-element */
import { Accessibility, Activity, BadgeCheck, CalendarDays, ChevronRight, Clock, Droplet, Eye, FlaskConical, HandCoins, Hospital, MapPin, ScanLine, Smile, Stethoscope, Syringe, TestTube } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { createElement, useEffect, useState } from "react";
import type { CareFacilityListing, CareFacilityService, CarePractitionerListing, CareServiceCategory } from "@peebee/shared";
import { CcSegmented, cx } from "../clarion/circles/controls";
import { api, errorMessage } from "../../lib/api";
import { parseList, professionLabel, ugx } from "../../lib/care-ui";
import { careHref, CareDock, CareEmpty, CareKv, CareLoading, CareSearch, CareSheet, CareStatus, CareTitle } from "./CareUi";
import { AskToPaySheet } from "./CarePay";

const CATS: Array<{ value: CareServiceCategory; label: string }> = [
  { value: "laboratory", label: "Lab" },
  { value: "imaging", label: "Scans" },
  { value: "dental", label: "Dental" },
  { value: "optical", label: "Eyes" },
  { value: "vaccination", label: "Vaccines" },
];
const CAT_ICON: Record<string, typeof FlaskConical> = { laboratory: FlaskConical, imaging: ScanLine, dental: Smile, optical: Eye, vaccination: Syringe, consultation: Stethoscope };
const AVAIL: Record<string, { label: string; tone: string }> = {
  available: { label: "Available", tone: "var(--cc-green)" },
  reagents_out: { label: "Reagents out", tone: "#E08A00" },
  equipment_maintenance: { label: "Machine down", tone: "#E08A00" },
  unavailable: { label: "Not today", tone: "var(--cc-red)" },
};
const testIcon = (s: CareFacilityService) => /sugar|hba1c/i.test(s.service_name) ? Droplet : /malaria/i.test(s.service_name) ? TestTube : CAT_ICON[s.category] ?? FlaskConical;

function TestCard({ s, on, onClick }: { s: CareFacilityService; on?: boolean; onClick: () => void }) {
  const av = AVAIL[s.availability_status] ?? AVAIL.available;
  return <button type="button" aria-pressed={!!on} className={cx("care-card care-pick care-up", on && "on")} style={{ padding: 14 }} onClick={onClick}>
    <span className="care-av" style={{ borderRadius: 14 }}>{createElement(testIcon(s), { size: 22, "aria-hidden": true })}</span>
    <span className="care-tx">
      <b style={{ fontSize: 16 }}>{s.service_name}</b>
      <span className="care-line"><MapPin size={14} aria-hidden /><span>{s.facility_name}{s.area ? " · " + s.area.split(",")[0] : ""}</span></span>
      <span className="care-line"><span style={{ width: 8, height: 8, borderRadius: 9, background: av.tone }} aria-hidden /><span style={{ color: "var(--cc-ink)", fontWeight: 700 }}>{av.label}</span>{s.turnaround_text && <><Clock size={14} aria-hidden /><span>{s.turnaround_text}</span></>}</span>
    </span>
    <span className="care-amt">{s.price_ugx ? ugx(s.price_ugx) : "Free"}<small>{s.price_ugx ? "UGX" + (s.is_estimate ? " · est." : "") : ""}</small></span>
  </button>;
}

export function TestSheet({ s, close }: { s: CareFacilityService; close: () => void }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const Icon = testIcon(s);
  const av = AVAIL[s.availability_status] ?? AVAIL.available;
  return <CareSheet title={s.service_name} close={close} icon={Icon}>
    <div className="care-meta"><span>{CATS.find((c) => c.value === s.category)?.label ?? "Test"}</span><span className="care-amt" style={{ fontSize: 24 }}>{s.price_ugx ? ugx(s.price_ugx) : "Free"}<small>{s.price_ugx ? "UGX" : ""}</small></span></div>
    <CareKv rows={[{ icon: MapPin, label: "Where", value: s.facility_name ?? "" }, s.turnaround_text ? { icon: Clock, label: "Results", value: s.turnaround_text } : null, { icon: Activity, label: "Today", value: <span style={{ color: av.tone }}>{av.label}</span> }]} />
    {s.prep_instructions && <div className="care-card" style={{ background: "var(--cc-soft)", boxShadow: "none" }}><p className="care-sec" style={{ margin: "0 0 6px" }}>Before you go</p><b>{s.prep_instructions}</b></div>}
    {s.price_ugx > 0 && <button type="button" className="care-link" onClick={() => setAsking(true)}><span className="ci"><HandCoins size={20} aria-hidden /></span><span>Ask someone to pay<small>UGX {ugx(s.price_ugx)}</small></span><ChevronRight size={20} aria-hidden /></button>}
    {!asking && <CareDock label="See the lab" icon={Hospital} onClick={() => router.push(careHref("/care/clinic?id=" + encodeURIComponent(s.facility_id)))} />}
    {asking && <AskToPaySheet mode="care_lab_test" title={s.service_name} amount={s.price_ugx} facility={s.facility_name ?? "Lab"} entityType="care_facility_service" entityId={s.id} icon={Icon} close={() => setAsking(false)} />}
  </CareSheet>;
}

export function CareTests() {
  const [cat, setCat] = useState<CareServiceCategory>("laboratory");
  const [q, setQ] = useState("");
  const [list, setList] = useState<CareFacilityService[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<CareFacilityService | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setError(null);
      void api.careDirectoryServices({ category: cat, q: q.trim() || undefined }).then((r) => { if (live) setList(r.services); }, (e) => { if (live) { setList([]); setError(errorMessage(e)); } });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [cat, q]);
  const chosen = list?.find((s) => s.id === selected) ?? null;
  return <div className="care">
    <CareTitle title="Tests" />
    <CareSearch value={q} onChange={setQ} placeholder="Search tests & scans" />
    <div className="care-bleed" role="radiogroup" aria-label="Kind of test">{CATS.map((c) => <button key={c.value} type="button" role="radio" aria-checked={cat === c.value} className={cx("care-chip", cat === c.value && "on")} onClick={() => { setCat(c.value); setSelected(null); setList(null); }}>{c.label}</button>)}</div>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {!list ? <CareLoading /> : list.length === 0 ? <CareEmpty icon={FlaskConical} title="No tests here yet" /> : <div className="care-list">{list.map((s) => <TestCard key={s.id} s={s} on={s.id === selected} onClick={() => s.id === selected ? setOpen(s) : setSelected(s.id)} />)}</div>}
    {chosen && !open && <CareDock label="Book a test" sublabel={chosen.service_name + (chosen.price_ugx ? " · UGX " + ugx(chosen.price_ugx) : "")} icon={FlaskConical} back={() => setSelected(null)} onClick={() => setOpen(chosen)} />}
    {open && <TestSheet s={open} close={() => setOpen(null)} />}
  </div>;
}

/** Clinic profile: doctors, tests and info for one verified facility. */
export function CareClinic() {
  const router = useRouter();
  const id = useSearchParams().get("id") ?? "";
  const [facility, setFacility] = useState<CareFacilityListing | null | undefined>(undefined);
  const [doctors, setDoctors] = useState<CarePractitionerListing[]>([]);
  const [tests, setTests] = useState<CareFacilityService[]>([]);
  const [tab, setTab] = useState<"doctors" | "tests" | "info">("doctors");
  const [openTest, setOpenTest] = useState<CareFacilityService | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.allSettled([api.careDirectoryFacilities(), api.careDirectoryPractitioners({ sort: "name_asc" }), api.careDirectoryServices({})]).then(([f, p, s]) => {
      if (!live) return;
      setFacility(f.status === "fulfilled" ? f.value.facilities.find((x) => x.id === id) ?? null : null);
      setDoctors(p.status === "fulfilled" ? p.value.practitioners.filter((x) => x.facility_id === id) : []);
      setTests(s.status === "fulfilled" ? s.value.services.filter((x) => x.facility_id === id) : []);
    });
    return () => { live = false; };
  }, [id]);
  const back = () => router.back();
  if (facility === undefined) return <div className="care"><CareLoading /></div>;
  if (!facility) return <div className="care"><CareEmpty icon={Hospital} title="Clinic not found" /></div>;
  let hours = "";
  try { const h = JSON.parse(facility.operating_hours_json); hours = typeof h === "string" ? h : h?.text ?? ""; } catch { hours = ""; }
  return <div className="care">
    <div className="care-hero icon"><Hospital size={64} aria-hidden /></div>
    <div className="care-card care-float">
      <div className="care-name" style={{ fontSize: 24, display: "flex", alignItems: "center", gap: 6 }}>{facility.name}<BadgeCheck size={22} className="care-vb" aria-label="Verified" /></div>
      <div className="care-line"><span>{facility.facility_type === "consulting_room" ? "Rooms" : facility.facility_type === "clinic" ? "Clinic" : "Hospital"} · {[facility.area, facility.district].filter(Boolean).join(", ")}</span></div>
    </div>
    <CcSegmented value={tab} onChange={setTab} label="Clinic" options={[{ value: "doctors", label: "Doctors" }, { value: "tests", label: "Tests" }, { value: "info", label: "Info" }]} />
    {tab === "doctors" && (doctors.length ? <div className="care-bleed care-photos">{doctors.map((d) => <button key={d.practitioner_id + d.affiliation_id} type="button" className="p" onClick={() => router.push(careHref("/care/doctors?q=" + encodeURIComponent(d.full_name)))}>
      {d.photo_url ? <img src={d.photo_url} alt="" /> : <span className="care-hero icon" style={{ height: 120, margin: 0 }}><Stethoscope size={32} /></span>}
      <div>{d.full_name.replace(/^Dr\.\s*/, "Dr. ").split(" ").slice(0, 2).join(" ")}<small>{parseList(d.specialties_json)[0] ?? professionLabel(d.profession)}</small></div>
    </button>)}</div> : <CareEmpty icon={Stethoscope} title="No doctors listed" />)}
    {tab === "tests" && (tests.length ? <div className="care-list">{tests.map((s) => <TestCard key={s.id} s={s} onClick={() => setOpenTest(s)} />)}</div> : <CareEmpty icon={FlaskConical} title="No tests listed" />)}
    <div className="care-card"><CareKv rows={[hours ? { icon: CalendarDays, label: "Open", value: hours } : null, facility.accessibility_notes ? { icon: Accessibility, label: "Access", value: facility.accessibility_notes } : null, facility.address ? { icon: MapPin, label: "Address", value: facility.address } : null]} /></div>
    {!openTest && <CareDock label="Book a doctor here" icon={Stethoscope} back={back} onClick={() => router.push(careHref("/care/doctors?q=" + encodeURIComponent(facility.name)))} />}
    {openTest && <TestSheet s={openTest} close={() => setOpenTest(null)} />}
  </div>;
}
