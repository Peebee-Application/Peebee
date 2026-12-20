"use client";

import { ApiError, detectMobileMoneyNetwork, isPracticeMode, isSandboxDemo, mobileMoneyNetworkLabel, safeHttpsUrl } from "@peebee/shared";
import {
  Ban, Bike, Calculator, Calendar, CalendarDays, Check, ChevronLeft, ChevronRight, Droplets, Flame, Info, Leaf, MapPin, Minus, Plus,
  Repeat, RotateCcw, ShieldCheck, Shirt, ShoppingBag, Smartphone, Star, Wallet, X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { laundryPaymentRoute, readLaundryMarker, startLaundryFunding, updateLaundryFunding, writeLaundryMarker, type LaundryBookingMarker, type LaundryFunding } from "../../lib/laundry-payment";
import {
  clearLaundryBookingDraft, markLaundryBuyReturn, readLaundryBookingDraft, saveLaundryBookingDraft, takeLaundryBagJustBought,
  type LaundryBookingDraft,
} from "../../lib/laundry-booking-draft";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { goUpFromModule } from "../../lib/nav-up";
import { buildDaySlots, dayKey, slotOpen as isWhenSlotOpen, slotWhenLabel, whenDays } from "../../lib/when-slots";
import { MobileNumberPicker } from "../MobileNumberPicker";
import { BottomDrawer } from "../BottomDrawer";
import { BookingSlotChoices } from "../places/BookingSlotChoices";
import { PlaceFlow } from "../PlaceFlow";
import { BookingLocationTimePrompt } from "../places/BookingLocationTimePrompt";
import { BookingPlaceField } from "../places/BookingPlaceField";
import { loadPlaces, type Place } from "../../lib/places";
import { defaultLaundryPlace, LaundryLocations, pickedFromSearch, type PickedPlace } from "./LaundryLocations";
import { Notice, Spinner, UnavailablePanel } from "../work/WorkUI";
import { newIdempotencyKey, workFailure, type WorkFailure } from "../work/work-utils";
import {
  ITEM_CHIPS, LAUNDRY_DEFAULTS, isBag, itemIcon, packageIcon, plain, priceFor, sizeLabel, ugx,
  type LaundryCatalog, type LaundryItem, type LaundryPackage, type Treatment,
} from "./laundry-data";
import { laundryPackagePhoto } from "./laundry-package-photo";

type Step = "packages" | "items" | "addons" | "pickup" | "pay";
const STEPS: Step[] = ["packages", "items", "addons", "pickup", "pay"];
const NEXT_LABEL: Record<Exclude<Step, "pay">, string> = { packages: "Next", items: "Next", addons: "Next", pickup: "Payment" };
type Method = "mobile_money" | "wallet";
const METHODS = [
  { id: "mobile_money", label: "Mobile Money", icon: Smartphone },
  { id: "wallet", label: "Wallet", icon: Wallet },
] as const;
type Quote = Awaited<ReturnType<typeof api.laundryQuote>>;
type BookingPayload = Parameters<typeof api.laundryOrder>[0];
const definitiveTopupError = (e: unknown) => e instanceof ApiError && e.status < 500 &&
  ["invalid_body", "topup_too_large", "cap_exceeded", "unsupported_network", "wallet_inactive", "personal_wallet_inactive"].includes(e.code ?? "");
const definitiveBookingError = (e: unknown) => e instanceof ApiError && e.status < 500 &&
  ["price_changed", "insufficient_wallet", "invalid_body", "invalid_schedule", "too_soon", "too_far", "location_required", "matching_unavailable", "pricing_unavailable"].includes(e.code ?? "");

function matchingQuote(value: unknown): value is Quote {
  if (!value || typeof value !== "object") return false;
  const q = value as Partial<Quote>;
  return Number.isSafeInteger(q.customerTotalUgx) && (q.customerTotalUgx ?? -1) >= 0 && Array.isArray(q.lines) && Array.isArray(q.packageLines) && !!q.rides;
}
const TOPUP_POLL_MS = 3000;
const TOPUP_GIVE_UP_MS = 3 * 60_000;
/** Slots that start sooner than this are hidden for today; the API enforces its own lead time too. */
const LEAD_MINUTES = 60;

const itemKey = (id: string, t: Treatment) => `${id}:${t}`;

/**
 * Laundry booking, one step at a time: bags, dry clean and ironing items, add-ons, pickup, payment.
 * The bottom nav owns every action: "Next: …" with the running total on each step, Back to the step
 * before, and Slide to pay on payment. Nothing here has its own primary button.
 */
export function LaundryBooking() {
  const { user, ready } = useAuth();
  if (!ready) return <main className="lp-body mx-auto max-w-lg"><Spinner label="Loading laundry" /></main>;
  const scope = user?.id ? `peebee.laundry.${isPracticeMode() ? "practice" : isSandboxDemo() ? "sandbox" : "live"}.${user.id}` : null;
  return <LaundryBookingFlow key={scope ?? "guest"} scope={scope} />;
}

function LaundryBookingFlow({ scope }: { scope: string | null }) {
  const router = useRouter();
  const fundingKey = scope ? `${scope}.funding` : null;
  const bookingKey = scope ? `${scope}.booking` : null;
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
  const [quoteFailure, setQuoteFailure] = useState<{ key: string; message: string } | null>(null);
  const [quoteRetry, setQuoteRetry] = useState(0);
  const [previousPrice, setPreviousPrice] = useState<{ key: string; amount: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [funding, setFunding] = useState<LaundryFunding | null>(null);
  const [bookingAttempt, setBookingAttempt] = useState<LaundryBookingMarker | null>(null);
  const [walletCash, setWalletCash] = useState<number | null>(null);
  const [paymentPage, setPaymentPage] = useState<string | null>(null);
  const [pollRun, setPollRun] = useState(0);
  const [pollPaused, setPollPaused] = useState(false);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const refreshCash = useCallback(async () => {
    const result = await api.getWallet();
    setWalletCash(result.balance);
    return result.balance;
  }, []);

  useEffect(() => {
    setFunding(null);
    setBookingAttempt(null);
    setPaymentPage(null);
    setWalletCash(null);
    if (!fundingKey || !bookingKey) return;
    try {
      setFunding(readLaundryMarker<LaundryFunding>(localStorage, fundingKey));
      const marker = readLaundryMarker<LaundryBookingMarker>(localStorage, bookingKey);
      setBookingAttempt(marker);
      if (marker) setStep("pay");
    } catch {
      setLocalError("Couldn't read your saved payment status. Check Wallet before trying again.");
    }
  }, [fundingKey, bookingKey]);

  useEffect(() => {
    if (step === "pay" && scope) void refreshCash().catch(() => {});
  }, [step, scope, refreshCash]);

  const pendingId = funding?.phase === "pending" ? funding.id : null;
  useEffect(() => {
    if (!pendingId || !fundingKey) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const began = Date.now();
    setPollPaused(false);
    async function check() {
      try {
        const res = await api.refreshTopup(pendingId!);
        if (!active) return;
        const current = readLaundryMarker<LaundryFunding>(localStorage, fundingKey!);
        if (!current || current.phase !== "pending" || current.id !== pendingId) {
          setFunding(current);
          return;
        }
        const updated = updateLaundryFunding(current, res.topup.status);
        if (updated !== current) {
          writeLaundryMarker(localStorage, fundingKey!, updated);
          setFunding(updated);
          if (!updated) setLocalError("Mobile Money confirmed this top-up failed. You can try again.");
          void refreshCash().catch(() => {});
          return;
        }
      } catch { /* Keep checking the same attempt, never start a replacement. */ }
      if (!active) return;
      if (Date.now() - began < TOPUP_GIVE_UP_MS) timer = setTimeout(check, TOPUP_POLL_MS);
      else setPollPaused(true);
    }
    void check();
    return () => { active = false; clearTimeout(timer); };
  }, [pendingId, fundingKey, pollRun, refreshCash]);

  function applyPlace(place: PickedPlace) {
    setAddress(place.address);
    setArea(place.area);
    setCoords({ lat: place.lat, lng: place.lng });
    setPickupLocationId(place.locationId);
  }

  // Catalogue, a restored draft (after buying a bag), or a bag chosen on the laundry page.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const draft = readLaundryBookingDraft(scope);
    api.laundryCatalog().then(async (res) => {
      setData(res);
      if (draft) {
        setStep(current => current === "pay" ? current : draft.step);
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
  }, [scope]);

  const draft: LaundryBookingDraft = {
    step, pkgCounts, itemCounts, hasBag, tab, chip, detergent, notes, frequency, whenMode, day, slot,
    address, area, coords, pickupLocationId, returnSame,
    returnAddress: returnPlace.address, returnArea: returnPlace.area, returnCoords: { lat: returnPlace.lat, lng: returnPlace.lng },
    returnLocationId: returnPlace.locationId,
  };
  useEffect(() => {
    if (!draftReady) return;
    saveLaundryBookingDraft(draft, scope);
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
      api.laundryQuote(quoteInput).then((q) => {
        if (live) { setQuoted({ key: quoteKey, quote: q }); setQuoteFailure(null); }
      }).catch((err) => {
        if (live) setQuoteFailure({ key: quoteKey, message: workFailure(err).message });
      });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [quoteInput, quoteKey, hasBasket, quoteRetry]);
  // A quote counts only for the basket it was made for.
  const quote = hasBasket && quoted?.key === quoteKey ? quoted.quote : null;
  const failedQuote = quoteFailure?.key === quoteKey ? quoteFailure.message : null;
  const quoteBusy = hasBasket && !quote && !failedQuote;
  const totalUgx = quote?.customerTotalUgx ?? null;
  function retryQuote() {
    setQuoteFailure(null);
    setQuoted(null);
    setQuoteRetry((n) => n + 1);
  }
  const retryQuoteNotice = failedQuote && (
    <div role="alert" className="home-card space-y-2 text-sm">
      <p>Couldn't price your laundry. Your basket and pickup details are still here.</p>
      <p className="text-ink-500">{failedQuote}</p>
      <button type="button" className="min-h-11 font-bold text-gold underline" onClick={retryQuote}>Retry quote</button>
    </div>
  );

  // Pickup days and slots from admin's settings.
  const days = useMemo(() => whenDays(new Date(), 5, 6), []);
  const slots = useMemo(
    () => buildDaySlots(day, settings.pickup),
    [day, settings.pickup.startHour, settings.pickup.endHour, settings.pickup.slotMinutes],
  );
  const slotOpen = (s: { startsAt: Date }) => isWhenSlotOpen(s, new Date(), LEAD_MINUTES);
  // A slot that has passed (or a day change) quietly unpicks itself. Also matches legacy "HH:mm" draft values.
  const chosenSlot = slots.find((s) => (s.id === slot || s.id === `${day}T${slot}`) && slotOpen(s)) ?? null;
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
  const go = (s: Step) => { if (inFlight.current || (bookingAttempt && s !== "pay")) return; setFailure(null); setLocalError(null); setStep(s); window.scrollTo({ top: 0 }); };
  const prev = () => {
    if (sheet) { setSheet(null); return; }
    const i = STEPS.indexOf(step);
    if (i <= 0) goUpFromModule(router, window.location.pathname);
    else go(STEPS[i - 1]);
  };
  useRegisterNavBack(true, prev);

  // ---------------------------------------------------------------- placing the order
  async function placeOrder() {
    if (!bookingKey || !fundingKey) return;
    const previous = readLaundryMarker<LaundryBookingMarker>(localStorage, bookingKey);
    const saved = readLaundryMarker<BookingPayload>(sessionStorage, bookingKey);
    if (previous && (!saved || saved.idempotencyKey !== previous.key)) {
      setLocalError("A booking is still being checked. Open My jobs or contact support before placing it again.");
      return;
    }
    if (!previous && (totalUgx == null || !pickupReady)) return;
    const amount = previous?.amount ?? totalUgx!;
    const payload: BookingPayload = previous && saved ? saved : {
      ...quoteInput,
      address: address.trim(), area: area.trim() || undefined, lat: coords.lat, lng: coords.lng,
      scheduledFor: whenMode === "slot" && chosenSlot ? chosenSlot.startsAt.toISOString() : undefined,
      frequency, detergent, notes: notes.trim() || undefined, expectedTotalUgx: amount,
      hasApprovedBag: bagCount > 0 && hasBag != null ? hasBag : undefined,
      idempotencyKey: newIdempotencyKey(),
      ...(!returnSame && returnPlace.address.trim().length >= 3 ? {
        returnAddress: returnPlace.address.trim(), returnArea: returnPlace.area.trim() || undefined,
        returnLat: returnPlace.lat, returnLng: returnPlace.lng,
      } : {}),
    };
    if (!previous) {
      writeLaundryMarker(sessionStorage, bookingKey, payload);
      const marker = { key: payload.idempotencyKey!, amount };
      writeLaundryMarker(localStorage, bookingKey, marker);
      setBookingAttempt(marker);
    }
    try {
      const res = await api.laundryOrder(payload);
      if (String(res.job.status) === "pending_payment") {
        setLocalError("Your booking is still being checked. Check it again without starting another payment.");
        return;
      }
      writeLaundryMarker<LaundryBookingMarker>(localStorage, bookingKey, null);
      writeLaundryMarker<BookingPayload>(sessionStorage, bookingKey, null);
      const currentFunding = readLaundryMarker<LaundryFunding>(localStorage, fundingKey);
      if (currentFunding?.phase === "credited") writeLaundryMarker<LaundryFunding>(localStorage, fundingKey, null);
      clearLaundryBookingDraft(scope);
      router.push(`/services/work/${encodeURIComponent(res.job.id)}`);
    } catch (err) {
      if (definitiveBookingError(err)) {
        writeLaundryMarker<LaundryBookingMarker>(localStorage, bookingKey, null);
        writeLaundryMarker<BookingPayload>(sessionStorage, bookingKey, null);
        setBookingAttempt(null);
        if (err instanceof ApiError && err.code === "price_changed") {
          setPreviousPrice({ key: quoteKey, amount });
          if (matchingQuote(err.details?.quote)) {
            setQuoteFailure(null);
            setQuoted({ key: quoteKey, quote: err.details.quote });
          } else retryQuote();
          void refreshCash().catch(() => {});
        } else {
          if (err instanceof ApiError && err.code === "insufficient_wallet") void refreshCash().catch(() => {});
          setFailure(workFailure(err));
        }
      } else {
        setLocalError("We couldn't confirm the booking. Check the same booking again; don't send another top-up.");
      }
    }
  }

  async function pay() {
    if (inFlight.current || !fundingKey || !bookingKey) return;
    setFailure(null);
    setLocalError(null);
    inFlight.current = true;
    setBusy(true);
    try {
      // Always reconcile the exact old booking before starting any new collection.
      const marker = readLaundryMarker<LaundryBookingMarker>(localStorage, bookingKey);
      const current = readLaundryMarker<LaundryFunding>(localStorage, fundingKey);
      const action = laundryPaymentRoute(marker, current, method === "mobile_money");
      if (action === "reconcile-booking") {
        await placeOrder();
        return;
      }
      if (totalUgx == null || !pickupReady) return;
      if (action === "wait") {
        setFunding(current);
        return;
      }
      if (action === "fund") {
        if (walletCash == null) return;
        const result = await startLaundryFunding(totalUgx, Math.max(0, totalUgx - walletCash), {
          read: () => readLaundryMarker<LaundryFunding>(localStorage, fundingKey),
          save: (value) => { writeLaundryMarker(localStorage, fundingKey, value); setFunding(value); },
          balance: refreshCash,
          start: (amount) => api.topUpWallet({ amount, msisdn: phone.trim() }),
          isRejected: definitiveTopupError,
        });
        if (result.funding) {
          setFunding(result.funding);
          setPaymentPage(result.redirectUrl ? safeHttpsUrl(result.redirectUrl) : null);
          return;
        }
      }
      if (await refreshCash() < totalUgx) {
        setLocalError("Your Wallet doesn't have enough for this total. Review the balance before adding more.");
        return;
      }
      await placeOrder();
    } catch (err) {
      setFailure(workFailure(err));
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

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
          tone: "gold", confirmation: !bookingAttempt,
          label: bookingAttempt ? "Check booking" : funding?.phase === "credited" ? "Book from Wallet" : "Pay",
          detail: bookingAttempt ? ugx(bookingAttempt.amount) : totalUgx == null ? undefined : ugx(totalUgx),
          sublabel: funding?.phase === "credited" || method === "wallet" ? "Wallet" : network ? mobileMoneyNetworkLabel(network) : undefined,
          disabled: !scope || (!bookingAttempt && (totalUgx == null || quoteBusy || !pickupReady ||
            funding?.phase === "pending" || funding?.phase === "unknown" || (method === "mobile_money" && !funding && (walletCash == null || (!network && walletCash < (totalUgx ?? 0)))))),
          onClick: pay,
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
  useRegisterNavPrimaryAction(step === "pickup" ? null : action);

  if (loadFailure) {
    return <main className="lp-body mx-auto max-w-lg"><UnavailablePanel title="Laundry unavailable" message={loadFailure.message} backHref="/services/laundry" /></main>;
  }
  if (!data) return <main className="lp-body mx-auto max-w-lg"><Spinner label="Loading laundry" /></main>;

  const tail = (
    <>
      <Notice text={localError ?? undefined} />
      <Notice failure={failure} />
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
                      saveLaundryBookingDraft(draft, scope);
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
          <div className="filter-bar lp-seg" role="group" aria-label="Service">
            <button type="button" aria-pressed={tab === "dry_clean"} onClick={() => { setTab("dry_clean"); setChip("all"); }}><Shirt size={20} aria-hidden />Dry clean</button>
            <button type="button" aria-pressed={tab === "iron"} onClick={() => { setTab("iron"); setChip("all"); }}><Flame size={20} aria-hidden />Ironing</button>
          </div>
          <ItemList items={items} tab={tab} chip={chip} onChip={setChip} counts={itemCounts}
            onCount={(id, n) => setItemCounts((c) => ({ ...c, [itemKey(id, tab)]: n }))} />
          <Estimate
            label={`Item subtotal · ${itemLines.reduce((s, l) => s + l.count, 0)} items (bags not included)`}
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
          {!placeFlow && !returnSheet ? (
            <BookingLocationTimePrompt title="Pickup and time" onClose={() => { setWhenOpen(false); prev(); }} onDone={() => go("pay")}
              doneLabel="Payment" disabled={!pickupReady || totalUgx == null}>
              <div className="space-y-3">
                <BookingPlaceField
                  label="Pick up from?"
                  onSearch={() => setPlaceFlow("pickup")}
                  whenLabel={pickupWhenLabel}
                  whenOpen={whenOpen}
                  whenControls="laundry-when"
                  onToggleWhen={() => setWhenOpen((o) => !o)}
                />
                {whenOpen ? (
                  <BookingSlotChoices
                    id="laundry-when"
                    days={days}
                    minLeadMinutes={LEAD_MINUTES}
                    nowSub="As soon as a rider can collect"
                    nowOpen={nowOpen}
                    slotConfig={settings.pickup}
                    chosen={whenMode === "slot" ? chosenSlot : null}
                    onNow={() => { setWhenMode("now"); setWhenOpen(false); }}
                    onPick={(s) => {
                      setWhenMode("slot");
                      setDay(dayKey(s.startsAt));
                      setSlot(s.id);
                      setWhenOpen(false);
                    }}
                  />
                ) : null}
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
              </section>
              {retryQuoteNotice}
            </BookingLocationTimePrompt>
          ) : null}
          <BottomDrawer isOpen={returnSheet && !placeFlow} onClose={() => setReturnSheet(false)} title="Return to">
            <BookingPlaceField label="Return to?" onSearch={() => setPlaceFlow("return")} />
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
                destination: placeFlow === "pickup" ? "Pick up from?" : "Return to?",
                confirm: "Use this place",
                search: placeFlow === "pickup" ? "Pick up from?" : "Return to?",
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
          <h1 className="page-title">Payment</h1>
          <fieldset disabled={busy || !!bookingAttempt || !!funding} className="grid grid-cols-2 gap-2">
            <legend className="sr-only">Payment method</legend>
            {METHODS.map(({ id, label, icon: Icon }) => (
              <label key={id} className={`select-card relative min-h-24 cursor-pointer items-center !px-1.5 justify-center gap-2 text-center ${method === id ? "is-on" : ""}`}>
                <input type="radio" name="laundry-payment-method" value={id} checked={method === id} onChange={() => setMethod(id)} className="sr-only peer" />
                <Icon className="select-card__icon h-6 w-6" aria-hidden />
                <span className="select-card__title text-sm text-ink">{label}</span>
              </label>
            ))}
          </fieldset>
          {method === "mobile_money" && !funding && !bookingAttempt && (
            <section className="home-card space-y-4">
              <fieldset disabled={busy} className="min-w-0">
                <MobileNumberPicker purpose="payment" value={phone} onChange={setPhone} prominent autoSave />
              </fieldset>
            </section>
          )}
          {funding?.phase === "pending" && (
            <section role="status" className="home-card space-y-2 text-sm">
              <p>{pollPaused ? "This top-up is still unconfirmed." : "Waiting for the original Mobile Money top-up. Approve the prompt on your phone if it is still open."} Do not send another payment.</p>
              {paymentPage ? <a href={paymentPage} target="_blank" rel="noopener noreferrer" className="font-bold underline">Open the original payment page</a> : null}
              {pollPaused ? <button type="button" className="min-h-11 font-bold text-gold underline" onClick={() => setPollRun(n => n + 1)}>Check payment status</button> : null}
            </section>
          )}
          {funding?.phase === "unknown" && (
            <section role="status" className="home-card space-y-2 text-sm">
              <p>We couldn't confirm whether Mobile Money received your top-up. Don't send it again. Check Wallet or ask support to confirm it first.</p>
              <Link href="/wallet" className="font-bold underline">Open Wallet</Link>
            </section>
          )}
          {funding?.phase === "credited" && (
            <p role="status" className="home-card text-sm">{ugx(funding.amount)} top-up confirmed. Continue from Wallet; no new Mobile Money request will be sent here.</p>
          )}
          {bookingAttempt && (
            <p role="status" className="home-card text-sm">Checking a booking already started. Use Check booking to resume the same request, or open <Link href="/services/work" className="underline">My jobs</Link>.</p>
          )}
          {walletCash != null ? (
            <p className="text-sm text-ink-500">Available in Wallet: {ugx(walletCash)}{totalUgx != null && walletCash < totalUgx ? ` · Short by ${ugx(totalUgx - walletCash)}` : ""}. {funding?.phase === "credited" && totalUgx != null && walletCash < totalUgx ? <Link href="/wallet" className="font-bold underline">Review Wallet</Link> : null}</p>
          ) : !bookingAttempt && (
            <button type="button" className="min-h-11 text-sm font-bold underline" onClick={() => void refreshCash().catch((err) => setLocalError(workFailure(err).message))}>Check Wallet balance</button>
          )}
          <div className="lp-hold"><ShieldCheck size={22} aria-hidden /><span>Held until your bags are back.</span></div>
          <section className="lp-card lp-sum" aria-labelledby="lp-your-order">
            <div className="ph-section-heading !mb-0"><h2 id="lp-your-order">Your order</h2><button type="button" className="text-[17px] font-semibold text-ink-500" disabled={busy || !!bookingAttempt} onClick={() => go("packages")}>Edit</button></div>
            {previousPrice?.key === quoteKey && (
              <p role="status" className="text-sm text-ink-500">The price changed from {ugx(previousPrice.amount)}{totalUgx != null ? ` to ${ugx(totalUgx)}` : ""}. Review and confirm the new total before booking.</p>
            )}
            {quote ? (
              <>
                {quote.packageLines.map((l) => <Line key={l.packageId} label={`${l.name} × ${l.count}`} value={plain(l.lineUgx)} />)}
                {quote.lines.map((l) => <Line key={`${l.itemId}:${l.treatment}`} label={`${l.name ?? l.itemId}${l.treatment === "iron" ? " (iron)" : ""} × ${l.count}`} value={plain(l.lineUgx)} />)}
                {quote.rides.customerUgx > 0 ? <Line label="Pickup & return delivery" value={plain(quote.rides.customerUgx)} /> : null}
                {quote.customerFeeUgx > 0 ? <Line label="Peebee fee" value={plain(quote.customerFeeUgx)} /> : null}
                <div className="lp-line is-total"><span>Total</span><span>{ugx(quote.customerTotalUgx)}</span></div>
              </>
            ) : failedQuote ? retryQuoteNotice : <Spinner label="Pricing your order" />}
          </section>
          <div className="lp-rows">
            <div className="lp-row"><span className="ph-icon-chip"><Calendar size={24} aria-hidden /></span>
              <span className="lp-row-text">
                <strong>{whenMode === "now" || !chosenSlot ? "As soon as possible" : chosenSlot.startsAt.toLocaleDateString("en-UG", { weekday: "short", day: "numeric", month: "short" })}</strong>
                {whenMode === "slot" && chosenSlot ? <small>{chosenSlot.label}</small> : null}
              </span>
            </div>
            <div className="lp-row"><span className="ph-icon-chip"><MapPin size={24} aria-hidden /></span><span className="lp-row-text"><strong>{address || "No address yet"}</strong><small>Pickup address</small></span><button type="button" disabled={busy || !!bookingAttempt} className="min-h-11 text-sm font-semibold underline" onClick={() => go("pickup")} aria-label="Edit pickup address">Edit</button></div>
            <div className="lp-row"><span className="ph-icon-chip"><MapPin size={24} aria-hidden /></span><span className="lp-row-text"><strong>{returnSame ? "Same as pickup" : (returnPlace.address || "No return address yet")}</strong><small>Return address</small></span><button type="button" disabled={busy || !!bookingAttempt} className="min-h-11 text-sm font-semibold underline" onClick={() => { setReturnSheet(true); go("pickup"); }} aria-label="Edit return address">Edit</button></div>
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

function Head({ title }: { back?: string; title: string; sub?: string; onBack?: () => void }) {
  return <h1 className="page-title">{title}</h1>;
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
  const photo = laundryPackagePhoto(pkg);
  return (
    <div className={`lp-card ${on ? "lp-selected" : "overflow-hidden"}`}>
      {pkg.popular && on ? <span className="lp-badge"><Star size={14} strokeWidth={2.6} aria-hidden />Popular</span> : null}
      <button type="button" className="lp-row" onClick={onOpen} aria-label={`${pkg.name}, ${sizeLabel(pkg)}, UGX ${plain(pkg.priceUgx)}. See details`}>
        {photo ? <img className="lp-pk-thumb" src={photo.src} alt={photo.alt} width={800} height={450} loading="lazy" decoding="async" /> : <span className="ph-icon-chip">{createElement(packageIcon(pkg), { size: 28, strokeWidth: 2, "aria-hidden": true })}</span>}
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
        <div className="filter-bar lp-chips" role="group" aria-label="Category">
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
      <span className="ph-icon-chip">{icon}</span><span className="lp-grow">{label}</span>
    </button>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return <div className="lp-line"><span>{label}</span><span>{value}</span></div>;
}

