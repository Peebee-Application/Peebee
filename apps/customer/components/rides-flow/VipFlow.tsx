"use client";

import type { CarCategory } from "@peebee/shared";
import { PracticeVehiclePhotoCredits } from "../PracticeVehiclePhoto";
import { Baby, CalendarDays, Crown, Droplet, FileText, Flower2, MessageCircle, Phone, Plane, Timer, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { categoryPhoto, clock, dayLong, defaultWhen, kampalaInstant, useCategoryQuotes, useRideRoute, WhenPicker, whenText, type When } from "./common";
import { payForOrder, useFlowState } from "./flow-state";
import { B4Row, BeforeYouPay, cx, ErrorNote, Head, IcoChip, Kv, maskPhone, MiniStep, Ok, PayWith, Pill, RouteBox, Success, Toggle, ugx, type PayMethod } from "./ui";

type Step = "class" | "schedule" | "checkout" | "confirmed";
type State = { step: Step; categoryId: string | null; when: When; hours: number; extras: string[]; orderId: string | null };
const START: State = { step: "class", categoryId: null, when: defaultWhen("13:00"), hours: 2, extras: ["Flowers", "Water"], orderId: null };
const BACK: Partial<Record<Step, Step>> = { schedule: "class", checkout: "schedule" };
const EXTRAS = [
  { id: "Flowers", icon: Flower2, sub: "On request" },
  { id: "Airport meet", icon: Plane, sub: "Free" },
  { id: "Water", icon: Droplet, sub: "Free" },
  { id: "Child seat", icon: Baby, sub: "Free" },
];
const classSub = (c: CarCategory) => `${c.seats ?? 4} seats · ${/limo/i.test(c.name) ? "Stretch" : /executive|transfer/i.test(c.name) ? "Sedan" : "Premium"}`;

export function VipFlow() {
  const router = useRouter();
  const { user } = useAuth();
  const route = useRideRoute();
  const [s, setS] = useFlowState<State>("peebee_vip_flow_v1", START);
  const patch = (p: Partial<State>) => setS((prev) => ({ ...prev, ...p }));
  const [pay, setPay] = useState<PayMethod>("wallet");
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { categories, fareOf } = useCategoryQuotes(route, (c) => c.service_group === "luxury" && c.has_vehicles !== 0);
  const sorted = useMemo(() => [...(categories ?? [])].sort((a, b) => fareOf(a, 0) - fareOf(b, 0)), [categories, fareOf]);
  const chosen = sorted.find((c) => c.id === s.categoryId) ?? sorted.find((c) => /luxury sedan/i.test(c.name)) ?? sorted[0] ?? null;
  const hourly = Number(chosen?.rate_per_hour ?? 0) > 0;
  const hours = hourly ? s.hours : 0;
  const tripFare = chosen ? fareOf(chosen, 0) : 0;
  const hireCost = chosen ? hours * Number(chosen.rate_per_hour ?? 0) : 0;
  const total = tripFare + hireCost;
  const pickup = route?.pickup.label ?? "Current location";
  const dest = route?.destination.label ?? "Choose where to";
  const extrasNote = s.extras.length ? `Extras: ${s.extras.join(", ")}` : "";

  const requestKeyRef = useRef<{ sig: string; id: string } | null>(null);
  async function book() {
    if (!chosen || !route || busy) return;
    setBusy(true); setError(null);
    try {
      const p = route.pickup, d = route.destination;
      const sig = JSON.stringify([chosen.id, hours, extrasNote, s.when, p.lat, p.lng, d.lat, d.lng, total]);
      if (!requestKeyRef.current || requestKeyRef.current.sig !== sig) {
        requestKeyRef.current = { sig, id: crypto.randomUUID() };
      }
      const { order } = await api.bookCar({
        categoryId: chosen.id, ...(hours > 0 ? { hireHours: hours } : {}), ...(extrasNote ? { note: extrasNote } : {}),
        pickupArea: p.area ?? undefined, pickupAddress: p.address ?? p.label, pickupLat: p.lat, pickupLng: p.lng,
        destinationArea: d.area ?? undefined, destinationAddress: d.address ?? d.label, destinationLat: d.lat, destinationLng: d.lng,
        ...(s.when.mode === "later" ? { scheduledFor: kampalaInstant(s.when.day, s.when.time).toISOString() } : {}),
        vipRequestId: requestKeyRef.current.id, vipExpectedFare: total,
      } as Parameters<typeof api.bookCar>[0]);
      const paid = await payForOrder(order.id, pay, total, user?.phone ?? null);
      if (paid === "redirect") return;
      if (paid !== "paid") { router.push(`/orders/${order.id}/pay`); return; }
      patch({ step: "confirmed", orderId: order.id });
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  const back = BACK[s.step];
  useRegisterNavBack(!!back, () => { if (back) patch({ step: back }); });
  const action: NavPrimaryAction | null = (() => {
    switch (s.step) {
      case "class": return chosen ? { label: "Continue", sublabel: `${chosen.name} · ${ugx(tripFare)}`, disabled: !route, onClick: () => patch({ step: "schedule", categoryId: chosen.id }) } : null;
      case "schedule": return { label: "Continue", sublabel: whenText(s.when), onClick: () => patch({ step: "checkout" }) };
      case "checkout": return { label: "Pay", detail: `${ugx(total)} · ${pay === "wallet" ? "Wallet" : "Mobile Money"}`, confirmation: true, confirmationLabel: "Slide to pay", disabled: !terms || !chosen, busy, onClick: book };
      case "confirmed": return { label: "View booking", companion: { label: "Add to calendar", onClick: () => addToCalendar(s.when, chosen?.name ?? "VIP ride", pickup) }, onClick: () => { if (s.orderId) router.push(`/orders/${s.orderId}`); } };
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
          <Head title="When & extras" />
          <WhenPicker value={s.when} onChange={(w) => patch({ when: w })} />
          {hourly && chosen && (
            <div className="rfx-card"><div className="rfx-row"><IcoChip icon={Timer} /><div className="rfx-sp"><div className="rfx-t">Keep the car</div><div className="rfx-s">{ugx(chosen.rate_per_hour)} per hour</div></div><MiniStep value={s.hours} min={0} max={12} onChange={(h) => patch({ hours: h })} label="hours" /></div></div>
          )}
          <div>
            <span className="rfx-label">Extras</span>
            <div className="rfx-grid g2">
              {EXTRAS.map((x) => {
                const on = s.extras.includes(x.id);
                return (
                  <button key={x.id} type="button" aria-pressed={on} className={cx("rd-extra", on && "on")} onClick={() => patch({ extras: on ? s.extras.filter((e) => e !== x.id) : [...s.extras, x.id] })}>
                    <IcoChip icon={x.icon} /><div className="rfx-sp"><div className="rfx-t" style={{ fontSize: 15 }}>{x.id}</div><div className="rfx-s" style={{ fontSize: 13 }}>{x.sub}</div></div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
      {s.step === "checkout" && chosen && (
        <>
          <Head title="Checkout" />
          <PayWith value={pay} onChange={setPay} phone={user?.phone} />
          <div className="rfx-card">
            <div className="rfx-row" style={{ marginBottom: 8 }}><img src={categoryPhoto(chosen)} alt="" style={{ width: 72, height: 52, borderRadius: 14, objectFit: "cover" }} /><div className="rfx-sp"><div className="rfx-t">{chosen.name} · Chauffeur</div><div className="rfx-s">{s.when.mode === "now" ? "Now" : `${dayLong(s.when.day)} · ${clock(s.when.time)}`}{hours ? ` · ${hours} h hire` : ""}</div></div></div>
            <Kv k="Trip" v={ugx(tripFare)} />
            {hours > 0 && <Kv k={`Keep the car · ${hours} h`} v={ugx(hireCost)} />}
            <Kv k="Total" v={ugx(total)} total />
          </div>
          <BeforeYouPay>
            <B4Row icon={User} title="Guest name & phone" sub={[user?.name?.split(" ")[0], user?.phone ? maskPhone(user.phone) : null].filter(Boolean).join(" · ")} right={<Ok>Saved</Ok>} />
            <B4Row icon={FileText} title={"I agree to the VIP\u00a0terms"} right={<Toggle on={terms} onChange={setTerms} label="I agree to the VIP terms" />} />
          </BeforeYouPay>
        </>
      )}
      {s.step === "confirmed" && chosen && (
        <>
          <Success icon={Crown} title="VIP ride booked" sub={s.when.mode === "now" ? "Your chauffeur is on the way" : `${dayLong(s.when.day)} · ${clock(s.when.time)}`} />
          <div className="rd-hero-car">
            <p className="rfx-k">Your car</p>
            <p className="rfx-big" style={{ fontSize: 24, color: "#fff" }}>{chosen.name}</p>
            <span className="rfx-sm">Chauffeur assigned before pick-up</span>
          </div>
          <RouteBox a={pickup} b={dest} right={hours ? <Pill tone="gold">{hours} h hire</Pill> : <span />} />
          <div className="rfx-grid g2">
            <button type="button" className="rfx-btn" onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?chat=1`); }}><MessageCircle size={20} aria-hidden />Message</button>
            <button type="button" className="rfx-btn" onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?call=1`); }}><Phone size={20} aria-hidden />Call</button>
          </div>
        </>
      )}
      <ErrorNote message={error} />
      {s.step === "class" && <PracticeVehiclePhotoCredits />}
      {s.step === "class" && route === null && <p className="rfx-s" style={{ display: "flex", gap: 8, alignItems: "center" }}><CalendarDays size={16} aria-hidden />Set your trip on Rides first.</p>}
    </div>
  );
}

export function addToCalendar(when: When, title: string, place: string) {
  if (when.mode !== "later") return;
  const start = kampalaInstant(when.day, when.time);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", `DTSTART:${fmt(start)}`, `DTEND:${fmt(new Date(start.getTime() + 3_600_000))}`, `SUMMARY:Peebee · ${title}`, `LOCATION:${place}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = "peebee-ride.ics";
  a.click();
}
