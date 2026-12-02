"use client";

import { detectMobileMoneyNetwork, mobileMoneyNetworkLabel } from "@peebee/shared";
import {
  Ban, Bike, Calculator, Calendar, CalendarDays, Check, ChevronLeft, ChevronRight, CircleCheck, Droplets, Flame, Info, Leaf, MapPin, Minus, Plus,
  Repeat, RotateCcw, ShieldCheck, Shirt, ShoppingBag, Smartphone, Star, Sun, Sunrise, Sunset, Wallet, X, Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import {
  clearLaundryBookingDraft, markLaundryBuyReturn, readLaundryBookingDraft, saveLaundryBookingDraft, takeLaundryBagJustBought,
  type LaundryBookingDraft,
} from "../../lib/laundry-booking-draft";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { MobileNumberPicker } from "../MobileNumberPicker";
import { BottomDrawer } from "../BottomDrawer";
import { PlaceFlow } from "../PlaceFlow";
import { RideWhereField } from "../places/RideWhereField";
import { loadPlaces, type Place } from "../../lib/places";
import { defaultLaundryPlace, LaundryLocations, pickedFromSearch, type PickedPlace } from "./LaundryLocations";
import { Notice, Spinner, UnavailablePanel } from "../work/WorkUI";
import { WorkTopUp } from "../work/WorkTopUp";
import { newIdempotencyKey, workFailure, type WorkFailure } from "../work/work-utils";
import {
  ITEM_CHIPS, LAUNDRY_DEFAULTS, isBag, itemIcon, packageIcon, plain, priceFor, sizeLabel, ugx,
  type LaundryCatalog, type LaundryItem, type LaundryPackage, type Treatment,
} from "./laundry-data";

type Step = "packages" | "items" | "addons" | "pickup" | "pay";
const STEPS: Step[] = ["packages", "items", "addons", "pickup", "pay"];
const NEXT_LABEL: Record<Exclude<Step, "pay">, string> = { packages: "Next", items: "Next", addons: "Next", pickup: "Payment" };
type Method = "mobile_money" | "wallet";
const METHODS = [
  { id: "mobile_money", label: "Mobile Money", icon: Smartphone },
  { id: "wallet", label: "Wallet", icon: Wallet },
] as const;
type Quote = Awaited<ReturnType<typeof api.laundryQuote>>;
const TOPUP_POLL_MS = 3000;
const TOPUP_GIVE_UP_MS = 3 * 60_000;
/** Slots that start sooner than this are hidden for today; the API enforces its own lead time too. */
const LEAD_MINUTES = 60;

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const itemKey = (id: string, t: Treatment) => `${id}:${t}`;

type TimeCluster = "morning" | "afternoon" | "evening";
const TIME_CLUSTERS: { id: TimeCluster; label: string; icon: typeof Sunrise }[] = [
  { id: "morning", label: "Morning", icon: Sunrise },
  { id: "afternoon", label: "Afternoon", icon: Sun },
  { id: "evening", label: "Evening", icon: Sunset },
];
/** Morning is before 12:00, afternoon is 12:00–16:00, evening is 16:00 onwards. */
function clusterOf(startsAt: Date): TimeCluster {
  const h = startsAt.getHours() + startsAt.getMinutes() / 60;
  if (h < 12) return "morning";
  if (h < 16) return "afternoon";
  return "evening";
}
function slotWhenLabel(startsAt: Date, now = new Date()): string {
  const hm = `${startsAt.getHours()}:${pad(startsAt.getMinutes())}`;
  if (startsAt.toDateString() === now.toDateString()) return `Today · ${hm}`;
  return `${startsAt.toLocaleDateString("en-UG", { weekday: "short" })} ${startsAt.getDate()} · ${hm}`;
}

/**
 * Laundry booking, one step at a time: bags, dry clean and ironing items, add-ons, pickup, payment.
 * The bottom nav owns every action: "Next: …" with the running total on each step, Back to the step
 * before, and Slide to pay on payment. Nothing here has its own primary button.
 */
export function LaundryBooking() {
  const router = useRouter();
  const [data, setData] = useState<LaundryCatalog | null>(null);
  const [loadFailure, setLoadFailure] = useState<WorkFailure | null>(null);
  const [step, setStep] = useState<Step>("packages");
  const [sheet, setSheet] = useState<{ id: string; count: number } | null>(null);
  const [pkgCounts, setPkgCounts] = useState<Record<string, number>>({});
  const [itemCounts, setItemCounts] = useState<Record<string, number>>({});
  /** Wash & fold: is the customer sending approved Peebee bags? Without them the laundry may counter the price. */
  const [hasBag, setHasBag] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Treatment>("dry_clean");
  const [chip, setChip] = useState("all");
  const [detergent, setDetergent] = useState<"standard" | "fragrance_free">("standard");
  const [notes, setNotes] = useState("");
  const [frequency, setFrequency] = useState<"one_time" | "weekly" | "biweekly">("one_time");
  const [whenMode, setWhenMode] = useState<"now" | "slot">("slot");
  const [day, setDay] = useState(() => dayKey(new Date()));
  const [slot, setSlot] = useState<string | null>(null);
  const [whenOpen, setWhenOpen] = useState(false);
  const [whenCluster, setWhenCluster] = useState<TimeCluster | null>(null);
  const [placeFlow, setPlaceFlow] = useState<"pickup" | "return" | null>(null);
  const [address, setAddress] = useState("");
  const [area, setArea] = useState("");
  const [coords, setCoords] = useState<{ lat?: number; lng?: number }>({});
  const [pickupLocationId, setPickupLocationId] = useState<string | null>(null);
  const [returnSame, setReturnSame] = useState(true);
  const [returnSheet, setReturnSheet] = useState(false);
  const [returnPlace, setReturnPlace] = useState<PickedPlace>({ locationId: null, address: "", area: "" });
  const [draftReady, setDraftReady] = useState(false);
  const [method, setMethod] = useState<Method>("mobile_money");
  const [phone, setPhone] = useState("");
  const [quoted, setQuoted] = useState<{ key: string; quote: Quote } | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<{ redirectUrl: string | null } | null>(null);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [topUp, setTopUp] = useState<{ needed: number; nonce: number } | null>(null);
  const nonce = useRef(0);
  const keyRef = useRef<{ sig: string; key: string } | null>(null);
  const cancelled = useRef(false);
  useEffect(() => () => { cancelled.current = true; }, []);

  function applyPlace(place: PickedPlace) {
    setAddress(place.address);
    setArea(place.area);
    setCoords({ lat: place.lat, lng: place.lng });
    setPickupLocationId(place.locationId);
  }

  // Catalogue, a restored draft (after buying a bag), or a bag chosen on the laundry page.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const draft = readLaundryBookingDraft();
    api.laundryCatalog().then(async (res) => {
      setData(res);
      if (draft) {
        setStep(draft.step);
        setPkgCounts(draft.pkgCounts ?? {});
        setItemCounts(draft.itemCounts ?? {});
        setHasBag(takeLaundryBagJustBought() ? true : draft.hasBag);
        if (draft.tab) setTab(draft.tab as Treatment);
        if (draft.chip) setChip(draft.chip);
        setDetergent(draft.detergent ?? "standard");
        setNotes(draft.notes ?? "");
        setFrequency(draft.frequency ?? "one_time");
        setWhenMode(draft.whenMode ?? "now");
        if (draft.day) setDay(draft.day);
        setSlot(draft.slot);
        setAddress(draft.address ?? "");
        setArea(draft.area ?? "");
        setCoords(draft.coords ?? {});
        setPickupLocationId(draft.pickupLocationId ?? null);
        setReturnSame(draft.returnSame !== false);
        setReturnPlace({
          locationId: draft.returnLocationId ?? null,
          address: draft.returnAddress ?? "",
          area: draft.returnArea ?? "",
          lat: draft.returnCoords?.lat,
          lng: draft.returnCoords?.lng,
        });
        setDraftReady(true);
        return;
      }
      if ((res.ownedBags ?? 0) > 0) setHasBag(true);
      const pkg = params.get("package");
      if (pkg && res.packages.some((p) => p.id === pkg)) setSheet({ id: pkg, count: 1 });
      if (params.get("step") === "items") setStep("items");
      if (params.get("tab") === "iron") setTab("iron");
      const { startHour, endHour } = { ...LAUNDRY_DEFAULTS, ...(res.settings ?? {}) }.pickup;
      const now = new Date();
      const mins = now.getHours() * 60 + now.getMinutes();
      const open = mins >= startHour * 60 && mins < endHour * 60;
      if (open) setWhenMode("now");
      else {
        setWhenMode("slot");
        if (mins >= endHour * 60) {
          const next = new Date();
          next.setDate(next.getDate() + 1);
          setDay(dayKey(next));
        }
      }
      try {
        const locs = await api.getLocations();
        const place = defaultLaundryPlace(locs.locations);
        if (place) applyPlace(place);
        else {
          const loc = JSON.parse(localStorage.getItem("peebee_current_location") ?? "null");
          if (loc?.address) setAddress(loc.address);
          if (loc?.name) setArea(loc.name);
          if (loc?.lat && loc?.lng) setCoords({ lat: loc.lat, lng: loc.lng });
        }
      } catch {
        try {
          const loc = JSON.parse(localStorage.getItem("peebee_current_location") ?? "null");
          if (loc?.address) setAddress(loc.address);
        } catch {}
      }
      setDraftReady(true);
    }).catch((err) => setLoadFailure(workFailure(err)));
  }, []);

  const draft: LaundryBookingDraft = {
    step, pkgCounts, itemCounts, hasBag, tab, chip, detergent, notes, frequency, whenMode, day, slot,
    address, area, coords, pickupLocationId, returnSame,
    returnAddress: returnPlace.address, returnArea: returnPlace.area, returnCoords: { lat: returnPlace.lat, lng: returnPlace.lng },
    returnLocationId: returnPlace.locationId,
  };
  useEffect(() => {
    if (!draftReady) return;
    saveLaundryBookingDraft(draft);
  });

  const settings = { ...LAUNDRY_DEFAULTS, ...(data?.settings ?? {}) };
  const packages = data?.packages ?? [];
  const items = data?.items ?? [];
  const packagesUgx = packages.reduce((s, p) => s + p.priceUgx * (pkgCounts[p.id] ?? 0), 0);
  const bagCount = packages.filter(isBag).reduce((s, p) => s + (pkgCounts[p.id] ?? 0), 0);
  const bagAnswerNeeded = bagCount > 0 && hasBag == null;
  const itemLines = useMemo(() => Object.entries(itemCounts).filter(([, n]) => n > 0).map(([k, count]) => {
    const [itemId, treatment] = k.split(":") as [string, Treatment];
    return { itemId, treatment, count };
  }), [itemCounts]);
  const itemsUgx = itemLines.reduce((s, l) => {
    const it = items.find((i) => i.id === l.itemId);
    return s + (it ? (priceFor(it, l.treatment) ?? 0) * l.count : 0);
  }, 0);
  const basketUgx = packagesUgx + itemsUgx;
  const basketEmpty = basketUgx === 0;

  // Live quote: the server's price for the whole basket, including the boda and any fee.
  const quoteInput = useMemo(() => ({
    packages: Object.entries(pkgCounts).filter(([, n]) => n > 0).map(([packageId, count]) => ({ packageId, count })),
    items: itemLines,
  }), [pkgCounts, itemLines]);
  const quoteKey = JSON.stringify(quoteInput);
  const hasBasket = quoteInput.packages.length > 0 || quoteInput.items.length > 0;
  useEffect(() => {
    if (!hasBasket) return;
    let live = true;
    const t = setTimeout(() => {
      api.laundryQuote(quoteInput).then((q) => { if (live) setQuoted({ key: quoteKey, quote: q }); }).catch(() => {});
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [quoteInput, quoteKey, hasBasket]);
  // A quote counts only for the basket it was made for.
  const quote = hasBasket && quoted?.key === quoteKey ? quoted.quote : null;
  const quoteBusy = hasBasket && !quote;
  const totalUgx = quote?.customerTotalUgx ?? null;

  // Pickup days and slots from admin's settings.
  const days = useMemo(() => Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return d; }), []);
  const slots = useMemo(() => {
    const out: { id: string; label: string; startsAt: Date }[] = [];
    const { startHour, endHour, slotMinutes } = settings.pickup;
    for (let m = startHour * 60; m + slotMinutes <= endHour * 60; m += slotMinutes) {
      const id = `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
      const end = m + slotMinutes;
      out.push({ id, label: `${Math.floor(m / 60)}:${pad(m % 60)} – ${Math.floor(end / 60)}:${pad(end % 60)}`, startsAt: new Date(`${day}T${id}:00`) });
    }
    return out;
  }, [day, settings.pickup.startHour, settings.pickup.endHour, settings.pickup.slotMinutes]);
  const slotOpen = (s: { startsAt: Date }) => s.startsAt.getTime() - Date.now() >= LEAD_MINUTES * 60_000;
  // A slot that has passed (or a day change) quietly unpicks itself.
  const chosenSlot = slots.find((s) => s.id === slot && slotOpen(s)) ?? null;
  const pickupReady = address.trim().length >= 3 && (whenMode === "now" || !!chosenSlot) && (returnSame || returnPlace.address.trim().length >= 3);

  const nowOpen = (() => {
    const { startHour, endHour } = settings.pickup;
    const mins = new Date().getHours() * 60 + new Date().getMinutes();
    return mins >= startHour * 60 && mins < endHour * 60;
  })();
  const pickupWhenLabel = whenMode === "now" && nowOpen
    ? "Now"
    : chosenSlot
      ? slotWhenLabel(chosenSlot.startsAt)
      : "Pick a time";
  const clusterSlots = (id: TimeCluster) => slots.filter((s) => clusterOf(s.startsAt) === id);
  const clusterOpen = (id: TimeCluster) => clusterSlots(id).some(slotOpen);

  useEffect(() => {
    if (whenMode !== "slot" || chosenSlot) return;
    const first = slots.find(slotOpen);
    if (first) setSlot(first.id);
  }, [whenMode, slots, chosenSlot]);

  async function applyFromFlow(dest: Place, which: "pickup" | "return") {
    const { saved } = await loadPlaces(true).catch(() => ({ saved: [] as Awaited<ReturnType<typeof loadPlaces>>["saved"] }));
    const place = pickedFromSearch(dest, saved);
    if (which === "pickup") applyPlace(place);
    else {
      const same = place.locationId != null && place.locationId === pickupLocationId;
      setReturnSame(same);
      setReturnPlace(place);
      setReturnSheet(false);
    }
    setPlaceFlow(null);
  }

  const network = detectMobileMoneyNetwork(phone);

  // ---------------------------------------------------------------- moving between steps
  const go = (s: Step) => { setFailure(null); setLocalError(null); setTopUp(null); setStep(s); window.scrollTo({ top: 0 }); };
  const prev = () => {
    if (sheet) { setSheet(null); return; }
    const i = STEPS.indexOf(step);
    if (i <= 0) router.push("/services/laundry");
    else go(STEPS[i - 1]);
  };
  useRegisterNavBack(true, prev);

  // ---------------------------------------------------------------- placing the order
  const placeOrder = useCallback(async () => {
    const payload = {
      ...quoteInput,
      address: address.trim(), area: area.trim() || undefined, lat: coords.lat, lng: coords.lng,
      scheduledFor: whenMode === "slot" && chosenSlot ? chosenSlot.startsAt.toISOString() : undefined,
      frequency, detergent, notes: notes.trim() || undefined, expectedTotalUgx: totalUgx ?? undefined,
      hasApprovedBag: bagCount > 0 && hasBag != null ? hasBag : undefined,
      ...(!returnSame && returnPlace.address.trim().length >= 3 ? {
        returnAddress: returnPlace.address.trim(),
        returnArea: returnPlace.area.trim() || undefined,
        returnLat: returnPlace.lat,
        returnLng: returnPlace.lng,
      } : {}),
    };
    const sig = JSON.stringify(payload);
    if (!keyRef.current || keyRef.current.sig !== sig) keyRef.current = { sig, key: newIdempotencyKey() };
    const res = await api.laundryOrder({ ...payload, idempotencyKey: keyRef.current.key });
    clearLaundryBookingDraft();
    router.push(`/services/work/${encodeURIComponent(res.job.id)}`);
  }, [quoteInput, address, area, coords, whenMode, chosenSlot, frequency, detergent, notes, totalUgx, bagCount, hasBag, returnSame, returnPlace, router]);

  /** Mobile money tops the wallet up by the order total, waits for the network to confirm, then books from the wallet. */
  const payWithMobileMoney = useCallback(async (amount: number) => {
    const start = await api.topUpWallet({ amount, msisdn: phone.trim() });
    setWaiting({ redirectUrl: start.redirectUrl ?? null });
    const began = Date.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, TOPUP_POLL_MS));
      if (cancelled.current) return false;
      const res = await api.refreshTopup(start.topupId).catch(() => null);
      if (res?.topup.status === "successful") return true;
      if (res?.topup.status === "failed") throw new Error("The mobile money payment didn't go through and you haven't been charged. Try again.");
      if (Date.now() - began > TOPUP_GIVE_UP_MS) throw new Error("We haven't seen the payment yet. If you approved it, the money will show in your wallet; then pay from Wallet.");
    }
  }, [phone]);

  const pay = useCallback(async () => {
    setFailure(null);
    setLocalError(null);
    if (totalUgx == null) return;
    setBusy(true);
    try {
      if (method === "mobile_money") {
        const paid = await payWithMobileMoney(totalUgx);
        if (!paid) return;
      }
      setWaiting(null);
      await placeOrder();
    } catch (err) {
      const f = workFailure(err);
      setFailure(f);
      if (f.topUp) { nonce.current += 1; setTopUp({ needed: totalUgx, nonce: nonce.current }); }
      setWaiting(null);
      setBusy(false);
    }
  }, [method, totalUgx, payWithMobileMoney, placeOrder]);

  // ---------------------------------------------------------------- the nav action
  const sheetPkg = sheet ? packages.find((p) => p.id === sheet.id) ?? null : null;
  let action: NavPrimaryAction | null = null;
  if (data) {
    if (sheetPkg && sheet) {
      action = { tone: "step", label: "Add to order", detail: ugx(sheetPkg.priceUgx * sheet.count), onClick: () => { setPkgCounts((c) => ({ ...c, [sheetPkg.id]: sheet.count })); setSheet(null); } };
    } else if (step === "pay") {
      action = busy
        ? { tone: "gold", label: "Please wait…", detail: totalUgx == null ? undefined : ugx(totalUgx), busy: true, onClick: () => {} }
        : {
          tone: "gold", confirmation: true, label: "Pay", detail: totalUgx == null ? undefined : ugx(totalUgx),
          sublabel: method === "mobile_money" && network ? `with ${mobileMoneyNetworkLabel(network)}` : method === "wallet" ? "from wallet" : undefined,
          disabled: totalUgx == null || quoteBusy || (method === "mobile_money" && !network), onClick: pay,
        };
    } else {
      const amount = step === "pickup" ? (totalUgx ?? basketUgx) : basketUgx;
      action = {
        tone: "step", label: NEXT_LABEL[step], detail: ugx(amount),
        disabled: (step !== "packages" && basketEmpty) || (step === "packages" && bagAnswerNeeded) || (step === "pickup" && (!pickupReady || totalUgx == null)),
        onClick: () => {
          if (step === "items" && basketEmpty) { setLocalError("Choose a bag or at least one item."); return; }
          go(STEPS[STEPS.indexOf(step) + 1]);
        },
      };
    }
  }
  useRegisterNavPrimaryAction(action);

  if (loadFailure) {
    return <main className="lp-body mx-auto max-w-lg"><UnavailablePanel title="Laundry unavailable" message={loadFailure.message} backHref="/services/laundry" /></main>;
  }
  if (!data) return <main className="lp-body mx-auto max-w-lg"><Spinner label="Loading laundry" /></main>;

  const tail = (
    <>
      <Notice text={localError ?? undefined} />
      <Notice failure={failure} inlineTopUp={!!topUp} />
      {topUp ? <WorkTopUp key={topUp.nonce} neededUgx={topUp.needed} onCredited={() => { setTopUp(null); void pay(); }} /> : null}
    </>
  );

  return (
    <main className="lp-body mx-auto max-w-lg">
      {step === "packages" && (
        <>
          <Head back="Work" title="Wash & fold" onBack={prev} />
          <div className="lp-stack">
            {packages.map((p) => (
              <PackageRow key={p.id} pkg={p} count={pkgCounts[p.id] ?? 0}
                onOpen={() => setSheet({ id: p.id, count: Math.max(1, pkgCounts[p.id] ?? 0) })}
                onCount={(n) => setPkgCounts((c) => ({ ...c, [p.id]: n }))} />
            ))}
          </div>
          <Estimate label="Estimate" amount={packagesUgx} note={<><ShoppingBag size={20} aria-hidden /><span>One price per bag.</span></>} />
          {bagCount > 0 && (
            <section aria-labelledby="lp-own-bag">
              <div className="ph-section-heading"><h2 id="lp-own-bag">Using Peebee bags?</h2></div>
              <div className="lp-tiles">
                <Choice icon={<ShoppingBag size={24} aria-hidden />} label="Yes" on={hasBag === true} onClick={() => setHasBag(true)} />
                <Choice icon={<Ban size={24} aria-hidden />} label="No" on={hasBag === false} onClick={() => setHasBag(false)} />
              </div>
              {hasBag === false && (
                <>
                  <p className="lp-note lp-bag-warn"><Info size={18} aria-hidden /><span>The laundry may set a new price, which you approve first.</span></p>
                  {settings.storeId && (
                    <button type="button" className="lp-store-cart w-full" onClick={() => {
                      saveLaundryBookingDraft(draft);
                      markLaundryBuyReturn();
                      router.push(`/store/${encodeURIComponent(settings.storeId as string)}`);
                    }}>
                      <ShoppingBag size={18} aria-hidden />Order a bag
                    </button>
                  )}
                </>
              )}
            </section>
          )}
          {tail}
        </>
      )}

      {step === "items" && (
        <>
          <Head back="Wash & fold" title={tab === "dry_clean" ? "Dry clean" : "Ironing"} onBack={prev} />
          <div className="lp-seg" role="group" aria-label="Service">
            <button type="button" aria-pressed={tab === "dry_clean"} onClick={() => { setTab("dry_clean"); setChip("all"); }}><Shirt size={20} aria-hidden />Dry clean</button>
            <button type="button" aria-pressed={tab === "iron"} onClick={() => { setTab("iron"); setChip("all"); }}><Flame size={20} aria-hidden />Ironing</button>
          </div>
          <ItemList items={items} tab={tab} chip={chip} onChip={setChip} counts={itemCounts}
            onCount={(id, n) => setItemCounts((c) => ({ ...c, [itemKey(id, tab)]: n }))} />
          <Estimate
            label={`Estimate · ${itemLines.reduce((s, l) => s + l.count, 0)} items`}
            amount={itemsUgx} />
          {tail}
        </>
      )}

      {step === "addons" && (
        <>
          <Head back="Items" title="Add-ons" onBack={prev} />
          <section aria-labelledby="lp-detergent">
            <div className="ph-section-heading"><h2 id="lp-detergent">Detergent</h2></div>
            <div className="lp-tiles">
              <Choice icon={<Droplets size={24} aria-hidden />} label="Standard" on={detergent === "standard"} onClick={() => setDetergent("standard")} />
              <Choice icon={<Leaf size={24} aria-hidden />} label="Fragrance-free" on={detergent === "fragrance_free"} onClick={() => setDetergent("fragrance_free")} />
            </div>
          </section>
          <div>
            <label className="lp-label" htmlFor="lp-notes">Care notes</label>
            <div className="lp-field" style={{ alignItems: "flex-start" }}>
              <textarea id="lp-notes" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Stains, delicate items…" />
            </div>
          </div>
          <section aria-labelledby="lp-often">
            <div className="ph-section-heading"><h2 id="lp-often">How often?</h2></div>
            <div className="lp-tiles">
              <Choice icon={<Calendar size={24} aria-hidden />} label="Just once" on={frequency === "one_time"} onClick={() => setFrequency("one_time")} />
              <Choice icon={<Repeat size={24} aria-hidden />} label="Every week" on={frequency === "weekly"} onClick={() => setFrequency("weekly")} />
              <div className="lp-full"><Choice icon={<CalendarDays size={24} aria-hidden />} label="Every 2 weeks" on={frequency === "biweekly"} onClick={() => setFrequency("biweekly")} /></div>
            </div>
          </section>
          {tail}
        </>
      )}

      {step === "pickup" && (
        <>
          <Head back="Add-ons" title="Pickup" onBack={prev} />
          <div className="space-y-3">
          <RideWhereField
            label="Pickup from?"
            onSearch={() => setPlaceFlow("pickup")}
            whenLabel={pickupWhenLabel}
            whenOpen={whenOpen}
            onToggleWhen={() => setWhenOpen((o) => { const next = !o; if (!next) setWhenCluster(null); return next; })}
          />
          <LaundryLocations
            value={{ locationId: pickupLocationId, address, area, lat: coords.lat, lng: coords.lng }}
            onChange={applyPlace}
          />
          </div>
          <section aria-labelledby="lp-return">
            <ul className="ph-list-rows">
              <li>
                <button type="button" id="lp-return" onClick={() => setReturnSheet(true)} className="flex w-full items-center gap-3 p-3 text-left" style={{ minHeight: 80 }}>
                  <span className="ph-icon-chip"><MapPin size={22} strokeWidth={1.75} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <strong>Return to</strong>
                    <small>{returnSame ? "Same as pickup" : (returnPlace.area || returnPlace.address || "A different place")}</small>
                  </span>
                  <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
                </button>
              </li>
            </ul>
            <BottomDrawer isOpen={returnSheet} onClose={() => setReturnSheet(false)} title="Return to">
              <RideWhereField label="Return to?" onSearch={() => setPlaceFlow("return")} />
              <LaundryLocations
                value={returnSame ? { locationId: pickupLocationId, address, area, lat: coords.lat, lng: coords.lng } : returnPlace}
                onChange={(place) => {
                  const same = place.locationId != null && place.locationId === pickupLocationId;
                  setReturnSame(same);
                  setReturnPlace(place);
                  setReturnSheet(false);
                }}
              />
              <button
                type="button"
                className="ph-secondary"
                onClick={() => { setReturnSame(true); setReturnSheet(false); }}
              >
                Same as pickup
              </button>
            </BottomDrawer>
          </section>
          <BottomDrawer
            isOpen={whenOpen}
            onClose={() => { setWhenOpen(false); setWhenCluster(null); }}
            title="When"
          >
            <div id="ride-when" className="space-y-5">
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 text-left shadow-[var(--shadow-card)] disabled:opacity-40"
                style={{ minHeight: 80 }}
                disabled={!nowOpen}
                aria-pressed={whenMode === "now"}
                onClick={() => { setWhenMode("now"); setWhenOpen(false); setWhenCluster(null); }}
              >
                <span className="ph-icon-chip"><Zap size={22} strokeWidth={1.75} aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-[17px] font-bold text-ink">Now</strong>
                  <small className="text-ink-500">As soon as a rider can collect</small>
                </span>
              </button>
              <section aria-labelledby="lp-day">
                <div className="ph-section-heading"><h2 id="lp-day">Day</h2><span className="text-[17px] font-semibold text-ink-500">{days[0].toLocaleDateString("en-UG", { month: "long" })}</span></div>
                <div className="lp-days">
                  {days.map((d) => {
                    const k = dayKey(d);
                    return (
                      <button key={k} type="button" className="lp-day" aria-pressed={day === k} onClick={() => setDay(k)}
                        aria-label={d.toLocaleDateString("en-UG", { weekday: "long", day: "numeric", month: "long" })}>
                        <span>{d.toLocaleDateString("en-UG", { weekday: "short" })}</span><b>{d.getDate()}</b>
                      </button>
                    );
                  })}
                </div>
              </section>
              <section aria-labelledby="lp-time">
                <div className="ph-section-heading"><h2 id="lp-time">Time</h2></div>
                <div className="lp-tiles">
                  {TIME_CLUSTERS.map((c, i) => {
                    const last = i === TIME_CLUSTERS.length - 1 && TIME_CLUSTERS.length % 2 === 1;
                    const on = whenMode === "slot" && !!chosenSlot && clusterOf(chosenSlot.startsAt) === c.id;
                    return (
                      <div key={c.id} className={last ? "lp-full" : undefined}>
                        <Choice
                          icon={createElement(c.icon, { size: 24, strokeWidth: 1.75, "aria-hidden": true })}
                          label={c.label}
                          on={on}
                          stack
                          disabled={!clusterOpen(c.id)}
                          onClick={() => setWhenCluster(c.id)}
                        />
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </BottomDrawer>
          <BottomDrawer
            isOpen={whenOpen && !!whenCluster}
            onClose={() => setWhenCluster(null)}
            title={TIME_CLUSTERS.find((c) => c.id === whenCluster)?.label ?? "Time"}
            overlayClassName="z-[60]"
          >
            <div className="lp-tiles">
              {(whenCluster ? clusterSlots(whenCluster) : []).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="lp-slot"
                  aria-pressed={chosenSlot?.id === s.id}
                  disabled={!slotOpen(s)}
                  onClick={() => { setWhenMode("slot"); setSlot(s.id); setWhenCluster(null); setWhenOpen(false); }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </BottomDrawer>
          {placeFlow && (
            <PlaceFlow
              concept="shopping"
              initial={placeFlow === "pickup"
                ? (address.trim()
                    ? { destination: { label: area || address, area: area || null, address: address || null, lat: coords.lat ?? null, lng: coords.lng ?? null } }
                    : undefined)
                : (returnPlace.address.trim()
                    ? { destination: { label: returnPlace.area || returnPlace.address, area: returnPlace.area || null, address: returnPlace.address || null, lat: returnPlace.lat ?? null, lng: returnPlace.lng ?? null } }
                    : undefined)
              }
              labels={{
                destination: placeFlow === "pickup" ? "Pickup from?" : "Return to?",
                confirm: "Use this place",
                search: placeFlow === "pickup" ? "Pickup from?" : "Return to?",
              }}
              onDone={(r) => { void applyFromFlow(r.destination, placeFlow); }}
              onClose={() => setPlaceFlow(null)}
            />
          )}
          {tail}
        </>
      )}

      {step === "pay" && (
        <>
          <div>
            <button type="button" className="lp-back" onClick={prev}>Back to order</button>
            <h1 className="lp-title">Payment</h1>
          </div>
          <fieldset disabled={busy} className="grid grid-cols-2 gap-2">
            <legend className="sr-only">Payment method</legend>
            {METHODS.map(({ id, label, icon: Icon }) => (
              <label key={id} className={`select-card relative min-h-24 cursor-pointer items-center !px-1.5 justify-center gap-2 text-center ${method === id ? "is-on" : ""}`}>
                <input type="radio" name="laundry-payment-method" value={id} checked={method === id} onChange={() => setMethod(id)} className="sr-only peer" />
                <Icon className="select-card__icon h-6 w-6" aria-hidden />
                <span className="select-card__title text-sm text-ink">{label}</span>
              </label>
            ))}
          </fieldset>
          {method === "mobile_money" && (
            <section className="home-card space-y-4">
              <fieldset disabled={busy} className="min-w-0">
                <MobileNumberPicker purpose="payment" value={phone} onChange={setPhone} prominent autoSave />
              </fieldset>
            </section>
          )}
          {waiting && (
            <p role="status" className="rounded-xl bg-gold/10 p-4 text-sm">
              Approve the payment request on your phone. We&apos;re waiting for confirmation. You will not be charged again.
              {waiting.redirectUrl ? <> <a href={waiting.redirectUrl} target="_blank" rel="noopener noreferrer" className="font-bold underline">Open the payment page</a></> : null}
            </p>
          )}
          <div className="lp-hold"><ShieldCheck size={22} aria-hidden /><span>Held until your bags are back.</span></div>
          <section className="lp-card lp-sum" aria-labelledby="lp-your-order">
            <div className="ph-section-heading !mb-0"><h2 id="lp-your-order">Your order</h2><button type="button" className="text-[17px] font-semibold text-ink-500" onClick={() => go("packages")}>Edit</button></div>
            {quote ? (
              <>
                {quote.packageLines.map((l) => <Line key={l.packageId} label={`${l.name} × ${l.count}`} value={plain(l.lineUgx)} />)}
                {quote.lines.map((l) => <Line key={`${l.itemId}:${l.treatment}`} label={`${l.name ?? l.itemId}${l.treatment === "iron" ? " (iron)" : ""} × ${l.count}`} value={plain(l.lineUgx)} />)}
                {quote.rides.customerUgx > 0 ? <Line label="Pickup & return delivery" value={plain(quote.rides.customerUgx)} /> : null}
                {quote.customerFeeUgx > 0 ? <Line label="Peebee fee" value={plain(quote.customerFeeUgx)} /> : null}
                <div className="lp-line is-total"><span>Total</span><span>{ugx(quote.customerTotalUgx)}</span></div>
              </>
            ) : <Spinner label="Pricing your order" />}
          </section>
          <div className="lp-rows">
            <div className="lp-row"><span className="ph-icon-chip"><Calendar size={24} aria-hidden /></span>
              <span className="lp-row-text">
                <strong>{whenMode === "now" || !chosenSlot ? "As soon as possible" : chosenSlot.startsAt.toLocaleDateString("en-UG", { weekday: "short", day: "numeric", month: "short" })}</strong>
                {whenMode === "slot" && chosenSlot ? <small>{chosenSlot.label}</small> : null}
              </span>
            </div>
            <div className="lp-row"><span className="ph-icon-chip"><MapPin size={24} aria-hidden /></span><span className="lp-row-text"><strong>{address || "No address yet"}</strong><small>Pickup &amp; return delivery</small></span></div>
          </div>
          
          {tail}
        </>
      )}

      {sheetPkg && sheet ? (
        <PackageSheet pkg={sheetPkg} count={sheet.count} turnaroundDays={settings.turnaroundDays}
          onCount={(n) => setSheet({ id: sheetPkg.id, count: n })} onClose={() => setSheet(null)} />
      ) : null}
    </main>
  );
}

// -------------------------------------------------------------------- pieces

function Head({ back, title, sub, onBack }: { back: string; title: string; sub?: string; onBack: () => void }) {
  return (
    <div>
      <button type="button" className="lp-back" onClick={onBack}><ChevronLeft size={20} aria-hidden />{back}</button>
      <h1 className="lp-title">{title}</h1>
      {sub ? <p className="lp-sub">{sub}</p> : null}
    </div>
  );
}

function Stepper({ value, onChange, min = 0, max, small, unit }: { value: number; onChange: (n: number) => void; min?: number; max: number; small?: boolean; unit?: string }) {
  return (
    <div className={`lp-step ${small ? "is-small" : ""}`}>
      <button type="button" aria-label="Fewer" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}><Minus size={small ? 22 : 24} strokeWidth={3} aria-hidden /></button>
      <span aria-live="polite">{value}{unit ? ` ${unit}${value === 1 ? "" : "s"}` : ""}</span>
      <button type="button" aria-label="More" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Plus size={small ? 22 : 24} strokeWidth={3} aria-hidden /></button>
    </div>
  );
}

function PackageRow({ pkg, count, onOpen, onCount }: { pkg: LaundryPackage; count: number; onOpen: () => void; onCount: (n: number) => void }) {
  const on = count > 0;
  return (
    <div className={`lp-card ${on ? "lp-selected" : "overflow-hidden"}`}>
      {pkg.popular && on ? <span className="lp-badge"><Star size={14} strokeWidth={2.6} aria-hidden />Popular</span> : null}
      <button type="button" className="lp-row" onClick={onOpen} aria-label={`${pkg.name}, ${sizeLabel(pkg)}, UGX ${plain(pkg.priceUgx)}. See details`}>
        <span className="ph-icon-chip">{createElement(packageIcon(pkg), { size: 28, strokeWidth: 2, "aria-hidden": true })}</span>
        <span className="lp-row-text"><strong>{pkg.name}</strong><small>{sizeLabel(pkg)}</small></span>
        <span className="lp-amt">{plain(pkg.priceUgx)}</span>
      </button>
      {on ? <div className="px-3 pb-3"><Stepper value={count} max={pkg.maxCount} onChange={onCount} /></div> : null}
    </div>
  );
}

/** The bag and its policy, as a bottom sheet: what fits in the bag for one price, and what is charged separately. */
function PackageSheet({ pkg, count, turnaroundDays, onCount, onClose }: { pkg: LaundryPackage; count: number; turnaroundDays: number; onCount: (n: number) => void; onClose: () => void }) {
  const bag = isBag(pkg);
  // Keep the nav (which owns "Add to order") above the sheet, as the cart drawer does.
  useEffect(() => {
    document.documentElement.classList.add("peebee-laundry-sheet-open");
    return () => document.documentElement.classList.remove("peebee-laundry-sheet-open");
  }, []);
  return (
    <>
      <div className="lp-dim" onClick={onClose} aria-hidden />
      <div className="lp-sheet" role="dialog" aria-modal="true" aria-labelledby="lp-sheet-title">
        <div className="lp-sheet-handle" aria-hidden />
        <div className="lp-sheet-head">
          <span className="ph-icon-chip">{createElement(packageIcon(pkg), { size: 28, strokeWidth: 2, "aria-hidden": true })}</span>
          <div className="min-w-0"><h2 id="lp-sheet-title">{pkg.name}</h2><p className="lp-sub !mt-0.5">{sizeLabel(pkg)}</p></div>
          <button type="button" className="lp-sheet-x" aria-label="Close" onClick={onClose}><X size={22} strokeWidth={2.4} aria-hidden /></button>
        </div>
        {bag ? (
          <div className="lp-policy-steps">
            <div><ShoppingBag size={22} aria-hidden /><span>Pack your Peebee bag</span></div>
            <div><Bike size={22} aria-hidden /><span>A rider takes it to the laundry</span></div>
            <div><RotateCcw size={22} aria-hidden /><span>Back in {turnaroundDays} day{turnaroundDays === 1 ? "" : "s"}, in the same bag</span></div>
          </div>
        ) : null}
        {pkg.included?.length ? (
          <div>
            <h3 className="lp-policy-h">{bag ? "Fits in the bag" : "Included"}</h3>
            <div className="lp-included">{pkg.included.map((l) => <div key={l}><Check size={20} strokeWidth={2.6} aria-hidden />{l}</div>)}</div>
          </div>
        ) : null}
        {pkg.notAllowed?.length ? (
          <div>
            <h3 className="lp-policy-h">Not in the bag</h3>
            <div className="lp-included lp-policy-no">{pkg.notAllowed.map((l) => <div key={l}><Ban size={20} strokeWidth={2.4} aria-hidden />{l}</div>)}</div>
            
          </div>
        ) : null}
        <div className="lp-card lp-sum !gap-2 !shadow-none">
          <div className="lp-line"><span>{bag ? "Per bag, whatever fits" : "Price"}</span><span>{ugx(pkg.priceUgx)}</span></div>
        </div>
        {pkg.bagProductId ? (
          <Link href={`/product/${encodeURIComponent(pkg.bagProductId)}`} className="lp-row lp-rows">
            <span className="ph-icon-chip"><ShoppingBag size={22} aria-hidden /></span>
            <span className="lp-row-text"><strong>Need a bag?</strong><small>Buy it once, reuse it every wash{pkg.bagPriceUgx ? ` · ${ugx(pkg.bagPriceUgx)}` : ""}</small></span>
            <ChevronRight size={20} aria-hidden />
          </Link>
        ) : null}
        <Stepper value={count} min={1} max={pkg.maxCount} onChange={onCount} unit="bag" />
      </div>
    </>
  );
}

function ItemList({ items, tab, chip, onChip, counts, onCount }: {
  items: LaundryItem[]; tab: Treatment; chip: string; onChip: (c: string) => void; counts: Record<string, number>; onCount: (id: string, n: number) => void;
}) {
  const priced = items.filter((i) => (priceFor(i, tab) ?? 0) > 0);
  const chips = ITEM_CHIPS.filter((c) => priced.some((i) => c.categories.includes(i.category)));
  const shown = chip === "all" ? priced : priced.filter((i) => ITEM_CHIPS.find((c) => c.id === chip)?.categories.includes(i.category));
  return (
    <>
      {chips.length > 0 ? (
        <div className="lp-chips" role="group" aria-label="Category">
          <button type="button" className="lp-chip" aria-pressed={chip === "all"} onClick={() => onChip("all")}>All</button>
          {chips.map((c) => <button key={c.id} type="button" className="lp-chip" aria-pressed={chip === c.id} onClick={() => onChip(c.id)}>{c.label}</button>)}
        </div>
      ) : null}
      {shown.length === 0 ? <p className="ph-empty">Nothing here yet.</p> : (
        <div className="lp-rows">
          {shown.map((it) => {
            const n = counts[itemKey(it.id, tab)] ?? 0;
            const Icon = itemIcon(it);
            return (
              <div key={it.id}>
                <div className="lp-row">
                  <span className="ph-icon-chip"><Icon size={24} strokeWidth={2} aria-hidden /></span>
                  <span className="lp-row-text"><strong>{it.name}</strong></span>
                  <span className="lp-amt">{plain(priceFor(it, tab) ?? 0)}</span>
                  {n === 0 ? <button type="button" className="lp-plus" aria-label={`Add ${it.name}`} onClick={() => onCount(it.id, 1)}><Plus size={22} strokeWidth={2.6} aria-hidden /></button> : null}
                </div>
                {n > 0 ? <div className="px-3 pb-3"><Stepper small value={n} max={it.maxCount} onChange={(v) => onCount(it.id, v)} /></div> : null}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function Estimate({ label, amount, note }: { label: string; amount: number; note?: ReactNode }) {
  return (
    <section className="lp-card lp-hl lp-est" aria-label={label}>
      <div className="lp-est-label"><Calculator size={18} aria-hidden />{label}</div>
      <div className="lp-est-big"><small>UGX</small>{plain(amount)}</div>
      {note ? <div className="lp-note">{note}</div> : null}
    </section>
  );
}

function Choice({ icon, label, on, onClick, stack, disabled }: { icon: ReactNode; label: string; on: boolean; onClick: () => void; stack?: boolean; disabled?: boolean }) {
  return (
    <button type="button" className={`lp-tile w-full ${on ? "is-on" : ""}${stack ? " is-stack" : ""}`} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <span className="ph-icon-chip">{icon}</span><span className="lp-grow">{label}</span>{on ? <CircleCheck className="lp-tile-check" size={22} strokeWidth={2.4} aria-hidden /> : null}
    </button>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return <div className="lp-line"><span>{label}</span><span>{value}</span></div>;
}

