"use client";

import type { MoveQuoteResponse } from "@peebee/shared";
import { AlertTriangle, Check, FileText, House, MessageCircle, Package, Phone, ShieldAlert, Sofa, Truck, UsersRound, Warehouse } from "lucide-react";
import { PracticeVehiclePhotoCredits } from "../PracticeVehiclePhoto";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { addToCalendar } from "./VipFlow";
import { categoryPhoto, clock, dayLong, defaultWhen, kampalaInstant, useCategoryQuotes, useRideRoute, WhenPicker, whenText, type When } from "./common";
import { payForOrder, useFlowState } from "./flow-state";
import { B4Row, BeforeYouPay, Chips, cx, ErrorNote, Head, IcoChip, Kv, MapArt, OkTick, PayWith, Pill, RouteBox, Stepper, Success, Toggle, ugx, type PayMethod } from "./ui";

type Step = "load" | "when" | "quote" | "booked";
type Load = "Few boxes" | "1–2 rooms" | "Whole home" | "Office";
type LoadingAccess = "ground_floor" | "elevator" | "stairs" | "narrow_road" | "loading_dock";
type State = {
  step: Step;
  load: Load;
  categoryId: string | null;
  itemSummary: string;
  packageCount: number;
  estimatedWeightKg: number;
  maxLengthCm: number | null;
  maxWidthCm: number | null;
  maxHeightCm: number | null;
  fragile: boolean;
  loadingAccess: LoadingAccess;
  pickupFloors: number;
  dropoffFloors: number;
  helpers: number;
  recipientName: string;
  recipientPhone: string;
  when: When;
  orderId: string | null;
  requestId: string | null;
  requestSig: string | null;
};
const START: State = {
  step: "load",
  load: "1–2 rooms",
  categoryId: null,
  itemSummary: "Household boxes & furniture",
  packageCount: 12,
  estimatedWeightKg: 450,
  maxLengthCm: null,
  maxWidthCm: null,
  maxHeightCm: null,
  fragile: false,
  loadingAccess: "ground_floor",
  pickupFloors: 0,
  dropoffFloors: 0,
  helpers: 0,
  recipientName: "",
  recipientPhone: "",
  when: defaultWhen("09:00"),
  orderId: null,
  requestId: null,
  requestSig: null,
};
const BACK: Partial<Record<Step, Step>> = { when: "load", quote: "when" };
const LOADS: Array<{ id: Load; label: string; icon: typeof Package; defaultKg: number; defaultPkgs: number }> = [
  { id: "Few boxes", label: "Few boxes", icon: Package, defaultKg: 150, defaultPkgs: 6 },
  { id: "1–2 rooms", label: "1–2 rooms", icon: Sofa, defaultKg: 600, defaultPkgs: 18 },
  { id: "Whole home", label: "Whole home", icon: House, defaultKg: 2200, defaultPkgs: 45 },
  { id: "Office", label: "Office", icon: Warehouse, defaultKg: 3500, defaultPkgs: 60 },
];
const shortName = (name: string) => name.replace(/\s*\((.+)\)/, " · $1").replace(/(\d+)\s+(Ton)\b/, "$1\u00a0$2");

export function MoveFlow() {
  const router = useRouter();
  const { user } = useAuth();
  const route = useRideRoute();
  const [s, setS] = useFlowState<State>("peebee_move_flow_v2", START);
  const patch = (p: Partial<State>) => setS((prev) => ({ ...prev, ...p }));
  const [pay, setPay] = useState<PayMethod>("momo");
  const [terms, setTerms] = useState(false);
  const [fits, setFits] = useState(false);
  const [busy, setBusy] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [serverQuote, setServerQuote] = useState<MoveQuoteResponse["quote"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { categories, fareOf, km } = useCategoryQuotes(route, (c) => c.kind === "cargo");

  // Sort by verified payload capacity first (not fare!), falling back to fare only when limits are absent.
  const sorted = useMemo(
    () => [...(categories ?? [])].sort((a, b) => (a.max_payload_kg ?? Infinity) - (b.max_payload_kg ?? Infinity) || fareOf(a) - fareOf(b)),
    [categories, fareOf],
  );

  // Never silently substitute a vanished selected category!
  const missingSelectedCategory = Boolean(s.categoryId && categories && !sorted.some((c) => c.id === s.categoryId));
  const chosen = s.categoryId
    ? sorted.find((c) => c.id === s.categoryId) ?? null
    : sorted.find((c) => !c.max_payload_kg || c.max_payload_kg >= s.estimatedWeightKg) ?? sorted[0] ?? null;

  const estimatedFare = serverQuote ? serverQuote.totalFare : (chosen ? fareOf(chosen) : 0);
  const pickup = route?.pickup.label ?? "Current location";
  const dest = route?.destination.label ?? "Choose where to";
  const capacity = chosen?.max_payload_kg ? `${chosen.max_payload_kg.toLocaleString("en-UG")} kg` : (chosen?.size_label ?? chosen?.name ?? "");

  // Fetch immutable server Move quote whenever entering quote step or changing quote inputs.
  useEffect(() => {
    if (s.step !== "quote" || !chosen || !route) return;
    let active = true;
    setQuoteLoading(true);
    setError(null);
    const p = route.pickup, d = route.destination;
    api.createMoveQuote({
      categoryId: chosen.id,
      pickupArea: p.area ?? undefined,
      pickupAddress: p.address ?? p.label,
      pickupLat: p.lat,
      pickupLng: p.lng,
      destinationArea: d.area ?? undefined,
      destinationAddress: d.address ?? d.label,
      destinationLat: d.lat,
      destinationLng: d.lng,
      helpersRequested: s.helpers,
      ...(s.when.mode === "later" ? { scheduledFor: kampalaInstant(s.when.day, s.when.time).toISOString() } : {}),
      manifest: {
        loadPreset: s.load,
        items: [{ name: s.itemSummary.trim() || s.load, quantity: Math.max(1, s.packageCount), estimatedWeightKg: s.estimatedWeightKg, fragile: s.fragile }],
        packageCount: Math.max(1, s.packageCount),
        estimatedWeightKg: Math.max(1, s.estimatedWeightKg),
        ...(s.maxLengthCm ? { maxLengthCm: s.maxLengthCm } : {}),
        ...(s.maxWidthCm ? { maxWidthCm: s.maxWidthCm } : {}),
        ...(s.maxHeightCm ? { maxHeightCm: s.maxHeightCm } : {}),
        fragile: s.fragile,
        loadingAccess: s.loadingAccess,
        pickupFloors: s.pickupFloors,
        dropoffFloors: s.dropoffFloors,
      },
    })
      .then((res) => { if (active) setServerQuote(res.quote); })
      .catch((err) => {
        if (!active) return;
        setServerQuote(null);
        setError(errorMessage(err));
      })
      .finally(() => { if (active) setQuoteLoading(false); });
    return () => { active = false; };
  }, [s.step, chosen?.id, route?.pickup.lat, route?.pickup.lng, route?.destination.lat, route?.destination.lng, s.load, s.itemSummary, s.packageCount, s.estimatedWeightKg, s.maxLengthCm, s.maxWidthCm, s.maxHeightCm, s.fragile, s.loadingAccess, s.pickupFloors, s.dropoffFloors, s.helpers, s.when.mode, s.when.day, s.when.time]);

  async function book() {
    if (!chosen || !route || busy || missingSelectedCategory) return;
    // MOVE-DA05: Fail closed — never create an uncontracted cargo booking without a server-issued Move quote.
    if (!serverQuote) {
      setError("A verified Move quote is required before booking. Please refresh your quote.");
      return;
    }
    if (serverQuote.suitabilityStatus === "unsuitable") {
      setError(serverQuote.suitabilityReasons.join(" ") || "This load exceeds the selected truck's verified capacity.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const p = route.pickup, d = route.destination;
      const sig = JSON.stringify([chosen.id, serverQuote.id, s.load, s.estimatedWeightKg, s.helpers, s.when, p.lat, p.lng, d.lat, d.lng, serverQuote.totalFare]);
      const reqId = s.requestSig === sig && s.requestId ? s.requestId : crypto.randomUUID();
      if (s.requestId !== reqId || s.requestSig !== sig) patch({ requestId: reqId, requestSig: sig });

      const res = await api.bookMoveFromQuote({
        quoteId: serverQuote.id,
        requestId: reqId,
        ...(user?.name ? { senderName: user.name } : {}),
        ...(user?.phone ? { senderPhone: user.phone } : {}),
        ...(s.recipientName.trim() ? { recipientName: s.recipientName.trim() } : {}),
        ...(s.recipientPhone.trim() ? { recipientPhone: s.recipientPhone.trim() } : {}),
      });
      const orderId = res.order.id;

      patch({ orderId });
      const paid = await payForOrder(orderId, pay, serverQuote.totalFare, user?.phone ?? null);
      if (paid === "redirect") return;
      if (paid !== "paid") { router.push(`/orders/${orderId}/pay`); return; }
      patch({ step: "booked", orderId });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const back = BACK[s.step];
  useRegisterNavBack(!!back, () => { if (back) patch({ step: back }); });
  const unsuitable = serverQuote?.suitabilityStatus === "unsuitable";
  const noNowSupply = serverQuote && s.when.mode === "now" && serverQuote.supplyAvailable === 0;
  const action: NavPrimaryAction | null = (() => {
    switch (s.step) {
      case "load": return chosen && !missingSelectedCategory ? { label: "Continue", sublabel: `${chosen.name.split(" ")[0]} · ${ugx(fareOf(chosen))}`, disabled: !route || s.estimatedWeightKg <= 0, onClick: () => patch({ step: "when", categoryId: chosen.id }) } : null;
      case "when": return { label: "Review quote", sublabel: whenText(s.when), onClick: () => patch({ step: "quote" }) };
      case "quote": return { label: "Pay", detail: `${ugx(estimatedFare)} · ${pay === "wallet" ? "Wallet" : "MTN"}`, confirmation: true, confirmationLabel: "Slide to pay", disabled: !terms || !fits || !chosen || !serverQuote || busy || quoteLoading || unsuitable || Boolean(noNowSupply) || missingSelectedCategory, busy: busy || quoteLoading, onClick: book };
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
          {missingSelectedCategory && (
            <ErrorNote message="Your previously selected truck class is no longer active. Please choose another available truck below." />
          )}
          <div>
            <span className="rfx-label">What are you moving?</span>
            <Chips
              className="rr-fit2"
              items={LOADS}
              value={s.load}
              onChange={(v) => {
                const preset = LOADS.find((l) => l.id === v);
                patch({ load: v, estimatedWeightKg: preset?.defaultKg ?? s.estimatedWeightKg, packageCount: preset?.defaultPkgs ?? s.packageCount });
              }}
            />
          </div>
          <div className="rfx-card" style={{ display: "grid", gap: 10 }}>
            <div className="rfx-t">Cargo manifest</div>
            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <span>Main items description</span>
              <input
                type="text"
                value={s.itemSummary}
                onChange={(e) => patch({ itemSummary: e.target.value })}
                placeholder="e.g. Sofa, fridge, 15 cartons"
                className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm"
              />
            </label>
            <div className="rfx-grid g2">
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                <span>Est. weight (kg)</span>
                <input
                  type="number"
                  min={1}
                  max={25000}
                  value={s.estimatedWeightKg}
                  onChange={(e) => patch({ estimatedWeightKg: Math.max(1, Number(e.target.value) || 0) })}
                  className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm"
                />
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                <span>Packages / pieces</span>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={s.packageCount}
                  onChange={(e) => patch({ packageCount: Math.max(1, Number(e.target.value) || 1) })}
                  className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="rfx-grid g3" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
                <span>Max L (cm)</span>
                <input
                  type="number"
                  min={1}
                  max={1500}
                  placeholder="Optional"
                  value={s.maxLengthCm ?? ""}
                  onChange={(e) => patch({ maxLengthCm: e.target.value ? Math.max(1, Number(e.target.value)) : null })}
                  className="w-full rounded-xl border border-[var(--border-faint)] px-2.5 py-2 text-sm"
                />
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
                <span>Max W (cm)</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  placeholder="Optional"
                  value={s.maxWidthCm ?? ""}
                  onChange={(e) => patch({ maxWidthCm: e.target.value ? Math.max(1, Number(e.target.value)) : null })}
                  className="w-full rounded-xl border border-[var(--border-faint)] px-2.5 py-2 text-sm"
                />
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
                <span>Max H (cm)</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  placeholder="Optional"
                  value={s.maxHeightCm ?? ""}
                  onChange={(e) => patch({ maxHeightCm: e.target.value ? Math.max(1, Number(e.target.value)) : null })}
                  className="w-full rounded-xl border border-[var(--border-faint)] px-2.5 py-2 text-sm"
                />
              </label>
            </div>
            <label className="flex items-center justify-between text-sm">
              <span>Contains fragile items</span>
              <Toggle on={s.fragile} onChange={(v) => patch({ fragile: v })} label="Contains fragile items" />
            </label>
          </div>
          {categories === null ? <div className="rfx-grid g2"><div className="rfx-skel" style={{ height: 190 }} /><div className="rfx-skel" style={{ height: 190 }} /></div> : (
            <div className="rfx-grid g2" role="radiogroup" aria-label="Vehicle">
              {sorted.map((c, i) => {
                const overweight = c.max_payload_kg != null && s.estimatedWeightKg > c.max_payload_kg;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={chosen?.id === c.id}
                    className={cx("rd-veh", chosen?.id === c.id && "on", i === sorted.length - 1 && sorted.length % 2 === 1 && "full")}
                    style={overweight ? { opacity: 0.6 } : undefined}
                    onClick={() => patch({ categoryId: c.id })}
                  >
                    <div className="ph"><img src={categoryPhoto(c)} alt="" /></div>
                    <div className="nm">{shortName(c.name)}</div>
                    <div className="sb">{c.max_payload_kg ? `Max ${c.max_payload_kg.toLocaleString("en-UG")} kg` : (c.size_label ?? "")}</div>
                    <div className="pr">{overweight ? "Load too heavy" : ugx(fareOf(c))}</div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
      {s.step === "when" && (
        <>
          <Head title="Helpers, access & time" />
          <div className="rfx-card" style={{ display: "grid", gap: 10 }}>
            <div className="rfx-row">
              <IcoChip icon={UsersRound} />
              <div className="rfx-sp">
                <div className="rfx-t">Loading helpers</div>
                <div className="rfx-s">
                  {chosen?.helpers_supported
                    ? `Up to ${chosen.max_helpers ?? 6} helpers · ${ugx(chosen.helper_fee_per_helper ?? 0)} each`
                    : "Customer arranges loading (helpers not contracted for this class)"}
                </div>
              </div>
            </div>
            <Stepper
              value={chosen?.helpers_supported ? Math.min(s.helpers, chosen.max_helpers ?? 6) : 0}
              label="helpers"
              min={0}
              max={chosen?.helpers_supported ? (chosen.max_helpers ?? 6) : 0}
              onChange={(n) => patch({ helpers: n })}
            />
            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <span>Loading access</span>
              <select
                value={s.loadingAccess}
                onChange={(e) => patch({ loadingAccess: e.target.value as LoadingAccess })}
                className="w-full rounded-xl border border-[var(--border-faint)] bg-transparent px-3 py-2 text-sm"
              >
                <option value="ground_floor">Ground floor / direct road access</option>
                <option value="elevator">Elevator / lift available</option>
                <option value="stairs">Stairs only</option>
                <option value="narrow_road">Narrow road / restricted truck access</option>
                <option value="loading_dock">Commercial loading dock</option>
              </select>
            </label>
            <div className="rfx-grid g2">
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                <span>Pickup stairs (floors)</span>
                <input type="number" min={0} max={20} value={s.pickupFloors} onChange={(e) => patch({ pickupFloors: Math.max(0, Number(e.target.value) || 0) })} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm" />
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                <span>Dropoff stairs (floors)</span>
                <input type="number" min={0} max={20} value={s.dropoffFloors} onChange={(e) => patch({ dropoffFloors: Math.max(0, Number(e.target.value) || 0) })} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm" />
              </label>
            </div>
            <div className="rfx-grid g2">
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                <span>Recipient name (optional)</span>
                <input type="text" value={s.recipientName} onChange={(e) => patch({ recipientName: e.target.value })} placeholder="Who receives cargo" className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm" />
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                <span>Recipient phone (optional)</span>
                <input type="tel" value={s.recipientPhone} onChange={(e) => patch({ recipientPhone: e.target.value })} placeholder="+256 7..." className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm" />
              </label>
            </div>
          </div>
          <WhenPicker value={s.when} onChange={(w) => patch({ when: w })} dayStyle="chips" times={4} />
        </>
      )}
      {s.step === "quote" && chosen && (
        <>
          <Head title="Your Move quote" />
          <PayWith value={pay} onChange={setPay} phone={user?.phone} />
          <div className="rfx-card">
            <div className="rfx-row" style={{ marginBottom: 8 }}>
              <img src={categoryPhoto(chosen)} alt="" style={{ width: 84, height: 58, borderRadius: 14, objectFit: "cover" }} />
              <div className="rfx-sp">
                <div className="rfx-t">{shortName(chosen.name)}</div>
                <div className="rfx-s">{route?.pickup.label.split(",")[0].replace(/ /g, "\u00a0")} → {route?.destination.label.split(",")[0].replace(/ /g, "\u00a0")} · {whenText(s.when).replace(/ /g, "\u00a0")}</div>
              </div>
            </div>
            <Kv k={serverQuote ? `Transport · ~${serverQuote.estimatedRoadKm} km est. road` : (km ? `Transport · ~${Math.round(km)} km` : "Transport")} v={ugx(serverQuote ? serverQuote.transportFare : estimatedFare)} />
            {serverQuote ? (
              <>
                <Kv
                  k={serverQuote.helpersIncluded > 0 ? `${serverQuote.helpersIncluded} contracted helper${serverQuote.helpersIncluded === 1 ? "" : "s"} (${ugx(serverQuote.helperFeePerHelper)} ea)` : "Loading labor"}
                  v={serverQuote.helpersIncluded > 0 ? ugx(serverQuote.helperFare) : "Customer arranges"}
                />
                {serverQuote.accessFare > 0 && <Kv k="Stairs / access fee" v={ugx(serverQuote.accessFare)} />}
                <Kv
                  k="Declared load"
                  v={`${s.estimatedWeightKg} kg · ${s.packageCount} pcs${s.maxLengthCm || s.maxWidthCm || s.maxHeightCm ? ` · ${s.maxLengthCm ?? "–"}×${s.maxWidthCm ?? "–"}×${s.maxHeightCm ?? "–"} cm` : ""}`}
                />
              </>
            ) : (
              <Kv k="Loading & tariff" v={quoteLoading ? "Calculating verified quote…" : "Unavailable — retry quote"} />
            )}
            <Kv k="Total agreed price" v={ugx(estimatedFare)} total />
            {serverQuote && (
              <p className="mt-2 text-xs text-ink-500">
                {serverQuote.supplyMessage} · {serverQuote.helperNote} Any extra stops, waiting time, or load changes require your in-app approval before charging. Quote v{serverQuote.tariffVersion} expires at {new Date(serverQuote.expiresAt).toLocaleTimeString("en-UG", { hour: "2-digit", minute: "2-digit" })}.
              </p>
            )}
          </div>
          {serverQuote && serverQuote.suitabilityStatus !== "suitable" && (
            <div className="rfx-card" role="alert" style={{ borderColor: "rgba(220,38,38,0.4)" }}>
              <div className="rfx-row">
                <IcoChip icon={serverQuote.suitabilityStatus === "unsuitable" ? ShieldAlert : AlertTriangle} />
                <div className="rfx-sp">
                  <div className="rfx-t">{serverQuote.suitabilityStatus === "unsuitable" ? "Load exceeds truck limit" : "Operations review required"}</div>
                  <div className="rfx-s">{serverQuote.suitabilityReasons.join(" ")}</div>
                </div>
              </div>
            </div>
          )}
          <BeforeYouPay>
            <B4Row icon={Package} title={`Manifest accurate & within ${capacity.replace(/^Up to /i, "")}`} right={<OkTick on={fits} onClick={() => setFits(!fits)} label="Manifest accurate and within vehicle limit" />} />
            <B4Row icon={FileText} title={"I agree to the Move\u00a0freight terms"} right={<Toggle on={terms} onChange={setTerms} label="I agree to the Move freight terms" />} />
          </BeforeYouPay>
        </>
      )}
      {s.step === "booked" && chosen && (
        <>
          <div className="rd-map" style={{ height: 250 }}><MapArt height={250} kind="move" /><span className="rfx-pill glass" style={{ position: "absolute", left: 12, top: 12 }}><span className="rfx-dot" />{s.when.mode === "now" ? "Finding your truck" : "Truck assigned before pick-up"}</span></div>
          <Success compact icon={Check} title="Move booked" sub={`${s.when.mode === "now" ? "Now" : `${dayLong(s.when.day)} · ${clock(s.when.time)}`}${serverQuote?.helpersIncluded ? ` · ${serverQuote.helpersIncluded} helpers` : ""}`} />
          <div className="rfx-card">
            <div className="rd-drv"><IcoChip icon={Truck} /><div className="rfx-sp"><div className="rfx-t">{shortName(chosen.name)}</div><div className="rfx-s">{capacity}</div></div></div>
            <div className="rfx-grid g2" style={{ marginTop: 12 }}>
              <button type="button" className="rfx-btn sm" onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?chat=1`); }}><MessageCircle size={18} aria-hidden />Message</button>
              <button type="button" className="rfx-btn sm" onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?call=1`); }}><Phone size={18} aria-hidden />Call</button>
            </div>
          </div>
          <RouteBox a={pickup} b={dest} right={<Pill tone="gold">{ugx(estimatedFare)}</Pill>} />
        </>
      )}
      <ErrorNote message={error} />
      {s.step === "load" && <PracticeVehiclePhotoCredits />}
    </div>
  );
}
