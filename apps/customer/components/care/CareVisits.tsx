"use client";

import { Bell, CalendarDays, ChevronRight, Clock, Hash, HandCoins, Hospital, MapPin, Moon, Navigation, QrCode, Stethoscope, Sun, Sunrise, User, X, DoorOpen } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CareAppointment, CareSlotOption, CareWaitlistEntry } from "@peebee/shared";
import { CcConfirm, CcSegmented } from "../clarion/circles/controls";
import { api, errorMessage } from "../../lib/api";
import { dayLabel, dayPartOf, isUpcoming, isoDate, minutesLeft, slotsByPart, timeLabel, ugx, visitTag, type DayPart } from "../../lib/care-ui";
import { careHref, CareAvatar, CareDateBlock, CareDayParts, CareDays, CareDock, CareEmpty, CareKv, CareLoading, CareRoundButton, CareSheet, CareSlots, CareStatus, CareTag, CareTitle } from "./CareUi";
import { AskToPaySheet } from "./CarePay";

const PART_ICONS = { morning: Sunrise, afternoon: Sun, evening: Moon };
type Tab = "upcoming" | "past" | "waitlist";

export function VisitCard({ a, onClick }: { a: CareAppointment; onClick: () => void }) {
  const tag = visitTag(a.status);
  return <button type="button" className="care-card care-up" onClick={onClick}>
    <CareDateBlock iso={a.appointment_date} />
    <span className="care-tx">
      <b>{a.practitioner_name}</b>
      <span className="care-line"><Clock size={14} aria-hidden /><span>{timeLabel(a.slot_start)} · {a.dependant_name ?? "Me"}</span></span>
      <span className="care-line"><MapPin size={14} aria-hidden /><span>{a.facility_name}</span></span>
    </span>
    <CareTag tone={tag.tone}>{tag.label}</CareTag>
  </button>;
}

export function CareVisits() {
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>("upcoming");
  const [list, setList] = useState<CareAppointment[] | null>(null);
  const [waitlist, setWaitlist] = useState<CareWaitlistEntry[]>([]);
  const [openId, setOpenId] = useState<string | null>(params.get("id"));
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    const [a, w] = await Promise.allSettled([api.careMyAppointments(), api.careWaitlist()]);
    if (a.status === "fulfilled") setList(a.value.appointments); else { setList([]); setError(errorMessage(a.reason)); }
    setWaitlist(w.status === "fulfilled" ? w.value.waitlist : []);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load once on mount; state is set when the request returns
  useEffect(() => { void load(); }, [load]);
  const today = isoDate(new Date());
  const upcoming = useMemo(() => (list ?? []).filter((a) => isUpcoming(a, today)).sort((x, y) => (x.appointment_date + x.slot_start).localeCompare(y.appointment_date + y.slot_start)), [list, today]);
  const past = useMemo(() => (list ?? []).filter((a) => !isUpcoming(a, today)), [list, today]);
  const offers = waitlist.filter((w) => w.status === "offered");
  const open = list?.find((a) => a.id === openId) ?? null;
  if (open) return <VisitDetail a={open} back={() => setOpenId(null)} reload={load} />;
  const claim = async (w: CareWaitlistEntry) => {
    setClaiming(w.id); setError(null);
    try { const res = await api.careClaimWaitlist(w.id); await load(); setOpenId(res.appointment_id); } catch (e) { setError(errorMessage(e)); } finally { setClaiming(null); }
  };
  return <div className="care">
    <CareTitle title="Visits"><CareRoundButton icon={Bell} label="Updates" onClick={() => router.push(careHref("/care/updates"))} badge={offers.length || undefined} /></CareTitle>
    <CcSegmented value={tab} onChange={setTab} label="Visits" options={[{ value: "upcoming", label: "Upcoming" }, { value: "past", label: "Past" }, { value: "waitlist", label: "Waitlist", count: offers.length }]} />
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {!list ? <CareLoading /> : <div className="care-list">
      {(tab === "upcoming" || tab === "waitlist") && offers.map((w) => <div key={w.id} className="care-card care-pick on">
        <div className="care-meta" style={{ marginBottom: 10 }}><CareTag tone="gold">Slot open</CareTag><span className="care-line"><Clock size={14} aria-hidden /><span>{w.expires_at ? minutesLeft(w.expires_at) + " min left" : ""}</span></span></div>
        <div className="care-up" style={{ marginBottom: 12 }}><CareAvatar name={w.practitioner_name ?? "Doctor"} /><span className="care-tx"><b style={{ fontSize: 16 }}>{w.practitioner_name}</b><span className="care-line"><span>{dayLabel(w.preferred_date, false)}{w.offered_slot_start ? " · " + timeLabel(w.offered_slot_start) : ""} · {w.facility_name}</span></span></span></div>
        <button type="button" className="care-btn gold full" disabled={claiming === w.id} onClick={() => void claim(w)}>{claiming === w.id ? "Claiming…" : "Claim this slot"}</button>
      </div>)}
      {tab === "upcoming" && (upcoming.length ? upcoming.map((a) => <VisitCard key={a.id} a={a} onClick={() => setOpenId(a.id)} />) : offers.length ? null : <CareEmpty icon={CalendarDays} title="No visits yet"><button type="button" className="care-btn ink full" onClick={() => router.push(careHref("/care/doctors"))}>Find a doctor</button></CareEmpty>)}
      {tab === "past" && (past.length ? past.map((a) => <VisitCard key={a.id} a={a} onClick={() => setOpenId(a.id)} />) : <CareEmpty icon={CalendarDays} title="No past visits" />)}
      {tab === "waitlist" && waitlist.filter((w) => w.status === "waiting").map((w) => <div key={w.id} className="care-card care-up"><CareAvatar name={w.practitioner_name ?? "Doctor"} /><span className="care-tx"><b style={{ fontSize: 16 }}>{w.practitioner_name}</b><span className="care-line"><span>{dayLabel(w.preferred_date)} · {w.facility_name}</span></span></span><CareTag tone="wait">Waiting</CareTag></div>)}
      {tab === "waitlist" && waitlist.length === 0 && <CareEmpty icon={Clock} title="Not on any waitlist" />}
    </div>}
  </div>;
}

function VisitDetail({ a, back, reload }: { a: CareAppointment; back: () => void; reload: () => Promise<void> }) {
  const router = useRouter();
  const [ticket, setTicket] = useState(false);
  const [moving, setMoving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tag = visitTag(a.status);
  const active = ["requested", "confirmed", "rescheduled"].includes(a.status);
  const inQueue = ["checked_in", "called", "in_consultation"].includes(a.status);
  const checkIn = async () => {
    setBusy(true); setError(null);
    try { await api.careCheckInAppointment(a.id); await reload(); setTicket(true); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  if (ticket && inQueue) return <QueueTicket a={a} back={() => setTicket(false)} />;
  return <div className="care">
    <div className="care-card">
      <div className="care-up"><CareAvatar name={a.practitioner_name ?? "Doctor"} size="lg" /><span className="care-tx"><b>{a.practitioner_name}</b><span className="care-line"><span>{a.facility_name}</span></span></span><CareTag tone={tag.tone}>{tag.label}</CareTag></div>
      {a.delay_minutes > 0 && <p className="care-note" style={{ marginTop: 12, background: "var(--cc-on)", color: "var(--cc-goldtx)" }}><Clock size={16} aria-hidden />Running {a.delay_minutes} min late</p>}
    </div>
    <div className="care-card"><CareKv rows={[{ icon: CalendarDays, label: "When", value: dayLabel(a.appointment_date) + " · " + timeLabel(a.slot_start) }, { icon: User, label: "Patient", value: a.dependant_name ?? a.patient_name ?? "Me" }, { icon: MapPin, label: "Where", value: a.facility_name ?? "" }, { icon: Hash, label: "Ref", value: a.booking_ref }]} /></div>
    {active && <div className="care-pair">
      <button type="button" className="care-btn" onClick={() => setCancelling(true)}><X size={18} aria-hidden />Cancel</button>
      <button type="button" className="care-btn ink" onClick={() => setMoving(true)}><CalendarDays size={18} aria-hidden />Move</button>
    </div>}
    <div className="care-rows">
      {a.arrival_instructions && <button type="button" className="care-row" onClick={() => router.push(careHref("/ride"))}><span className="ci"><Navigation size={20} aria-hidden /></span><span className="care-tx"><b style={{ fontSize: 16 }}>Arriving</b><span className="care-line"><span>{a.arrival_instructions}</span></span></span><ChevronRight size={20} aria-hidden /></button>}
      {active && a.fee_ugx > 0 && <button type="button" className="care-row" onClick={() => setAsking(true)}><span className="ci"><HandCoins size={20} aria-hidden /></span><span className="care-tx"><b style={{ fontSize: 16 }}>Ask someone to pay</b><span className="care-line"><span>UGX {ugx(a.fee_ugx)}</span></span></span><ChevronRight size={20} aria-hidden /></button>}
    </div>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {!moving && !cancelling && !asking && (inQueue ? <CareDock label="Queue ticket" icon={QrCode} back={back} onClick={() => setTicket(true)} />
      : a.status === "confirmed" || a.status === "rescheduled" ? <CareDock label="I'm here · Check in" icon={QrCode} busy={busy} back={back} onClick={checkIn} />
      : a.status === "requested" ? <CareDock label="Visits" icon={CalendarDays} back={back} onClick={back} />
      : <CareDock label="Book again" icon={Stethoscope} back={back} onClick={() => router.push(careHref("/care/doctors?q=" + encodeURIComponent(a.practitioner_name ?? "")))} />)}
    {moving && <MoveSheet a={a} close={() => setMoving(false)} done={async () => { setMoving(false); await reload(); }} />}
    {asking && <AskToPaySheet mode="care_appointment" title={"Visit · " + (a.practitioner_name ?? "Doctor")} amount={a.fee_ugx} facility={a.facility_name ?? "Clinic"} entityType="care_appointment" entityId={a.id} icon={Stethoscope} close={() => setAsking(false)} />}
    <CcConfirm open={cancelling} title="Cancel this visit?" body={dayLabel(a.appointment_date) + " · " + timeLabel(a.slot_start) + " · " + (a.practitioner_name ?? "")} confirmLabel="Cancel visit" cancelLabel="Keep" icon={CalendarDays} busy={busy}
      onCancel={() => setCancelling(false)} onConfirm={async () => { setBusy(true); try { await api.careCancelAppointment(a.id, "Cancelled by patient"); await reload(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); setCancelling(false); } }} />
  </div>;
}

function QueueTicket({ a, back }: { a: CareAppointment; back: () => void }) {
  return <div className="care">
    <div className="care-ticket"><small>Your ticket</small><b>{a.ticket_number ?? "—"}</b><CareTag tone="gold">{a.queue_status === "called" ? "Called" : a.status === "in_consultation" ? "With doctor" : "Waiting"}</CareTag></div>
    <div className="care-card" style={{ textAlign: "center" }}><b style={{ fontSize: 28 }}>~{(a.estimated_wait_minutes || 0) + (a.delay_minutes || 0)} min</b><div className="care-line" style={{ justifyContent: "center" }}><span>Wait</span></div></div>
    <div className="care-card"><CareKv rows={[{ icon: Stethoscope, label: "Doctor", value: a.practitioner_name ?? "" }, { icon: Hospital, label: "Where", value: a.facility_name ?? "" }, a.arrival_instructions ? { icon: DoorOpen, label: "Go to", value: a.arrival_instructions } : null]} /></div>
    <CareDock label="Visit detail" icon={CalendarDays} back={back} onClick={back} />
  </div>;
}

function MoveSheet({ a, close, done }: { a: CareAppointment; close: () => void; done: () => Promise<void> }) {
  const [day, setDay] = useState(() => a.appointment_date > isoDate(new Date()) ? a.appointment_date : isoDate(new Date(Date.now() + 86400000)));
  const [part, setPart] = useState<DayPart>(dayPartOf(a.slot_start));
  const [slots, setSlots] = useState<CareSlotOption[] | null>(null);
  const [slot, setSlot] = useState<CareSlotOption | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the old day's slots before loading the new day
    setSlots(null); setSlot(null);
    void api.carePractitionerSlots(a.practitioner_id, { facility_id: a.facility_id, date: day }).then((r) => { if (live) { setSlots(r.slots); const p = slotsByPart(r.slots.filter((s) => s.available > 0)); setPart((x) => p[x].length ? x : p.morning.length ? "morning" : p.afternoon.length ? "afternoon" : "evening"); } }, () => { if (live) setSlots([]); });
    return () => { live = false; };
  }, [day, a.practitioner_id, a.facility_id]);
  const shown = (slots ?? []).filter((s) => dayPartOf(s.slot_start) === part);
  const move = async () => {
    if (!slot) return;
    setBusy(true); setError(null);
    try { await api.careRescheduleAppointment(a.id, { appointment_date: day, slot_start: slot.slot_start, slot_end: slot.slot_end }); await done(); } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title="Move visit" close={close}>
    <CareDays value={day} onChange={setDay} />
    <CareDayParts value={part} onChange={setPart} icons={PART_ICONS} />
    {!slots ? <CareLoading rows={1} /> : shown.length ? <CareSlots slots={shown} value={slot?.slot_start ?? ""} onChange={(s) => setSlot(shown.find((x) => x.slot_start === s) ?? null)} /> : <p className="care-note"><Clock size={16} aria-hidden />No times left</p>}
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label={slot ? "Move to " + dayLabel(day, false) + " · " + timeLabel(slot.slot_start, false) : "Pick a time"} icon={CalendarDays} disabled={!slot} busy={busy} onClick={move} />
  </CareSheet>;
}
