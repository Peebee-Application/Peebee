"use client";

import type { MoveQuoteResponse } from "@peebee/shared";
import { AlertTriangle, Check, FileText, House, MessageCircle, Package, Phone, ShieldAlert, Sofa, Truck, UsersRound, Warehouse } from "lucide-react";
import { PracticeVehiclePhotoCredits } from "../PracticeVehiclePhoto";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { matchingMoveQuote, moveHelperRequest, moveQuoteExpired, moveQuoteReviewKey, moveReviewFor, pendingMoveOrder, type MoveQuoteReview } from "../../lib/move-quote-review";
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
  const [review, setReview] = useState<MoveQuoteReview | null>(null);
  const [quoteVersion, setQuoteVersion] = useState(0);
  const [expiredQuoteId, setExpiredQuoteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [quoteResult, setQuoteResult] = useState<{ key: string; quote: MoveQuoteResponse["quote"] | null; error?: string } | null>(null);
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

  const pickup = route?.pickup.label ?? "Current location";
  const dest = route?.destination.label ?? "Choose where to";
  const capacity = chosen?.max_payload_kg ? `${chosen.max_payload_kg.toLocaleString("en-UG")} kg` : (chosen?.size_label ?? chosen?.name ?? "");

  const helperLimit = chosen?.helpers_supported ? (chosen.max_helpers ?? 6) : 0;
  const requestedHelpers = moveHelperRequest(s.helpers, !!chosen?.helpers_supported, helperLimit);
  const quoteInput = useMemo<Parameters<typeof api.createMoveQuote>[0] | null>(() => {
    if ((s.step !== "quote" && s.step !== "booked") || !chosen || !route) return null;
    const p = route.pickup, d = route.destination;
    return {
      categoryId: chosen.id,
      pickupArea: p.area ?? undefined,
      pickupAddress: p.address ?? p.label,
      pickupLat: p.lat,
      pickupLng: p.lng,
      destinationArea: d.area ?? undefined,
      destinationAddress: d.address ?? d.label,
      destinationLat: d.lat,
      destinationLng: d.lng,
      helpersRequested: requestedHelpers,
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
    };
  }, [chosen, route, requestedHelpers, s.step, s.when.mode, s.when.day, s.when.time, s.load, s.itemSummary, s.packageCount, s.estimatedWeightKg, s.maxLengthCm, s.maxWidthCm, s.maxHeightCm, s.fragile, s.loadingAccess, s.pickupFloors, s.dropoffFloors]);
  // Changing any quote input, recipient or refresh invalidates the old displayed price immediately.
  const quoteKey = moveQuoteReviewKey(quoteInput, quoteVersion, user?.id, s.recipientName, s.recipientPhone);
  const serverQuote = matchingMoveQuote(quoteKey, quoteResult);
  const currentReview = serverQuote ? moveReviewFor(serverQuote.id, review) : null;
  const quoteExpired = !!serverQuote && expiredQuoteId === serverQuote.id;
  const pendingOrder = pendingMoveOrder(s.step, s.orderId);
  const currentQuoteResult = quoteResult?.key === quoteKey ? quoteResult : null;
  const quoteLoading = s.step === "quote" && !!quoteInput && !pendingOrder && !currentQuoteResult;
  const refreshQuote = () => { setReview(null); setError(null); setQuoteVersion((v) => v + 1); };

  // Fetch a new immutable quote only for the current input. A saved order resumes payment instead.
  useEffect(() => {
    if (s.step !== "quote" || !quoteInput || !quoteKey || s.orderId || quoteResult?.key === quoteKey) return;
    let active = true;
    api.createMoveQuote(quoteInput)
      .then((res) => {
        if (!active) return;
        if (moveQuoteExpired(res.quote.expiresAt, Date.now())) setExpiredQuoteId(res.quote.id);
        setQuoteResult({ key: quoteKey, quote: res.quote });
      })
      .catch((err) => {
        if (!active) return;
        setQuoteResult({ key: quoteKey, quote: null, error: errorMessage(err) });
      });
    return () => { active = false; };
  }, [s.step, s.orderId, quoteInput, quoteKey, quoteResult]);

  useEffect(() => {
    if (!serverQuote || s.step !== "quote") return;
    const expiresIn = Date.parse(serverQuote.expiresAt) - Date.now();
    const timer = setTimeout(() => setExpiredQuoteId(serverQuote.id), Number.isFinite(expiresIn) ? Math.max(0, expiresIn) : 0);
    return () => clearTimeout(timer);
  }, [serverQuote, s.step]);

  async function book() {
    if (busy) return;
    if (s.orderId) { router.push(`/orders/${s.orderId}/pay`); return; }
    if (!chosen || !route || missingSelectedCategory) return;
    // MOVE-DA05: Fail closed — never create an uncontracted cargo booking without a server-issued Move quote.
    if (!serverQuote || quoteLoading || moveQuoteExpired(serverQuote.expiresAt, Date.now())) {
      setError("A current Move quote is required before booking. Please refresh your quote.");
      return;
    }
    if (!currentReview?.fits || !currentReview.terms) {
      setError("Please confirm the manifest and terms for this quote before booking.");
      return;
    }
    if (s.when.mode === "now" && serverQuote.supplyAvailable === 0) {
      setError(serverQuote.supplyMessage);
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
      const sig = JSON.stringify([chosen.id, serverQuote.id, s.load, s.estimatedWeightKg, requestedHelpers, s.when, p.lat, p.lng, d.lat, d.lng, serverQuote.totalFare]);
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

  const back = pendingOrder || busy ? undefined : BACK[s.step];
  useRegisterNavBack(!!back, () => { if (back) patch({ step: back }); });
  const unsuitable = serverQuote?.suitabilityStatus === "unsuitable";
  const noNowSupply = serverQuote && s.when.mode === "now" && serverQuote.supplyAvailable === 0;
  const action: NavPrimaryAction | null = (() => {
    switch (s.step) {
      case "load": return chosen && !missingSelectedCategory ? { label: "Continue", sublabel: `${chosen.name.split(" ")[0]} · ${ugx(fareOf(chosen))}`, disabled: !route || s.estimatedWeightKg <= 0, onClick: () => patch({ step: "when", categoryId: chosen.id }) } : null;
      case "when": return { label: "Review quote", sublabel: whenText(s.when), disabled: !route || !chosen || missingSelectedCategory, onClick: () => { refreshQuote(); patch({ step: "quote" }); } };
      case "quote": return pendingOrder
        ? { label: "Continue to order", disabled: busy, onClick: () => router.push(`/orders/${pendingOrder}/pay`) }
        : { label: "Pay", detail: serverQuote && !quoteExpired ? `${ugx(serverQuote.totalFare)} · ${pay === "wallet" ? "Wallet" : "MTN"}` : "Verified quote required", confirmation: true, confirmationLabel: "Slide to pay", disabled: !currentReview?.terms || !currentReview.fits || !chosen || !serverQuote || busy || quoteLoading || quoteExpired || unsuitable || Boolean(noNowSupply) || missingSelectedCategory, busy: busy || quoteLoading, onClick: book };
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
                    ? `Up to ${helperLimit} helpers · ${ugx(chosen.helper_fee_per_helper ?? 0)} each`
                    : "Customer arranges loading (helpers not contracted for this class)"}
                </div>
              </div>
            </div>
            <Stepper
              value={requestedHelpers}
              label="helpers"
              min={0}
              max={helperLimit}
              onChange={(n) => patch({ helpers: n })}
            />
            {s.helpers !== requestedHelpers && <p className="text-xs text-ink-500">This truck class supports {requestedHelpers} of your previous {s.helpers} requested helpers. The quote will use the count shown above; arrange any remaining loading separately or choose another class.</p>}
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
      {pendingOrder && (
        <>
          <Head title="Your Move request" />
          <div className="rfx-card" role="status">
            <p className="rfx-t">Your Move request is saved</p>
            <p className="rfx-s">Continue to the existing order to check the payment status or complete payment. You do not need to create another booking.</p>
          </div>
        </>
      )}
      {s.step === "quote" && !pendingOrder && chosen && (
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
            <Kv k={serverQuote ? `Transport · ~${serverQuote.estimatedRoadKm} km est. road` : (km ? `Transport estimate · ~${Math.round(km)} km` : "Transport estimate")} v={ugx(serverQuote ? serverQuote.transportFare : fareOf(chosen))} />
            {serverQuote ? (
              <>
                <Kv k="Helpers requested / included" v={`${serverQuote.helpersRequested} / ${serverQuote.helpersIncluded}`} />
                <Kv
                  k={serverQuote.helpersIncluded > 0 ? `${serverQuote.helpersIncluded} contracted helper${serverQuote.helpersIncluded === 1 ? "" : "s"} (${ugx(serverQuote.helperFeePerHelper)} ea)` : "Loading labor"}
                  v={serverQuote.helpersIncluded > 0 ? ugx(serverQuote.helperFare) : "Customer arranges"}
                />
                {serverQuote.helpersIncluded < serverQuote.helpersRequested && <p className="text-xs text-ink-500">The quote includes fewer helpers than requested. Arrange the remaining help yourself or go back to change your request.</p>}
                {serverQuote.accessFare > 0 && <Kv k="Stairs / access fee" v={ugx(serverQuote.accessFare)} />}
                <Kv
                  k="Declared load"
                  v={`${s.estimatedWeightKg} kg · ${s.packageCount} pcs${s.maxLengthCm || s.maxWidthCm || s.maxHeightCm ? ` · ${s.maxLengthCm ?? "–"}×${s.maxWidthCm ?? "–"}×${s.maxHeightCm ?? "–"} cm` : ""}`}
                />
              </>
            ) : (
              <Kv k="Loading & tariff" v={quoteLoading ? "Calculating verified quote…" : "Unavailable — retry quote"} />
            )}
            <Kv k="Total quoted price" v={serverQuote ? ugx(serverQuote.totalFare) : "Awaiting verified quote"} total />
            {serverQuote && (
              <p className="mt-2 text-xs text-ink-500">
                {serverQuote.supplyMessage} · {serverQuote.helperNote} Any extra stops, waiting time, or load changes require your in-app approval before charging. Quote v{serverQuote.tariffVersion} expires at {new Date(serverQuote.expiresAt).toLocaleTimeString("en-UG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Kampala" })} EAT.
              </p>
            )}
          </div>
          {!quoteLoading && (!serverQuote || quoteExpired) && (
            <div className="rfx-card" role="status">
              <p className="rfx-t">{quoteExpired ? "This quote has expired" : "A verified quote is not ready"}</p>
              <p className="rfx-s">Refresh to review the current price, helpers and manifest before paying.</p>
              <button type="button" className="rfx-btn sm" disabled={busy} onClick={refreshQuote}>Refresh quote</button>
            </div>
          )}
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
          {serverQuote && currentReview && !quoteLoading && !quoteExpired && !unsuitable && (
            <BeforeYouPay>
              <B4Row icon={Package} title={`Manifest accurate & within ${capacity.replace(/^Up to /i, "")}`} right={<OkTick on={currentReview.fits} onClick={() => setReview((prev) => ({ ...moveReviewFor(serverQuote.id, prev), fits: !currentReview.fits }))} label="Manifest accurate and within vehicle limit" />} />
              <B4Row icon={FileText} title={"I agree to the Move\u00a0freight terms"} right={<Toggle on={currentReview.terms} onChange={(v) => setReview((prev) => ({ ...moveReviewFor(serverQuote.id, prev), terms: v }))} label="I agree to the Move freight terms" />} />
            </BeforeYouPay>
          )}
        </>
      )}
      {s.step === "booked" && chosen && (
        <>
          <div className="rd-map" style={{ height: 250 }}><MapArt height={250} kind="move" /><span className="rfx-pill glass" style={{ position: "absolute", left: 12, top: 12 }}><span className="rfx-dot" />{s.when.mode === "now" ? "Finding your truck" : "Awaiting eligible truck"}</span></div>
          <Success compact icon={Check} title="Move booked" sub={`${s.when.mode === "now" ? "Now" : `${dayLong(s.when.day)} · ${clock(s.when.time)}`}${serverQuote?.helpersIncluded ? ` · ${serverQuote.helpersIncluded} helpers` : ""}`} />
          <div className="rfx-card">
            <div className="rd-drv"><IcoChip icon={Truck} /><div className="rfx-sp"><div className="rfx-t">{shortName(chosen.name)}</div><div className="rfx-s">{capacity}</div></div></div>
            <div className="rfx-grid g2" style={{ marginTop: 12 }}>
              <button type="button" className="rfx-btn sm" onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?chat=1`); }}><MessageCircle size={18} aria-hidden />Message</button>
              <button type="button" className="rfx-btn sm" onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?call=1`); }}><Phone size={18} aria-hidden />Call</button>
            </div>
          </div>
          <RouteBox a={pickup} b={dest} right={serverQuote ? <Pill tone="gold">{ugx(serverQuote.totalFare)}</Pill> : undefined} />
          {!serverQuote && <p className="rfx-s">View the confirmed fare and payment status in your order.</p>}
        </>
      )}
      <ErrorNote message={error ?? currentQuoteResult?.error ?? null} />
      {s.step === "load" && <PracticeVehiclePhotoCredits />}
    </div>
  );
}
