"use client";

import type { CarBookingInput, CarCategory, VipBookingQuote } from "@peebee/shared";
import { PracticeVehiclePhotoCredits } from "../PracticeVehiclePhoto";
import { CalendarDays, Crown, FileText, Timer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { categoryPhoto, clock, dayLong, defaultWhen, kampalaInstant, useCategoryQuotes, useRideRoute, WhenPicker, whenText, type When } from "./common";
import { useFlowState } from "./flow-state";
import { B4Row, BeforeYouPay, cx, ErrorNote, Head, IcoChip, MiniStep, Pill, RouteBox, Success, Toggle, ugx } from "./ui";
import { DEFAULT_VIP_REQUIREMENTS, VipQuoteBreakdown, VipRequirementsFields } from "../ride/VipRequirementsFields";

type Step = "class" | "schedule" | "checkout" | "confirmed";
type State = { step: Step; categoryId: string | null; when: When; hours: number; orderId: string | null };
const START: State = { step: "class", categoryId: null, when: defaultWhen("13:00"), hours: 0, orderId: null };
const BACK: Partial<Record<Step, Step>> = { schedule: "class", checkout: "schedule" };
const classSub = (c: CarCategory) => c.seats ? `Example vehicle · class lists up to ${c.seats} seats` : "Example vehicle";

export function VipFlow() {
  const router = useRouter();
  const { user } = useAuth();
  const route = useRideRoute();
  const [s, setS] = useFlowState<State>("peebee_vip_flow_v2", START);
  const patch = (p: Partial<State>) => setS((prev) => ({ ...prev, ...p }));
  const [terms, setTerms] = useState(false);
  const [guestEnabled, setGuestEnabled] = useState(false);
  const [guest, setGuest] = useState({ name: "", phone: "" });
  const [guestConsent, setGuestConsent] = useState(false);
  const [requirements, setRequirements] = useState(DEFAULT_VIP_REQUIREMENTS);
  const [maxHireHours, setMaxHireHours] = useState(0);
  const [forGuest, setForGuest] = useState(false);
  const [review, setReview] = useState<{ key: string; quote: VipBookingQuote } | null>(null);
  const [recent, setRecent] = useState<Awaited<ReturnType<typeof api.vipBookings>>["bookings"]>([]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const { categories, fareOf } = useCategoryQuotes(route, (c) => c.service_group === "luxury" && c.has_vehicles !== 0);
  const sorted = useMemo(() => [...(categories ?? [])].sort((a, b) => fareOf(a, 0) - fareOf(b, 0)), [categories, fareOf]);
  const chosen = s.categoryId ? sorted.find((c) => c.id === s.categoryId) ?? null : sorted[0] ?? null;
  const hourly = Number(chosen?.rate_per_hour ?? 0) > 0 && maxHireHours > 0;
  const hours = hourly ? s.hours : 0;
  const tripFare = chosen ? fareOf(chosen, 0) : 0;
  const pickup = route?.pickup.label ?? "Current location";
  const dest = route?.destination.label ?? "Choose where to";
  const input: (CarBookingInput & { scheduledFor?: string }) | null = chosen && route ? {
    categoryId: chosen.id, ...(hours ? { hireHours: hours } : {}),
    pickupArea: route.pickup.area ?? undefined, pickupAddress: route.pickup.address ?? pickup,
    pickupLat: route.pickup.lat, pickupLng: route.pickup.lng,
    destinationArea: route.destination.area ?? undefined, destinationAddress: route.destination.address ?? dest,
    destinationLat: route.destination.lat, destinationLng: route.destination.lng,
    ...(s.when.mode === "later" ? { scheduledFor: kampalaInstant(s.when.day, s.when.time).toISOString() } : {}),
    ...(forGuest && guestConsent ? { passenger: guest, guestConsent: true } : {}),
    vipRequirements: requirements,
  } : null;
  const inputKey = JSON.stringify(input);
  const quote = review?.key === inputKey ? review.quote : null;

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    api.vipBookings().then(({ bookings }) => { if (active) setRecent(bookings); }).catch(() => {});
    api.getPassengers().then(({ enabled }) => { if (active) setGuestEnabled(enabled); }).catch(() => {});
    api.getCarConfig().then(({ maxHireHours }) => { if (active) setMaxHireHours(maxHireHours ?? 0); }).catch(() => {});
    return () => { active = false; };
  }, [user?.id]);

  async function requestReview() {
    if (!input || inFlight.current || (forGuest && !guestConsent) || (s.hours > 0 && !hourly)) return;
    inFlight.current = true;
    setBusy(true); setError(null);
    try {
      const checked = await api.quoteVipBooking(input);
      setReview({ key: inputKey, quote: checked });
      setTerms(false);
      patch({ step: "checkout" });
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); inFlight.current = false; }
  }

  async function book() {
    if (!input || !quote || !terms || inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError(null);
    try {
      const { order } = await api.bookCar({ ...input, vipQuoteId: quote.quoteId, vipExpectedFare: quote.fare });
      patch({ step: "confirmed", orderId: order.id });
      router.push(`/orders/${order.id}/pay`);
    } catch (e) {
      if (Date.parse(quote.expiresAt) <= Date.now()) setReview(null);
      setError(errorMessage(e));
    } finally { setBusy(false); inFlight.current = false; }
  }

  const back = BACK[s.step];
  useRegisterNavBack(!!back, () => { if (back) patch({ step: back }); });
  const action: NavPrimaryAction | null = (() => {
    switch (s.step) {
      case "class": return chosen ? { label: "Continue", sublabel: `${chosen.name} · ${ugx(tripFare)}`, disabled: !route, onClick: () => patch({ step: "schedule", categoryId: chosen.id }) } : null;
      case "schedule": return { label: "Review VIP quote", sublabel: whenText(s.when), disabled: !input || (forGuest && !guestConsent) || (s.hours > 0 && !hourly), busy, onClick: requestReview };
      case "checkout": return quote ? { label: "Continue to Checkout", detail: ugx(quote.fare), disabled: !terms, busy, onClick: book } : { label: "Get current quote", busy, disabled: !input, onClick: requestReview };
      case "confirmed": return { label: "View booking", companion: quote?.estimatedEndAt ? { label: "Save requested time", onClick: () => addToCalendar(s.when, "VIP request", "", quote.estimatedEndAt) } : undefined, onClick: () => { if (s.orderId) router.push(`/orders/${s.orderId}`); } };
    }
  })();
  useRegisterNavPrimaryAction(action);

  return (
    <div className="rfx">
      {s.step === "class" && (
        <>
          <Head title="VIP" right={<Pill icon={Crown} tone="gold">Chauffeur</Pill>} />
          <RouteBox a={pickup} b={dest} onChange={() => router.push("/ride")} />
          <h2 className="rfx-h2">Choose your car</h2>
          {categories === null ? <div className="rfx-grid g2"><div className="rfx-skel" style={{ height: 190 }} /><div className="rfx-skel" style={{ height: 190 }} /></div> : (
            <div className="rfx-grid g2" role="radiogroup" aria-label="Car class">
              {sorted.map((c, i) => (
                <button key={c.id} type="button" role="radio" aria-checked={chosen?.id === c.id} className={cx("rd-veh", chosen?.id === c.id && "on", i === sorted.length - 1 && sorted.length % 2 === 1 && "full")} onClick={() => patch({ categoryId: c.id })}>
                  <div className="ph"><img src={categoryPhoto(c)} alt="" /></div>
                  <div className="nm">{c.name}</div><div className="sb">{classSub(c)}</div><div className="pr">{ugx(fareOf(c, 0))}</div>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {s.step === "schedule" && (
        <>
          <Head title="Pickup and hire time" />
          <WhenPicker value={s.when} onChange={(w) => patch({ when: w })} />
          {hourly && chosen && maxHireHours > 0 && (
            <div className="rfx-card"><div className="rfx-row"><IcoChip icon={Timer} /><div className="rfx-sp"><div className="rfx-t">Keep the car after arrival</div><div className="rfx-s">{ugx(chosen.rate_per_hour)} per hour</div></div><MiniStep value={s.hours} min={0} max={maxHireHours} onChange={(h) => patch({ hours: h })} label="hours" /></div></div>
          )}
          {s.hours > 0 && !hourly && <button type="button" className="rfx-btn" onClick={() => patch({ hours: 0 })}>Remove {s.hours} hours and book trip only</button>}
          <div className="rfx-card"><VipRequirementsFields value={requirements} onChange={setRequirements} /></div>
          {guestEnabled && <div className="rfx-card space-y-3">
            <label className="flex items-center gap-2"><input type="checkbox" checked={forGuest} onChange={(e) => setForGuest(e.target.checked)} /> Book for a guest</label>
            {forGuest && <>
              <label className="block">Passenger name<input className="w-full rounded-xl p-3" value={guest.name} maxLength={80} onChange={(e) => { setGuest({ ...guest, name: e.target.value }); setGuestConsent(false); }} /></label>
              <label className="block">Passenger phone<input type="tel" className="w-full rounded-xl p-3" value={guest.phone} maxLength={30} onChange={(e) => { setGuest({ ...guest, phone: e.target.value }); setGuestConsent(false); }} /></label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={guestConsent} onChange={(e) => setGuestConsent(e.target.checked)} /> The passenger agreed to share these details for this trip</label>
            </>}
          </div>}
        </>
      )}
      {s.step === "checkout" && chosen && quote && (
        <>
          <Head title="Review VIP request" />
          <div className="rfx-card">
            <div className="rfx-row" style={{ marginBottom: 8 }}><img src={categoryPhoto(chosen)} alt="" style={{ width: 72, height: 52, borderRadius: 14, objectFit: "cover" }} /><div className="rfx-sp"><div className="rfx-t">{chosen.name} · Chauffeur</div><div className="rfx-s">{s.when.mode === "now" ? "Now" : `${dayLong(s.when.day)} · ${clock(s.when.time)}`}{hours ? ` · ${hours} h hire` : ""}</div></div></div>
            <VipQuoteBreakdown quote={quote} />
          </div>
          <BeforeYouPay>
            <B4Row icon={FileText} title="Approve this itinerary and fare" sub="The request awaits chauffeur acceptance. Checkout shows payment fees before you pay." right={<Toggle on={terms} onChange={setTerms} label="Approve this itinerary and fare" />} />
          </BeforeYouPay>
        </>
      )}
      {s.step === "confirmed" && (
        <>
          <Success icon={Crown} title="VIP request received" sub="Open your booking for payment and chauffeur status." />
          <RouteBox a={pickup} b={dest} right={hours ? <Pill tone="gold">{hours} h hire</Pill> : <span />} />
        </>
      )}
      <ErrorNote message={error} />
      {s.categoryId && categories && !chosen && <div role="status" className="rfx-card">Your chosen class is unavailable. Return to the class list to choose another.</div>}
      {s.step === "class" && recent.length > 0 && <section className="rfx-card" aria-label="Recent VIP requests">
        <h2 className="rfx-h2">Recent VIP requests</h2>
        {recent.slice(0, 5).map((booking) => <button type="button" className="rfx-btn" key={booking.order_id} onClick={() => router.push(`/orders/${booking.order_id}`)}>{ugx(booking.trip_amount + booking.hire_amount + booking.extras_amount)} · {booking.stage === "Cancelled" ? "Cancelled" : booking.stage === "Settle" ? "Complete" : "View request"}</button>)}
      </section>}
      {s.step === "class" && <PracticeVehiclePhotoCredits />}
      {s.step === "class" && route === null && <p className="rfx-s" style={{ display: "flex", gap: 8, alignItems: "center" }}><CalendarDays size={16} aria-hidden />Set your trip on Rides first.</p>}
    </div>
  );
}

export function addToCalendar(when: When, title: string, place: string, estimatedEndAt?: string | null) {
  if (when.mode !== "later") return;
  const start = kampalaInstant(when.day, when.time);
  downloadCalendarEvent(start, estimatedEndAt ? new Date(estimatedEndAt) : new Date(start.getTime() + 3_600_000), title, place);
}

export function downloadCalendarEvent(start: Date, end: Date, title: string, place: string) {
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const escape = (value: string) => value.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Peebee//Booking//EN", "BEGIN:VEVENT", `UID:${crypto.randomUUID()}@peebee.online`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`, `SUMMARY:Peebee · ${escape(title)}`, `LOCATION:${escape(place)}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = "peebee-ride.ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
}
