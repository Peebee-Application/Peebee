"use client";

import { Activity, Baby, BadgeCheck, Bandage, CalendarDays, History, HandHeart, MapPin, Moon, Navigation, Pill, Send, Sun, Sunrise, UserRound, Accessibility } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { CareDependant, CareHomeVisitScope, CarePractitionerListing, SavedLocation } from "@peebee/shared";
import { CcSelect } from "../clarion/circles/controls";
import { BookingPlaceChip, BookingPlaceRail, bookingPlaceIcon } from "../places/BookingPlaceField";
import { api, errorMessage } from "../../lib/api";
import { dayLabel, isoDate, type DayPart } from "../../lib/care-ui";
import { loadPlaces, type Place } from "../../lib/places";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { careHref, careSandbox, CareAvatar, CareDays, CareDock, CareDone, CareKv, CareOption, CareStatus, CareSteps, CareTitle, CareToggleCard } from "./CareUi";

const SCOPES: Array<{ value: CareHomeVisitScope; label: string; icon: typeof Bandage }> = [
  { value: "wound_care", label: "Wound care", icon: Bandage },
  { value: "vitals_monitoring", label: "Vitals check", icon: Activity },
  { value: "postnatal_check", label: "After birth", icon: Baby },
  { value: "physiotherapy", label: "Physio", icon: Accessibility },
  { value: "medication_adherence", label: "Medicine support", icon: Pill },
];
const PARTS: Array<{ value: DayPart; label: string; sub: string; icon: typeof Sun; time: string }> = [
  { value: "morning", label: "Morning", sub: "8 – 12", icon: Sunrise, time: "09:00" },
  { value: "afternoon", label: "Afternoon", sub: "12 – 4", icon: Sun, time: "13:00" },
  { value: "evening", label: "Evening", sub: "4 – 7", icon: Moon, time: "16:00" },
];
type Spot = { key: string; label: string; area: string | null; address: string; saved: boolean };

export function CareNurse() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [scope, setScope] = useState<CareHomeVisitScope>("wound_care");
  const [spots, setSpots] = useState<Spot[]>([]);
  const [spot, setSpot] = useState("");
  const [date, setDate] = useState(() => isoDate(new Date(Date.now() + 86400000)));
  const [part, setPart] = useState<DayPart>("morning");
  const [nurses, setNurses] = useState<CarePractitionerListing[]>([]);
  const [deps, setDeps] = useState<CareDependant[]>([]);
  const [who, setWho] = useState("");
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    void loadPlaces().then((r) => {
      const saved = r.saved.map((s: SavedLocation) => ({ key: "s" + s.id, label: s.label, area: s.area ?? null, address: s.address ?? s.label, saved: true }));
      const recent = r.recent.slice(0, 3).map((p: Place, i) => ({ key: "r" + i, label: p.label, area: p.area, address: p.address ?? p.label, saved: false }));
      const all = [...saved, ...recent];
      setSpots(all);
      setSpot((s) => s || all[0]?.key || "");
    }, () => undefined);
    void api.careDirectoryPractitioners({ profession: "nurse", sort: "nearest" }).then((r) => setNurses(r.practitioners), () => undefined);
    void api.careDependants().then((r) => setDeps(r.dependants), () => undefined);
  }, []);
  const place = spots.find((s) => s.key === spot) ?? null;
  const nurse = nurses[0] ?? null;
  const when = dayLabel(date, false) + " · " + (PARTS.find((p) => p.value === part)?.label ?? "");
  /* Live requests need the nurse's own account id, which the public directory does not share yet. */
  const canRequest = !!nurse && !!place && isCustomerUiPractice();
  const request = async () => {
    if (!nurse || !place) return;
    setBusy(true); setError(null);
    try {
      const r = await api.careRequestHomeVisit({
        clinician_user_id: nurse.practitioner_id, clinician_council: nurse.licensing_body === "AHPC" || nurse.licensing_body === "UMDPC" ? nurse.licensing_body : "UNMC",
        clinician_license_number: nurse.registration_number, supervising_facility_id: nurse.facility_id, service_scope: scope,
        scheduled_date: date, scheduled_time: PARTS.find((p) => p.value === part)?.time ?? "09:00", address_text: place.address,
        dependant_id: who || undefined, is_synthetic_sandbox: careSandbox(),
      });
      setDone(r.visit_ref);
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  if (done) return <div className="care"><CareDone title="Nurse requested" sub={done + " · " + when} />
    <CareDock label="Visits" icon={CalendarDays} back={() => router.push(careHref("/care"))} onClick={() => router.push(careHref("/care/visits"))} /></div>;
  if (step === 2) return <div className="care">
    <CareTitle title="Nurse at home" /><CareSteps kind="Check & request" step={2} total={2} />
    {nurse ? <div className="care-card care-up"><CareAvatar name={nurse.full_name} src={nurse.photo_url} size="lg" /><span className="care-tx"><b style={{ fontSize: 16, display: "flex", gap: 6, alignItems: "center" }}>{nurse.full_name}<BadgeCheck size={18} className="care-vb" aria-label="Verified" /></b><span className="care-line"><span>{(nurse.licensing_body || "UNMC") + " verified · " + nurse.facility_name}</span></span></span></div> : <CareStatus tone="error">No nurse near you yet</CareStatus>}
    <CcSelect label="For" value={who} onChange={setWho} icon={UserRound} options={[{ value: "", label: "Me" }, ...deps.map((d) => ({ value: d.id, label: d.full_name }))]} />
    <div className="care-card"><CareKv rows={[{ icon: HandHeart, label: "Care", value: SCOPES.find((s) => s.value === scope)?.label ?? "" }, { icon: MapPin, label: "Where", value: place ? place.label + (place.area ? " · " + place.area : "") : "" }, { icon: CalendarDays, label: "When", value: when }]} /></div>
    <CareToggleCard on={share} onClick={() => setShare((x) => !x)} icon={Navigation} label="Share live location at visit" />
    {!isCustomerUiPractice() && <CareStatus tone="error">Nurse requests open soon</CareStatus>}
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Request nurse" sublabel={when} icon={Send} back={() => setStep(1)} disabled={!canRequest} busy={busy} onClick={request} />
  </div>;
  return <div className="care">
    <CareTitle title="Nurse at home" /><CareSteps kind="Care & place" step={1} total={2} />
    <p className="care-sec">What care?</p>
    <div className="care-grid" role="radiogroup" aria-label="What care">{SCOPES.map((s, i) => <CareOption key={s.value} on={scope === s.value} onClick={() => setScope(s.value)} icon={s.icon} label={s.label} className={i === SCOPES.length - 1 && SCOPES.length % 2 ? "full" : undefined} />)}</div>
    <p className="care-sec">Where?</p>
    <BookingPlaceRail>{spots.map((s) => <BookingPlaceChip key={s.key} icon={s.saved ? bookingPlaceIcon(s.label) : History} label={s.label} tag={(s.saved ? "Saved" : "Recent") + (s.area && s.area !== s.label ? " · " + s.area : "")} selected={spot === s.key} onClick={() => setSpot(s.key)} />)}</BookingPlaceRail>
    <CareDays value={date} onChange={setDate} />
    <div className="care-grid c3" role="radiogroup" aria-label="Time of day">{PARTS.map((p) => <CareOption key={p.value} col on={part === p.value} onClick={() => setPart(p.value)} icon={p.icon} label={p.label} sub={p.sub} />)}</div>
    <CareDock label="Next" sublabel={when} icon={Send} back={() => router.push(careHref("/care"))} disabled={!place} onClick={() => setStep(2)} />
  </div>;
}
