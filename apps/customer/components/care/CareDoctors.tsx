"use client";
/* eslint-disable @next/next/no-img-element */
import { Accessibility, BadgeCheck, Building2, CalendarDays, CalendarPlus, Clock, DoorOpen, Flag, Hospital, Hourglass, Languages, MapPin, MessageSquareWarning, Moon, Navigation, Receipt, ChevronRight, Send, Share2, ShieldCheck, Stethoscope, Sun, Sunrise, User, UserPlus, Wallet } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CareDependant, CarePractitionerListing, CareSlotOption } from "@peebee/shared";
import { CcSegmented, CcSelect, CcSlider, cx } from "../clarion/circles/controls";
import { api, errorMessage } from "../../lib/api";
import { useCareLocale, CARE_LOCALES } from "../../lib/care-locale";
import { activeFilterCount, dayLabel, dayPartOf, isoDate, parseList, professionLabel, PROFESSIONS, RADIUS_OPTIONS, shortName, slotsByPart, SORT_OPTIONS, timeLabel, ugx, type CareProfession, type CareSort, type DayPart } from "../../lib/care-ui";
import { careHref, CareAvatar, CareDateBlock, CareDays, CareDayParts, CareDock, CareDone, CareEmpty, CareKv, CareLoading, CareOption, CareSearch, CareSheet, CareSlots, CareStatus, CareSteps, CareTag, CareTitle } from "./CareUi";

type Filters = { profession: CareProfession; radius: number | null; city: string; language: string; maxFee: number | null; sort: CareSort; facilityType: string };
const DEFAULTS: Filters = { profession: "all", radius: 5, city: "", language: "", maxFee: null, sort: "nearest", facilityType: "" };
const PART_ICONS = { morning: Sunrise, afternoon: Sun, evening: Moon };
const CITIES = ["Entebbe", "Kampala", "Wakiso", "Mukono", "Jinja", "Mbarara", "Gulu"];
const LANGS = ["English", "Luganda", "Runyankole", "Lusoga", "Kiswahili"];

function useCoords() {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((p) => setCoords({ lat: p.coords.latitude, lng: p.coords.longitude }), () => undefined, { maximumAge: 300000, timeout: 8000 });
  }, []);
  return coords;
}

async function search(f: Filters, q: string, coords: { lat: number; lng: number } | null) {
  const res = await api.careDirectoryPractitioners({
    q: q.trim() || undefined,
    profession: f.profession === "all" ? undefined : f.profession,
    district: f.city || undefined,
    language: f.language || undefined,
    max_fee_ugx: f.maxFee ?? undefined,
    facility_type: f.facilityType || undefined,
    lat: coords?.lat, lng: coords?.lng,
    radius_km: f.radius ?? undefined,
    sort: f.sort,
  });
  return res.practitioners;
}

export function DoctorCard({ p, on, onClick, onOpen }: { p: CarePractitionerListing; on?: boolean; onClick: () => void; onOpen?: () => void }) {
  const specialty = parseList(p.specialties_json)[0] ?? professionLabel(p.profession);
  return <div className={cx("care-card care-doc care-pick", on && "on")}>
    <button type="button" onClick={onOpen ?? onClick} aria-label={"Open " + p.full_name} style={{ border: 0, padding: 0, background: "none" }}>
      {p.photo_url ? <img className="care-photo" src={p.photo_url} alt="" /> : <span className="care-photo care-av lg">{p.full_name.slice(0, 1)}</span>}
    </button>
    <button type="button" aria-pressed={!!on} onClick={onClick} style={{ flex: 1, minWidth: 0, display: "flex", gap: 12, alignItems: "center", border: 0, background: "none", padding: 0, textAlign: "left" }}>
      <span className="care-tx">
        <span className="care-name" style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.full_name}</span><BadgeCheck size={18} className="care-vb" aria-label="Verified" /></span>
        <span className="care-line"><span>{p.profession && p.profession !== "doctor" ? professionLabel(p.profession) + " · " + specialty : specialty}</span></span>
        <span className="care-line"><MapPin size={14} aria-hidden /><span>{p.distance_km != null ? <b style={{ color: "var(--cc-ink)" }}>{p.distance_km.toFixed(1)} km</b> : null}{p.distance_km != null ? " · " : ""}{p.facility_name}</span></span>
      </span>
      <span className="care-amt">{ugx(p.consultation_fee_ugx)}<small>UGX{p.is_facility_estimate ? " · est." : ""}</small></span>
    </button>
  </div>;
}

export function CareDoctors() {
  const router = useRouter();
  const params = useSearchParams();
  const coords = useCoords();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [filters, setFilters] = useState<Filters>(DEFAULTS);
  const [list, setList] = useState<CarePractitionerListing[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(params.get("filters") === "1");
  const [radiusOpen, setRadiusOpen] = useState(false);
  const [profile, setProfile] = useState<CarePractitionerListing | null>(null);
  const [booking, setBooking] = useState<CarePractitionerListing | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setList(await search(filters, q, coords)); } catch (e) { setError(errorMessage(e)); setList([]); }
  }, [filters, q, coords]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const chosen = list?.find((p) => p.practitioner_id + p.affiliation_id === selected) ?? null;
  if (booking) return <CareBook doctor={booking} close={() => setBooking(null)} done={() => router.push(careHref("/care/visits"))} />;
  if (profile) return <DoctorProfile p={profile} back={() => setProfile(null)} book={() => setBooking(profile)} />;
  const count = activeFilterCount(filters);
  return <div className="care">
    <CareTitle title="Doctors" />
    <CareSearch value={q} onChange={setQ} placeholder="Search doctors & nurses" onFilter={() => setFilterOpen(true)} filterCount={count} />
    <div className="care-bleed" role="radiogroup" aria-label="Who">
      {PROFESSIONS.map((p) => <button key={p.value} type="button" role="radio" aria-checked={filters.profession === p.value} className={cx("care-chip", filters.profession === p.value && "on")} onClick={() => setFilters({ ...filters, profession: p.value })}>{p.label}</button>)}
    </div>
    <div className="care-meta">
      <span>{list ? list.length + " near you" + (filters.city ? " · " + filters.city : "") : " "}</span>
      <button type="button" className="care-pillbtn" onClick={() => setRadiusOpen(true)}><Navigation size={16} aria-hidden />{filters.radius ? "Within " + filters.radius + " km" : "Any distance"}</button>
    </div>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {!list ? <CareLoading /> : list.length === 0 ? <CareEmpty icon={Stethoscope} title="No one here yet">
      <div className="care-pair" style={{ width: "100%" }}><button type="button" className="care-btn" onClick={() => { setFilters(DEFAULTS); setQ(""); }}>Clear filters</button><button type="button" className="care-btn ink" onClick={() => setFilters({ ...filters, radius: null, city: "" })}>Any distance</button></div>
    </CareEmpty> : <div className="care-list">
      {list.map((p) => { const key = p.practitioner_id + p.affiliation_id; return <DoctorCard key={key} p={p} on={key === selected} onClick={() => key === selected ? setProfile(p) : setSelected(key)} onOpen={() => setProfile(p)} />; })}
    </div>}
    {chosen && <CareDock label="Book a visit" sublabel={shortName(chosen.full_name) + " · UGX " + ugx(chosen.consultation_fee_ugx)} icon={CalendarDays} back={() => setSelected(null)} onClick={() => setBooking(chosen)} />}
    {filterOpen && <FilterSheet value={filters} q={q} coords={coords} close={() => setFilterOpen(false)} apply={(f) => { setFilters(f); setFilterOpen(false); }} />}
    {radiusOpen && <CareSheet title="Distance" close={() => setRadiusOpen(false)}>
      <div className="care-list" role="radiogroup" aria-label="Distance">{RADIUS_OPTIONS.map((r) => <CareOption key={String(r)} on={filters.radius === r} onClick={() => { setFilters({ ...filters, radius: r }); setRadiusOpen(false); }} icon={Navigation} label={r ? "Within " + r + " km" : "Any distance"} />)}</div>
    </CareSheet>}
  </div>;
}

function FilterSheet({ value, q, coords, close, apply }: { value: Filters; q: string; coords: { lat: number; lng: number } | null; close: () => void; apply: (f: Filters) => void }) {
  const [f, setF] = useState(value);
  const [n, setN] = useState<number | null>(null);
  useEffect(() => { let live = true; const t = setTimeout(() => { void search(f, q, coords).then((r) => { if (live) setN(r.length); }, () => { if (live) setN(null); }); }, 200); return () => { live = false; clearTimeout(t); }; }, [f, q, coords]);
  return <CareSheet title="Filters" close={close}>
    <p className="care-sec">Who</p>
    <div className="care-bleed" role="radiogroup" aria-label="Who">{PROFESSIONS.filter((p) => p.value !== "all").map((p) => <button key={p.value} type="button" role="radio" aria-checked={f.profession === p.value} className={cx("care-chip", f.profession === p.value && "on")} onClick={() => setF({ ...f, profession: f.profession === p.value ? "all" : p.value })}>{p.label}</button>)}</div>
    <p className="care-sec">Distance</p>
    <div className="care-km">{f.radius ?? "Any"}{f.radius ? <small>km</small> : null}</div>
    <div className="care-radius" role="radiogroup" aria-label="Distance">{RADIUS_OPTIONS.map((r) => <button key={String(r)} type="button" role="radio" aria-checked={f.radius === r} className={cx(f.radius === r && "on")} onClick={() => setF({ ...f, radius: r })}>{r ? r + " km" : "Any"}</button>)}</div>
    <CcSelect label="City or town" value={f.city} onChange={(city) => setF({ ...f, city: city === "any" ? "" : city })} icon={MapPin} placeholder="Anywhere" options={[{ value: "any", label: "Anywhere" }, ...CITIES.map((c) => ({ value: c, label: c }))]} />
    <CcSelect label="Language" value={f.language} onChange={(language) => setF({ ...f, language: language === "any" ? "" : language })} icon={Languages} placeholder="Any language" options={[{ value: "any", label: "Any language" }, ...LANGS.map((l) => ({ value: l, label: l }))]} />
    <p className="care-sec">Fee up to</p>
    <div className="care-money"><div className="big"><small>UGX</small>{f.maxFee ? ugx(f.maxFee) : "Any"}</div>
      <CcSlider value={f.maxFee ?? 200000} onChange={(v) => setF({ ...f, maxFee: v >= 200000 ? null : v })} min={10000} max={200000} step={5000} label="Fee up to" format={(v) => v >= 200000 ? "Any" : "UGX " + ugx(v)} /></div>
    <p className="care-sec">Sort by</p>
    <div className="care-grid" role="radiogroup" aria-label="Sort by">{SORT_OPTIONS.map((s, i) => <CareOption key={s.value} className={SORT_OPTIONS.length % 2 === 1 && i === SORT_OPTIONS.length - 1 ? "full" : undefined} on={f.sort === s.value} onClick={() => setF({ ...f, sort: s.value })} label={s.label} />)}</div>
    <p className="care-sec">Place</p>
    <div className="care-grid c3" role="radiogroup" aria-label="Place">
      {[{ v: "hospital", l: "Hospital", i: Hospital }, { v: "clinic", l: "Clinic", i: Building2 }, { v: "consulting_room", l: "Rooms", i: DoorOpen }].map((o) => <CareOption key={o.v} col on={f.facilityType === o.v} onClick={() => setF({ ...f, facilityType: f.facilityType === o.v ? "" : o.v })} icon={o.i} label={o.l} />)}
    </div>
    <CareDock label={n == null ? "Show results" : "Show " + n + " result" + (n === 1 ? "" : "s")} onClick={() => apply(f)} />
  </CareSheet>;
}

function DoctorProfile({ p, back, book }: { p: CarePractitionerListing; back: () => void; book: () => void }) {
  const [tab, setTab] = useState<"about" | "clinic" | "fees">("clinic");
  const [report, setReport] = useState(false);
  const [waitlist, setWaitlist] = useState(false);
  const specialties = parseList(p.specialties_json);
  const languages = parseList(p.languages_json);
  return <div className="care">
    <div className="care-hero">{p.photo_url ? <img src={p.photo_url} alt="" /> : null}</div>
    <div className="care-card care-float">
      <div className="care-name" style={{ fontSize: 24, display: "flex", alignItems: "center", gap: 6 }}>{p.full_name}<BadgeCheck size={22} className="care-vb" aria-label="Verified" /></div>
      <div className="care-line" style={{ margin: "4px 0 10px" }}><span>{[specialties[0] ?? professionLabel(p.profession), p.qualifications].filter(Boolean).join(" · ")}</span></div>
      <div className="care-badges"><CareTag><ShieldCheck size={14} aria-hidden />{p.licensing_body} verified</CareTag>{languages.slice(0, 3).map((l) => <CareTag key={l}>{l}</CareTag>)}</div>
    </div>
    <CcSegmented value={tab} onChange={setTab} label="Doctor details" options={[{ value: "about", label: "About" }, { value: "clinic", label: "Clinic" }, { value: "fees", label: "Fees" }]} />
    <div className="care-card">
      {tab === "about" && <CareKv rows={[{ icon: Stethoscope, label: "Works as", value: professionLabel(p.profession) }, specialties.length > 0 && { icon: BadgeCheck, label: "Focus", value: specialties.join(", ") }, { icon: ShieldCheck, label: "Licence", value: p.registration_number }, languages.length > 0 && { icon: Languages, label: "Speaks", value: languages.join(", ") }, p.bio ? { icon: User, label: "About", value: p.bio } : null]} />}
      {tab === "clinic" && <CareKv rows={[{ icon: Hospital, label: p.facility_name, value: p.facility_type === "consulting_room" ? "Rooms" : p.facility_type === "clinic" ? "Clinic" : "Hospital" }, { icon: MapPin, label: "Area", value: [p.area, p.district].filter(Boolean).join(", ") }, p.accessibility_notes ? { icon: Accessibility, label: "Access", value: p.accessibility_notes } : null, { icon: Receipt, label: "Visit fee", value: "UGX " + ugx(p.consultation_fee_ugx) }]} />}
      {tab === "fees" && <CareKv rows={[{ icon: Receipt, label: "Visit fee", value: "UGX " + ugx(p.consultation_fee_ugx) + (p.is_facility_estimate ? " est." : "") }, { icon: Wallet, label: "Pay with", value: parseList(p.accepted_payment_methods_json).map((m) => m.replace(/_/g, " ")).join(", ") || "At the clinic" }]} />}
    </div>
    <div className="care-rows">
      <button type="button" className="care-row" onClick={() => setWaitlist(true)}><span className="ci"><Hourglass size={20} aria-hidden /></span><span className="care-tx"><b style={{ fontSize: 16 }}>Join the waitlist</b></span></button>
      <a className="care-row" href={careHref("/care/clinic?id=" + encodeURIComponent(p.facility_id))}><span className="ci"><Hospital size={20} aria-hidden /></span><span className="care-tx"><b style={{ fontSize: 16 }}>{p.facility_name}</b></span></a>
      <button type="button" className="care-row" onClick={() => setReport(true)}><span className="ci"><Flag size={20} aria-hidden /></span><span className="care-tx"><b style={{ fontSize: 16 }}>Report</b></span></button>
    </div>
    {!report && !waitlist && <CareDock label="Book a visit" sublabel={"UGX " + ugx(p.consultation_fee_ugx)} icon={CalendarDays} back={back} onClick={book} />}
    {report && <ReportSheet entityType="practitioner" entityId={p.practitioner_id} close={() => setReport(false)} />}
    {waitlist && <WaitlistSheet doctor={p} close={() => setWaitlist(false)} />}
  </div>;
}

const REPORT_OPTIONS = [
  { v: "not_real", l: "Not real doctor", i: BadgeCheck },
  { v: "wrong_fee", l: "Wrong fee", i: Receipt },
  { v: "long_wait", l: "Long wait", i: Clock },
  { v: "rude", l: "Rude", i: MessageSquareWarning },
  { v: "other", l: "Something else", i: Flag },
];

export function ReportSheet({ entityType, entityId, close }: { entityType: string; entityId: string; close: () => void }) {
  const [cat, setCat] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const send = async () => {
    setBusy(true); setError(null);
    try { await api.careReportIncident({ entity_type: entityType, entity_id: entityId, category: cat, description: text.trim() || REPORT_OPTIONS.find((o) => o.v === cat)?.l || cat }); setDone(true); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return <CareSheet title="Report" close={close}>
    {done ? <CareDone title="Report sent" /> : <>
      <div className="care-grid" role="radiogroup" aria-label="What happened">{REPORT_OPTIONS.map((o, i) => <CareOption key={o.v} className={i === REPORT_OPTIONS.length - 1 ? "full" : undefined} on={cat === o.v} onClick={() => setCat(o.v)} icon={o.i} label={o.l} />)}</div>
      <textarea className="care-field multi" aria-label="Tell us more" placeholder="Tell us more" value={text} maxLength={600} onChange={(e) => setText(e.target.value)} />
      {error && <CareStatus tone="error">{error}</CareStatus>}
    </>}
    {done ? <CareDock label="Done" onClick={close} /> : <CareDock label="Send report" icon={Send} disabled={!cat} busy={busy} onClick={send} />}
  </CareSheet>;
}

export function WaitlistSheet({ doctor, close }: { doctor: CarePractitionerListing; close: () => void }) {
  const locale = useCareLocale();
  const [day, setDay] = useState(() => isoDate(new Date(Date.now() + 2 * 86400000)));
  const [deps, setDeps] = useState<CareDependant[]>([]);
  const [who, setWho] = useState("me");
  const [lang, setLang] = useState<string>(locale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => { void api.careDependants().then((r) => setDeps(r.dependants), () => undefined); }, []);
  const join = async () => {
    setBusy(true); setError(null);
    try { await api.careJoinWaitlist({ practitioner_id: doctor.practitioner_id, facility_id: doctor.facility_id, affiliation_id: doctor.affiliation_id, preferred_date: day, dependant_id: who === "me" ? undefined : who, preferred_language: lang as never }); setDone(true); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return <CareSheet title="Waitlist" close={close}>
    {done ? <CareDone title="You're on the waitlist" sub={<span className="care-line"><span>{dayLabel(day)} · {doctor.full_name}</span></span>} /> : <>
      <div className="care-card care-up" style={{ padding: 12 }}><CareAvatar name={doctor.full_name} src={doctor.photo_url} /><span className="care-tx"><b style={{ fontSize: 16 }}>{doctor.full_name}</b><span className="care-line"><span>{doctor.facility_name}</span></span></span></div>
      <p className="care-sec">Day</p>
      <CareDays value={day} onChange={setDay} />
      <CcSelect label="For" value={who} onChange={setWho} icon={User} options={[{ value: "me", label: "Me" }, ...deps.map((d) => ({ value: d.id, label: d.full_name }))]} />
      <CcSelect label="Message me in" value={lang} onChange={setLang} icon={Languages} options={CARE_LOCALES.map((l) => ({ value: l.value, label: l.label }))} />
      {error && <CareStatus tone="error">{error}</CareStatus>}
    </>}
    {done ? <CareDock label="Done" onClick={close} /> : <CareDock label="Join waitlist" icon={Hourglass} busy={busy} onClick={join} />}
  </CareSheet>;
}

/** Book a visit in three steps: who, time, check. */
function CareBook({ doctor, close, done }: { doctor: CarePractitionerListing; close: () => void; done: () => void }) {
  const [step, setStep] = useState(1);
  const [deps, setDeps] = useState<CareDependant[]>([]);
  const [who, setWho] = useState("me");
  const [day, setDay] = useState(() => isoDate(new Date(Date.now() + 86400000)));
  const [part, setPart] = useState<DayPart>("morning");
  const [slots, setSlots] = useState<CareSlotOption[] | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [slot, setSlot] = useState<CareSlotOption | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<{ ref: string } | null>(null);
  const [waitlist, setWaitlist] = useState(false);
  const router = useRouter();
  useEffect(() => { void api.careDependants().then((r) => setDeps(r.dependants), () => undefined); }, []);
  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the old day's slots before loading the new day
    setSlots(null); setSlot(null); setReason(null);
    void api.carePractitionerSlots(doctor.practitioner_id, { facility_id: doctor.facility_id, date: day }).then((r) => {
      if (!live) return;
      setSlots(r.slots); setReason(r.unavailable_reason ?? null);
      const parts = slotsByPart(r.slots.filter((s) => s.available > 0));
      setPart((p) => parts[p].length ? p : parts.morning.length ? "morning" : parts.afternoon.length ? "afternoon" : parts.evening.length ? "evening" : p);
    }, (e) => { if (live) { setSlots([]); setReason(errorMessage(e)); } });
    return () => { live = false; };
  }, [day, doctor.practitioner_id, doctor.facility_id]);
  const patient = who === "me" ? "Me" : deps.find((d) => d.id === who)?.full_name ?? "Me";
  const shown = useMemo(() => (slots ?? []).filter((s) => dayPartOf(s.slot_start) === part), [slots, part]);
  const submit = async () => {
    if (!slot) return;
    setBusy(true); setError(null);
    try {
      const res = await api.careBookAppointment({ practitioner_id: doctor.practitioner_id, facility_id: doctor.facility_id, affiliation_id: doctor.affiliation_id, appointment_date: day, slot_start: slot.slot_start, slot_end: slot.slot_end, dependant_id: who === "me" ? undefined : who });
      setBooked({ ref: res.booking_ref });
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  if (booked) return <div className="care">
    <CareDone title="Visit requested" sub={<><span className="care-line"><span>Booking ref</span></span><span className="ref">{booked.ref}</span></>} />
    <div className="care-card care-up"><CareDateBlock iso={day} /><span className="care-tx"><b>{doctor.full_name}</b><span className="care-line"><Clock size={14} aria-hidden /><span>{slot ? timeLabel(slot.slot_start) : ""} · for {patient === "Me" ? "me" : patient}</span></span><span className="care-line"><MapPin size={14} aria-hidden /><span>{doctor.facility_name}</span></span></span><CareTag tone="wait">Requested</CareTag></div>
    <div className="care-pair">
      <button type="button" className="care-btn" onClick={() => { const text = "Visit " + booked.ref + " with " + doctor.full_name + ", " + dayLabel(day) + (slot ? " " + timeLabel(slot.slot_start) : "") + " at " + doctor.facility_name; if (navigator.share) void navigator.share({ text }).catch(() => undefined); else void navigator.clipboard?.writeText(text); }}><Share2 size={18} aria-hidden />Share</button>
      <button type="button" className="care-btn ink" onClick={() => router.push(careHref("/care/reminders"))}><CalendarPlus size={18} aria-hidden />Remind me</button>
    </div>
    <CareDock label="Visits" icon={CalendarDays} back={close} onClick={done} />
  </div>;
  return <div className="care">
    <CareSteps kind="Book a visit" step={step} total={3} />
    {step === 1 && <>
      <h1 className="care-center" style={{ textAlign: "left", fontSize: 26 }}>Who is it for?</h1>
      <div className="care-grid" role="radiogroup" aria-label="Who is it for">
        <CareOption col on={who === "me"} onClick={() => setWho("me")} label={<><CareAvatar name="Me" /><span style={{ display: "block", marginTop: 6 }}>Me</span></>} />
        {deps.map((d) => <CareOption key={d.id} col on={who === d.id} onClick={() => setWho(d.id)} label={<><CareAvatar name={d.full_name} /><span style={{ display: "block", marginTop: 6 }}>{d.full_name}</span></>} sub={d.relationship.charAt(0).toUpperCase() + d.relationship.slice(1)} />)}
        <CareOption col on={false} onClick={() => router.push(careHref("/care/family?add=1"))} icon={UserPlus} label="Add family" className={(deps.length + 2) % 2 === 1 ? "full" : undefined} />
      </div>
      <div className="care-card care-up" style={{ padding: 12 }}><CareAvatar name={doctor.full_name} src={doctor.photo_url} /><span className="care-tx"><b style={{ fontSize: 16 }}>{doctor.full_name}</b><span className="care-line"><span>{parseList(doctor.specialties_json)[0] ?? professionLabel(doctor.profession)} · {doctor.facility_name}</span></span></span></div>
      <CareDock label="Next" sublabel={"UGX " + ugx(doctor.consultation_fee_ugx)} back={close} onClick={() => setStep(2)} />
    </>}
    {step === 2 && <>
      <h1 className="care-center" style={{ textAlign: "left", fontSize: 26 }}>Pick a time</h1>
      <CareDays value={day} onChange={setDay} />
      <CareDayParts value={part} onChange={setPart} icons={PART_ICONS} />
      {!slots ? <CareLoading rows={1} /> : shown.length ? <CareSlots slots={shown} value={slot?.slot_start ?? ""} onChange={(s) => setSlot(shown.find((x) => x.slot_start === s) ?? null)} /> : <p className="care-note"><Clock size={16} aria-hidden />{reason ?? "No times left"}</p>}
      <button type="button" className="care-link" onClick={() => setWaitlist(true)}><span className="ci"><Hourglass size={20} aria-hidden /></span><span>Join the waitlist<small>No time that suits?</small></span><ChevronRight size={20} aria-hidden /></button>
      {!waitlist && <CareDock label="Next" sublabel={slot ? dayLabel(day, false) + " · " + timeLabel(slot.slot_start) : undefined} disabled={!slot} back={() => setStep(1)} onClick={() => setStep(3)} />}
      {waitlist && <WaitlistSheet doctor={doctor} close={() => setWaitlist(false)} />}
    </>}
    {step === 3 && slot && <>
      <h1 className="care-center" style={{ textAlign: "left", fontSize: 26 }}>Check & book</h1>
      <div className="care-card"><CareKv rows={[{ icon: User, label: "Patient", value: patient }, { icon: Stethoscope, label: "Doctor", value: doctor.full_name }, { icon: MapPin, label: "Where", value: doctor.facility_name }, { icon: CalendarDays, label: "When", value: dayLabel(day) + " · " + timeLabel(slot.slot_start) }]} /></div>
      <div className="care-card"><CareKv rows={[{ label: "Visit fee", value: "UGX " + ugx(doctor.consultation_fee_ugx) + (doctor.is_facility_estimate ? " est." : "") }, { label: "Pay at clinic", value: "UGX " + ugx(doctor.consultation_fee_ugx), total: true }]} /></div>
      {error && <CareStatus tone="error">{error}</CareStatus>}
      <CareDock label="Request visit" sublabel={"UGX " + ugx(doctor.consultation_fee_ugx)} icon={Send} busy={busy} back={() => setStep(2)} onClick={submit} />
    </>}
  </div>;
}

