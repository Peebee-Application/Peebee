"use client";

import { Check, FileText, House, MessageCircle, Package, Phone, Sofa, Truck, UsersRound, Warehouse } from "lucide-react";
import { PracticeVehiclePhotoCredits } from "../PracticeVehiclePhoto";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { addToCalendar } from "./VipFlow";
import { categoryPhoto, clock, dayLong, defaultWhen, kampalaInstant, useCategoryQuotes, useRideRoute, WhenPicker, whenText, type When } from "./common";
import { payForOrder, useFlowState } from "./flow-state";
import { B4Row, BeforeYouPay, Chips, cx, ErrorNote, Head, IcoChip, Kv, MapArt, OkTick, PayWith, Pill, RouteBox, Stepper, Success, Toggle, ugx, type PayMethod } from "./ui";

type Step = "load" | "when" | "quote" | "booked";
type Load = "Few boxes" | "1–2 rooms" | "Whole home" | "Office";
type State = { step: Step; load: Load; categoryId: string | null; helpers: number; when: When; orderId: string | null };
const START: State = { step: "load", load: "1–2 rooms", categoryId: null, helpers: 2, when: defaultWhen("09:00"), orderId: null };
const BACK: Partial<Record<Step, Step>> = { when: "load", quote: "when" };
const LOADS: Array<{ id: Load; label: string; icon: typeof Package }> = [
  { id: "Few boxes", label: "Few boxes", icon: Package }, { id: "1–2 rooms", label: "1–2 rooms", icon: Sofa },
  { id: "Whole home", label: "Whole home", icon: House }, { id: "Office", label: "Office", icon: Warehouse },
];
const shortName = (name: string) => name.replace(/\s*\((.+)\)/, " · $1").replace(/(\d+)\s+(Ton)\b/, "$1\u00a0$2");

export function MoveFlow() {
  const router = useRouter();
  const { user } = useAuth();
  const route = useRideRoute();
  const [s, setS] = useFlowState<State>("peebee_move_flow_v1", START);
  const patch = (p: Partial<State>) => setS((prev) => ({ ...prev, ...p }));
  const [pay, setPay] = useState<PayMethod>("momo");
  const [terms, setTerms] = useState(false);
  const [fits, setFits] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { categories, fareOf, km } = useCategoryQuotes(route, (c) => c.kind === "cargo");
  const sorted = useMemo(() => [...(categories ?? [])].sort((a, b) => fareOf(a) - fareOf(b)), [categories, fareOf]);
  // The load suggests a vehicle until the customer picks one: boxes → van, rooms → pickup, a home or office → 3 ton.
  const suggested = sorted[Math.min(sorted.length - 1, s.load === "Few boxes" ? 0 : s.load === "1–2 rooms" ? 1 : 2)];
  const chosen = sorted.find((c) => c.id === s.categoryId) ?? suggested ?? null;
  const fare = chosen ? fareOf(chosen) : 0;
  const pickup = route?.pickup.label ?? "Current location";
  const dest = route?.destination.label ?? "Choose where to";
  const capacity = chosen?.size_label ?? chosen?.name ?? "";

  const requestKeyRef = useRef<{ sig: string; id: string } | null>(null);
  async function book() {
    if (!chosen || !route || busy) return;
    setBusy(true); setError(null);
    try {
      const p = route.pickup, d = route.destination;
      const sig = JSON.stringify([chosen.id, s.load, s.helpers, s.when, p.lat, p.lng, d.lat, d.lng, fare]);
      if (!requestKeyRef.current || requestKeyRef.current.sig !== sig) {
        requestKeyRef.current = { sig, id: crypto.randomUUID() };
      }
      const { order } = await api.bookCar({
        categoryId: chosen.id, cargoDescription: `${s.load}${s.helpers ? ` · ${s.helpers} helper${s.helpers === 1 ? "" : "s"} requested` : ""}`, cargoExpectedFare: fare,
        pickupArea: p.area ?? undefined, pickupAddress: p.address ?? p.label, pickupLat: p.lat, pickupLng: p.lng,
        destinationArea: d.area ?? undefined, destinationAddress: d.address ?? d.label, destinationLat: d.lat, destinationLng: d.lng,
        ...(s.when.mode === "later" ? { scheduledFor: kampalaInstant(s.when.day, s.when.time).toISOString() } : {}),
        cargoRequestId: requestKeyRef.current.id,
      } as Parameters<typeof api.bookCar>[0]);
      const paid = await payForOrder(order.id, pay, fare, user?.phone ?? null);
      if (paid === "redirect") return;
      if (paid !== "paid") { router.push(`/orders/${order.id}/pay`); return; }
      patch({ step: "booked", orderId: order.id });
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  const back = BACK[s.step];
  useRegisterNavBack(!!back, () => { if (back) patch({ step: back }); });
  const action: NavPrimaryAction | null = (() => {
    switch (s.step) {
      case "load": return chosen ? { label: "Continue", sublabel: `${chosen.name.split(" ")[0]} · ${ugx(fare)}`, disabled: !route, onClick: () => patch({ step: "when", categoryId: chosen.id }) } : null;
      case "when": return { label: "See quote", sublabel: whenText(s.when), onClick: () => patch({ step: "quote" }) };
      case "quote": return { label: "Pay", detail: `${ugx(fare)} · ${pay === "wallet" ? "Wallet" : "MTN"}`, confirmation: true, confirmationLabel: "Slide to pay", disabled: !terms || !fits || !chosen, busy, onClick: book };
      case "booked": return { label: "Track move", icon: Truck, companion: { label: "Add to calendar", onClick: () => addToCalendar(s.when, "Move", pickup) }, onClick: () => { if (s.orderId) router.push(`/orders/${s.orderId}`); } };
    }
  })();
  useRegisterNavPrimaryAction(action);

  return (
    <div className="rfx">
      {s.step === "load" && (
        <>
          <Head title="Move" right={<Pill icon={Truck}>Vans & trucks</Pill>} />
          <RouteBox a={pickup} b={dest} onChange={() => router.push("/ride")} />
          <div><span className="rfx-label">What are you moving?</span><Chips className="rr-fit2" items={LOADS} value={s.load} onChange={(v) => patch({ load: v })} /></div>
          {categories === null ? <div className="rfx-grid g2"><div className="rfx-skel" style={{ height: 190 }} /><div className="rfx-skel" style={{ height: 190 }} /></div> : (
            <div className="rfx-grid g2" role="radiogroup" aria-label="Vehicle">
              {sorted.map((c, i) => (
                <button key={c.id} type="button" role="radio" aria-checked={chosen?.id === c.id} className={cx("rd-veh", chosen?.id === c.id && "on", i === sorted.length - 1 && sorted.length % 2 === 1 && "full")} onClick={() => patch({ categoryId: c.id })}>
                  <div className="ph"><img src={categoryPhoto(c)} alt="" /></div>
                  <div className="nm">{shortName(c.name)}</div><div className="sb">{c.size_label ?? ""}</div><div className="pr">{ugx(fareOf(c))}</div>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {s.step === "when" && (
        <>
          <Head title="Helpers & time" />
          <div className="rfx-card">
            <div className="rfx-row" style={{ marginBottom: 12 }}><IcoChip icon={UsersRound} /><div className="rfx-sp"><div className="rfx-t">Helpers</div><div className="rfx-s">Loading & unloading · agreed with the driver</div></div></div>
            <Stepper value={s.helpers} label="helpers" min={0} max={6} onChange={(n) => patch({ helpers: n })} />
          </div>
          <WhenPicker value={s.when} onChange={(w) => patch({ when: w })} dayStyle="chips" times={4} />
        </>
      )}
      {s.step === "quote" && chosen && (
        <>
          <Head title="Your quote" />
          <PayWith value={pay} onChange={setPay} phone={user?.phone} />
          <div className="rfx-card">
            <div className="rfx-row" style={{ marginBottom: 8 }}><img src={categoryPhoto(chosen)} alt="" style={{ width: 84, height: 58, borderRadius: 14, objectFit: "cover" }} /><div className="rfx-sp"><div className="rfx-t">{shortName(chosen.name)}</div><div className="rfx-s">{route?.pickup.label.split(",")[0].replace(/ /g, "\u00a0")} → {route?.destination.label.split(",")[0].replace(/ /g, "\u00a0")} · {whenText(s.when).replace(/ /g, "\u00a0")}</div></div></div>
            <Kv k={km ? `Trip · ${Math.round(km)} km` : "Trip"} v={ugx(fare)} />
            {s.helpers > 0 && <Kv k={`${s.helpers} helper${s.helpers === 1 ? "" : "s"}`} v="With driver" />}
            <Kv k="Fee" v={ugx(0)} />
            <Kv k="Total" v={ugx(fare)} total />
          </div>
          <BeforeYouPay>
            <B4Row icon={Package} title={`Packed & within ${capacity.replace(/^Up to /i, "")}`} right={<OkTick on={fits} onClick={() => setFits(!fits)} label="Packed and within the vehicle limit" />} />
            <B4Row icon={FileText} title={"I agree to the Move\u00a0terms"} right={<Toggle on={terms} onChange={setTerms} label="I agree to the Move terms" />} />
          </BeforeYouPay>
        </>
      )}
      {s.step === "booked" && chosen && (
        <>
          <div className="rd-map" style={{ height: 250 }}><MapArt height={250} kind="move" /><span className="rfx-pill glass" style={{ position: "absolute", left: 12, top: 12 }}><span className="rfx-dot" />{s.when.mode === "now" ? "Finding your driver" : "Driver assigned before pick-up"}</span></div>
          <Success compact icon={Check} title="Move booked" sub={`${s.when.mode === "now" ? "Now" : `${dayLong(s.when.day)} · ${clock(s.when.time)}`}${s.helpers ? ` · ${s.helpers} helpers` : ""}`} />
          <div className="rfx-card">
            <div className="rd-drv"><IcoChip icon={Truck} /><div className="rfx-sp"><div className="rfx-t">{shortName(chosen.name)}</div><div className="rfx-s">{chosen.size_label}</div></div></div>
            <div className="rfx-grid g2" style={{ marginTop: 12 }}>
              <button type="button" className="rfx-btn sm" onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?chat=1`); }}><MessageCircle size={18} aria-hidden />Message</button>
              <button type="button" className="rfx-btn sm" onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?call=1`); }}><Phone size={18} aria-hidden />Call</button>
            </div>
          </div>
          <RouteBox a={pickup} b={dest} right={<Pill tone="gold">{ugx(fare)}</Pill>} />
        </>
      )}
      <ErrorNote message={error} />
      {s.step === "load" && <PracticeVehiclePhotoCredits />}
    </div>
  );
}
