"use client";

import {
  cleanNeedsUtilities,
  DEFAULT_CLEAN_UTILITY_FEES,
  DEFAULT_WORK_BOOST_CONFIG,
  type SavedLocation,
  type WorkBoostTier,
  type WorkMatchingMode,
  type WorkPublicSettings,
  type WorkService,
  type WorkServiceType,
} from "@peebee/shared";
import { Clock, Droplets, LocateFixed, MapPin, Minus, Plus, ShieldCheck, Sparkles, Trash2, Wallet, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { CLEAN_TILES, cleanMatchingNeedsPin, readBookPrefill } from "../../lib/clean-home";
import { schedulePresets } from "../../lib/hive-home";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { goUpFromModule } from "../../lib/nav-up";
import { BookingLocationTimePrompt } from "../places/BookingLocationTimePrompt";
import { BookingDateTimePicker } from "../places/BookingDateTimePicker";
import { PlaceFlow } from "../PlaceFlow";
import { BookingPlaceField, BookingPlaceSuggestions, BookingTimeChoices } from "../places/BookingPlaceField";
import type { Place } from "../../lib/places";
import { whenLabel } from "../../lib/ride-home";
import { WorkBoostCard } from "../fix/WorkBoostCard";
import { cardClass, Notice, primaryBtn, Spinner, UnavailablePanel, WorkPage } from "./WorkUI";
import { WorkTopUp } from "./WorkTopUp";
import {
  formatUgx,
  hoursLabel,
  newIdempotencyKey,
  toLocalInput,
  WORK_TYPES,
  workFailure,
  type WorkFailure,
} from "./work-utils";

const fieldClass = "w-full rounded-2xl border border-[var(--border-faint)] px-4 py-3 text-sm text-ink placeholder:text-ink-500";

const MATCHING_COPY: Record<WorkMatchingMode, { title: string; body: string }> = {
  broadcast: { title: "First to accept", body: "Nearby providers are notified and the first one to accept gets the job." },
  customer_picks: { title: "I'll choose", body: "Providers send you offers and you pick the one you like." },
  admin_assigns: { title: "Peebee assigns", body: "Our team picks a provider for you." },
};

type Catalog = { services: WorkService[]; settings: WorkPublicSettings };
type LoadState = { kind: "loading" } | { kind: "ready"; data: Catalog } | { kind: "error"; failure: WorkFailure };

/** Choices carried over from the Hive home sheet (?matching=…&when=later). */
function hivePrefill(): { matching?: WorkMatchingMode; later: boolean; at?: string } {
  if (typeof window === "undefined") return { later: false };
  const q = new URLSearchParams(window.location.search);
  const m = q.get("matching");
  return { matching: m === "broadcast" || m === "customer_picks" || m === "admin_assigns" ? m : undefined, later: q.get("when") === "later", at: /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(q.get("at") ?? "") ? (q.get("at") as string) : undefined };
}

export function WorkBooking({ type }: { type: WorkServiceType }) {
  const meta = WORK_TYPES[type];
  const router = useRouter();
  // Inside a Hive flow the nav's Home button becomes Back to the Hive map.
  const backHref = type === "clean" ? "/services/clean" : "/services";
  useRegisterNavBack(true, () => goUpFromModule(router, window.location.pathname));
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  const load = useCallback(() => {
    setState({ kind: "loading" });
    api
      .workCatalog(type)
      .then((data) => setState({ kind: "ready", data }))
      .catch((err) => setState({ kind: "error", failure: workFailure(err) }));
  }, [type]);

  useEffect(load, [load]);

  let body;
  if (state.kind === "loading") {
    body = <Spinner label="Loading services" />;
  } else if (state.kind === "error") {
    body = state.failure.disabled || state.failure.upgradePending ? (
      <UnavailablePanel title={`${meta.title} isn't available yet`} message={state.failure.upgradePending ? state.failure.message : "This service isn't open right now. Please check back soon."} />
    ) : (
      <div className="space-y-3">
        <Notice failure={state.failure} />
        <button type="button" onClick={load} className={primaryBtn}>
          Try again
        </button>
      </div>
    );
  } else if (!state.data.settings.enabled || !state.data.settings.serviceTypes.includes(type)) {
    body = <UnavailablePanel title={`${meta.title} isn't available yet`} message="We're not taking bookings for this service just yet. Please check back soon." />;
  } else if (state.data.services.length === 0) {
    body = <UnavailablePanel title="No services listed yet" message={`There are no ${meta.title.toLowerCase()} services to book right now. Please check back soon.`} />;
  } else {
    body = <BookingForm type={type} services={state.data.services} settings={state.data.settings} />;
  }

  return (
    <WorkPage eyebrow={meta.eyebrow} title={meta.title} backHref={backHref} backLabel={type === "clean" ? "Back to Clean" : "Back to Services"}>
      {body}
      <Link href="/services/work" className="flex min-h-[44px] items-center justify-center text-sm font-semibold text-gold underline">
        My jobs
      </Link>
    </WorkPage>
  );
}

function BookingForm({ type, services, settings }: { type: WorkServiceType; services: WorkService[]; settings: WorkPublicSettings }) {
  const router = useRouter();
  const clean = type === "clean";
  const [locationPromptOpen, setLocationPromptOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [step, setStep] = useState<"service" | "details" | "review">("service");
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const categories = useMemo(() => {
    const map = new Map<string, WorkService[]>();
    for (const s of services) map.set(s.category, [...(map.get(s.category) ?? []), s]);
    return [...map.entries()];
  }, [services]);

  const [serviceId, setServiceId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [details, setDetails] = useState("");
  const [waterSource, setWaterSource] = useState<"customer" | "provider">("customer");
  const [powerSource, setPowerSource] = useState<"customer" | "provider">("customer");
  const [wasteHandling, setWasteHandling] = useState<"bag_leave" | "haul_away">("bag_leave");
  const [boostTier, setBoostTier] = useState<WorkBoostTier>("none");
  const [urgentBonusUgx, setUrgentBonusUgx] = useState(0);
  // Place and category chosen on the Clean home arrive in the URL; the rest of the form is unchanged.
  const homePick = useMemo(() => (typeof window === "undefined" ? {} : readBookPrefill(window.location.search)), []);
  const [address, setAddress] = useState(homePick.address ?? "");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(homePick.coords ?? null);
  const [area, setArea] = useState<string | undefined>(homePick.area);
  const [onlyCategory, setOnlyCategory] = useState<string | null>(homePick.category && categories.some(([c]) => c === homePick.category) ? homePick.category : null);
  const [locStatus, setLocStatus] = useState<"idle" | "locating" | "denied">("idle");
  const [saved, setSaved] = useState<SavedLocation[]>([]);
  const prefill = useMemo(hivePrefill, []);
  const [when, setWhen] = useState<"asap" | "later">(prefill.later ? "later" : "asap");
  const [whenValue, setWhenValue] = useState(prefill.later ? prefill.at ?? "" : "");
  const [matching, setMatching] = useState<WorkMatchingMode>(prefill.matching && settings.matchingModes.includes(prefill.matching) ? prefill.matching : settings.defaultMatching);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<WorkFailure | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const keyRef = useRef<{ sig: string; key: string } | null>(null);
  const [topUp, setTopUp] = useState<{ needed: number; nonce: number } | null>(null);
  const nonce = useRef(0);

  const activeCategory = onlyCategory ?? categories[0]?.[0];
  const visibleCategories = categories.filter(([category]) => clean ? category === activeCategory : !onlyCategory || category === onlyCategory);

  const service = services.find((s) => s.id === serviceId) ?? null;
  const isQuote = service?.pricingMode === "quote";
  const canChooseQuantity = !!service && !isQuote && service.maxQuantity > service.minQuantity;
  const effectiveQuantity = !service ? 1 : isQuote ? 1 : Math.min(service.maxQuantity, Math.max(service.minQuantity, quantity));
  const modes = settings.matchingModes;
  const chooseMatching = modes.length > 1;
  const effectiveMatching: WorkMatchingMode = chooseMatching && modes.includes(matching) ? matching : settings.defaultMatching;
  const cleanNeedsPin = clean && cleanMatchingNeedsPin(effectiveMatching, coords);

  const utilNeeds = useMemo(
    () => (type === "clean" && service ? cleanNeedsUtilities(service.category, service.id) : { water: false, power: false, waste: false }),
    [type, service],
  );
  const waterFeeUgx = settings.cleanWaterFeeUgx ?? DEFAULT_CLEAN_UTILITY_FEES.waterFeeUgx;
  const powerFeeUgx = settings.cleanPowerFeeUgx ?? DEFAULT_CLEAN_UTILITY_FEES.powerFeeUgx;
  const haulAwayFeeUgx = settings.cleanHaulAwayFeeUgx ?? DEFAULT_CLEAN_UTILITY_FEES.haulAwayFeeUgx;

  const utilityExtraUgx =
    (utilNeeds.water && waterSource === "provider" ? waterFeeUgx : 0) +
    (utilNeeds.power && powerSource === "provider" ? powerFeeUgx : 0) +
    (utilNeeds.waste && wasteHandling === "haul_away" ? haulAwayFeeUgx : 0);

  const boostCfg = settings.boost ?? DEFAULT_WORK_BOOST_CONFIG;
  const boostFeeUgx =
    !boostCfg.enabled || boostTier === "none"
      ? 0
      : boostTier === "wide_invite"
        ? boostCfg.wideInviteFeeUgx
        : boostCfg.priorityFeeUgx;
  const effectiveBonusUgx = boostCfg.enabled ? urgentBonusUgx : 0;

  useEffect(() => {
    api
      .getLocations()
      .then((r) => setSaved(r.locations))
      .catch(() => {});
  }, []);

  function pickService(s: WorkService) {
    if (clean) setLocationPromptOpen(true);
    if (s.id === serviceId) return;
    setServiceId(s.id);
    setQuantity(s.minQuantity);
    setWaterSource("customer");
    setPowerSource("customer");
    setWasteHandling("bag_leave");
    setFailure(null);
    setLocalError(null);
  }

  function shareMyLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocStatus("denied");
      return;
    }
    setLocStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocStatus("idle");
        setAddress((a) => (a.trim().length >= 3 ? a : "Current location"));
      },
      () => setLocStatus("denied"),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  function pickSaved(l: SavedLocation) {
    setAddress(l.address || l.area || l.label);
    setArea(l.area ?? undefined);
    setCoords(l.lat != null && l.lng != null ? { lat: l.lat, lng: l.lng } : null);
  }

  const selectedPlace: Place | null = address ? { label: area || address, address, area: area ?? null, lat: coords?.lat ?? null, lng: coords?.lng ?? null } : null;

  function applyPlace(place: Place) {
    setAddress((place.address || place.area || place.label).slice(0, 200));
    setArea(place.area ?? undefined);
    setCoords(place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : null);
    setLocalError(null);
    setManualOpen(false);
  }

  const presets = schedulePresets(settings);
  const minLead = settings.minLeadMinutes;
  const minWhen = toLocalInput(new Date(Date.now() + (minLead + 1) * 60_000));
  const maxWhen = toLocalInput(new Date(Date.now() + settings.maxAdvanceDays * 86_400_000));

  const basePayUgx = !service ? 0 : isQuote ? service.calloutFeeUgx : service.unitPriceUgx * effectiveQuantity;
  const totalUpfrontUgx = basePayUgx + (isQuote ? 0 : utilityExtraUgx) + effectiveBonusUgx + boostFeeUgx;
  const payAmount = !service ? undefined : formatUgx(totalUpfrontUgx);
  const payLabel = !payAmount ? "" : isQuote ? `Book and hold ${payAmount}` : `Book and pay ${payAmount}`;
  useEffect(() => {
    if (step !== "service") stepHeading.current?.focus();
  }, [step]);

  function go(next: typeof step) {
    setLocalError(null);
    setStep(next);
    window.scrollTo(0, 0);
  }

  useRegisterNavBack(clean && step !== "service" && !busy, () => go(step === "review" ? "details" : "service"), 1);
  useRegisterNavPrimaryAction(
    clean && step !== "review"
      ? {
          label: step === "service" ? "Location and time" : "Review booking",
          sublabel: step === "service" ? service?.name : undefined,
          detail: step === "details" ? payAmount : undefined,
          disabled: !service || (step === "details" && cleanNeedsPin),
          onClick: () => {
            if (step === "service") { setLocationPromptOpen(true); return; }
            const error = validateDetails();
            if (error) return setLocalError(error);
            go("review");
          },
        }
      : service
        ? { tone: "gold", confirmation: true, label: busy ? "Booking…" : "Pay", confirmationLabel: isQuote ? "Slide to hold" : "Slide to pay", detail: payAmount, sublabel: clean ? "Wallet" : "Held until done", icon: Wallet, busy, disabled: busy || cleanNeedsPin, onClick: attempt }
        : { tone: "step", label: "Choose service", sublabel: "Pick one above", disabled: true, onClick: () => {} },
  );

  function validateDetails(checkMatching = true) {
    if (address.trim().length < 3) return "Tell us where the job is. Enter an address or pick a saved place.";
    if (checkMatching && cleanNeedsPin) return "First to accept needs a confirmed map pin for the cleaning address.";
    if (checkMatching && !clean && effectiveMatching === "broadcast" && !coords) return "Share your location so nearby providers can be found. Tap “Use my location” or pick a saved place that has a map pin.";
    if (when === "later") {
      const date = new Date(whenValue);
      if (Number.isNaN(date.getTime())) return "Choose the date and time you want the job done.";
      const ahead = (date.getTime() - Date.now()) / 60_000;
      if (ahead < minLead) return `Please book at least ${minLead} minutes ahead.`;
      if (ahead > settings.maxAdvanceDays * 1440) return `You can book up to ${settings.maxAdvanceDays} days ahead.`;
    }
    return null;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!clean) void attempt();
  }

  // A top-up retries the same booking with the same idempotency key.
  async function attempt() {
    if (busy || !service) return;
    setFailure(null);
    const error = validateDetails();
    setLocalError(error);
    if (error) return;
    const addr = address.trim();
    const scheduledFor = when === "later" ? new Date(whenValue).toISOString() : undefined;

    const payload = {
      serviceId: service.id,
      quantity: effectiveQuantity,
      details: details.trim(),
      address: addr,
      area,
      lat: coords?.lat,
      lng: coords?.lng,
      scheduledFor,
      matchingMode: chooseMatching ? effectiveMatching : undefined,
      ...(utilNeeds.water ? { waterSource } : {}),
      ...(utilNeeds.power ? { powerSource } : {}),
      ...(utilNeeds.waste ? { wasteHandling } : {}),
      ...(boostTier !== "none" ? { boostTier } : {}),
      ...(effectiveBonusUgx > 0 ? { urgentBonusUgx: effectiveBonusUgx } : {}),
    };
    // The same key for the same booking, so a retry or double tap never charges twice.
    // Changing anything about the booking is a new booking, so it gets a new key.
    const sig = JSON.stringify(payload);
    if (!keyRef.current || keyRef.current.sig !== sig) keyRef.current = { sig, key: newIdempotencyKey() };

    setBusy(true);
    try {
      const res = await api.workBook({ ...payload, idempotencyKey: keyRef.current.key });
      setTopUp(null);
      router.push(`/services/work/${encodeURIComponent(res.job.id)}`);
    } catch (err) {
      const f = workFailure(err);
      setFailure(f);
      if (f.topUp) {
        nonce.current += 1;
        setTopUp(totalUpfrontUgx > 0 ? { needed: totalUpfrontUgx, nonce: nonce.current } : null);
      } else setTopUp(null);
      setBusy(false);
    }
  }

  const matchingFields = (
    <section className={`${cardClass} space-y-2`} aria-labelledby="match-heading">
      <h2 id="match-heading" className="text-xs font-bold uppercase tracking-wider">
        {clean ? "Find a cleaner" : "5. How should we find a provider?"}
      </h2>
      {chooseMatching ? (
        <div className="space-y-2" role="group" aria-label="How to find a provider">
          {modes.map((m) => (
            <button key={m} type="button" aria-pressed={effectiveMatching === m}
              aria-describedby={clean && m === "broadcast" && cleanNeedsPin ? "clean-pin-required" : undefined}
              onClick={() => { setMatching(m); if (clean) setLocalError(null); }} className="select-card text-left">
              <span className="select-card__title text-sm text-ink">{MATCHING_COPY[m].title}</span>
              <span className="block text-xs leading-snug text-ink-500">{MATCHING_COPY[m].body}</span>
            </button>
          ))}
        </div>
      ) : <p className="text-sm font-semibold">{MATCHING_COPY[effectiveMatching].title}</p>}
      {clean && effectiveMatching === "broadcast" && !cleanNeedsPin && <p className="text-sm text-ink-500">Map pin confirmed.</p>}
      {cleanNeedsPin && (
        <div className="space-y-1 text-sm text-ink-500">
          <p id="clean-pin-required" role="status">First to accept needs a confirmed map pin for the cleaning address.{modes.includes("customer_picks") ? " Or select I’ll choose to continue with a typed address." : ""}</p>
          <button type="button" className="min-h-11 font-semibold text-gold underline" onClick={() => setPlaceOpen(true)}>Choose a pinned place</button>
        </div>
      )}
    </section>
  );

  const addressFields = (
    <section id="work-address-panel" className={`${cardClass} space-y-3`} aria-labelledby="addr-heading">
      <h2 id="addr-heading" className="text-xs font-bold uppercase tracking-wider">
        {clean ? "Address" : "3. Where?"}
      </h2>
      {!clean && saved.length > 0 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Saved places">
          {saved.map((l) => {
            const active = address === (l.address || l.area || l.label);
            return (
              <button
                key={l.id}
                type="button"
                aria-pressed={active}
                onClick={() => pickSaved(l)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                  active ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                }`}
              >
                <MapPin className="h-3.5 w-3.5" aria-hidden />
                {l.label}
              </button>
            );
          })}
        </div>
      ) : null}
      <div>
        <label htmlFor="work-address" className="mb-1 block text-xs text-ink-500">
          Address
        </label>
        <input
          id="work-address"
          type="text"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setArea(undefined);
            if (clean) setCoords(null);
          }}
          maxLength={200}
          autoComplete="street-address"
          placeholder="Street, building or landmark"
          className={`${fieldClass} min-h-[48px]`}
        />
      </div>
      <button
        type="button"
        onClick={shareMyLocation}
        disabled={locStatus === "locating"}
        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-sm font-semibold disabled:opacity-60"
      >
        <LocateFixed className="h-4 w-4 text-gold" aria-hidden />
        {locStatus === "locating" ? "Finding you..." : coords ? "Location shared. Tap to update" : "Use my location"}
      </button>
      {locStatus === "denied" ? <p className="text-xs text-ink-500" role="status">We couldn&apos;t get your location. Check your browser permission and try again.</p> : null}
      {effectiveMatching === "broadcast" && !coords ? <p className="text-xs text-ink-500">Sharing your location lets us notify providers near you.</p> : null}
    </section>
  );

  return (
    <form onSubmit={submit} className={clean ? "clean-work space-y-6" : "space-y-5"} noValidate>
      <section aria-labelledby="svc-heading" className="space-y-3" hidden={clean && step !== "service"}>
        <h2 id="svc-heading" className="text-xs font-bold uppercase tracking-wider">
          {clean ? "Choose a service" : "1. What do you need?"}
        </h2>
        {clean && categories.length > 1 ? (
          <div className="filter-bar" role="group" aria-label="Cleaning category">
            {categories.map(([category]) => (
              <button key={category} type="button" aria-pressed={category === activeCategory} onClick={() => {
                if (category === activeCategory) return;
                setOnlyCategory(category);
                setServiceId(null);
              }}>
                {CLEAN_TILES.find(({ id }) => id === category)?.label ?? category}
              </button>
            ))}
          </div>
        ) : null}
        {visibleCategories.map(([category, list]) => (
          <div key={category} className={clean ? "ph-list-rows clean-service-list" : `${cardClass} space-y-2`}>
            {clean ? null : <h3 className="text-sm font-bold">{category}</h3>}
            <div className={clean ? "divide-y divide-[var(--border-faint)]" : "space-y-2"} role="group" aria-label={category}>
              {list.map((s) => {
                const active = s.id === serviceId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => pickService(s)}
                    className={clean ? "clean-service-row" : "select-card !flex-row items-center justify-between gap-3 text-left"}
                  >
                    {clean ? <span className="ph-icon-chip"><Sparkles className="h-5 w-5" aria-hidden /></span> : null}
                    <span className="min-w-0 flex-1">
                      <span className="select-card__title text-sm text-ink">{s.name}</span>
                      {s.description ? <span className="line-clamp-2 block text-xs leading-snug text-ink-500">{s.description}</span> : null}
                    </span>
                    <span className="shrink-0 text-right text-xs font-bold text-gold">
                      {s.pricingMode === "fixed" ? (
                        <>
                          {formatUgx(s.unitPriceUgx)}
                          <span className="block font-normal text-ink-500">per {s.unitLabel || "job"}</span>
                        </>
                      ) : (
                        <>
                          Quote
                          <span className="block font-normal text-ink-500">{s.calloutFeeUgx > 0 ? `${formatUgx(s.calloutFeeUgx)} call-out` : "no call-out fee"}</span>
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {!clean && onlyCategory ? (
          <button type="button" onClick={() => setOnlyCategory(null)} className="flex min-h-[44px] w-full items-center justify-center text-sm font-semibold text-gold underline">
            See all services
          </button>
        ) : null}
      </section>

      {service ? (
        <>
          <div className="space-y-5" hidden={clean && step !== "details"}>
            {clean ? (
              <>
                <h2 ref={step === "details" ? stepHeading : null} tabIndex={-1} className="ph-section-title">Cleaning details</h2>
                <button type="button" className={`${cardClass} flex w-full items-center justify-between gap-3 text-left`} onClick={() => go("service")}>
                  <strong>{service.name}</strong><span className="text-sm text-ink-500">Change</span>
                </button>
              </>
            ) : null}
            {canChooseQuantity ? (
              <section className={`${cardClass} space-y-2`} aria-labelledby="qty-heading">
                <h2 id="qty-heading" className="text-xs font-bold uppercase tracking-wider">
                  How many {service.unitLabel ? `(${service.unitLabel})` : ""}?
                </h2>
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    disabled={effectiveQuantity <= service.minQuantity}
                    onClick={() => setQuantity(effectiveQuantity - 1)}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] disabled:opacity-40"
                  >
                    <Minus className="h-5 w-5" aria-hidden />
                  </button>
                  <output aria-live="polite" className="text-2xl font-bold">
                    {effectiveQuantity}
                  </output>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    disabled={effectiveQuantity >= service.maxQuantity}
                    onClick={() => setQuantity(effectiveQuantity + 1)}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] disabled:opacity-40"
                  >
                    <Plus className="h-5 w-5" aria-hidden />
                  </button>
                </div>
                <p className="text-center text-xs text-ink-500">
                  {service.minQuantity} to {service.maxQuantity}
                </p>
              </section>
            ) : null}

            {utilNeeds.water || utilNeeds.power || utilNeeds.waste ? (
              <section className={`${cardClass} space-y-3`} aria-label="Site utilities and waste">
                <h2 className="text-xs font-bold uppercase tracking-wider">Site readiness</h2>
                {utilNeeds.water ? (
                  <div className="space-y-1.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                      <Droplets className="h-3.5 w-3.5 text-gold" aria-hidden /> Water on site (NWSC / tank)
                    </p>
                    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Site water">
                      <button
                        type="button"
                        aria-pressed={waterSource === "customer"}
                        onClick={() => setWaterSource("customer")}
                        className={`min-h-[44px] rounded-2xl border px-3 py-2 text-left text-xs font-semibold ${
                          waterSource === "customer" ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                        }`}
                      >
                        Tap water on site
                        <span className="block font-normal text-ink-500">Included</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={waterSource === "provider"}
                        onClick={() => setWaterSource("provider")}
                        className={`min-h-[44px] rounded-2xl border px-3 py-2 text-left text-xs font-semibold ${
                          waterSource === "provider" ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                        }`}
                      >
                        Bring water
                        <span className="block font-normal text-ink-500">{isQuote ? "Included in quote" : `+${formatUgx(waterFeeUgx)}`}</span>
                      </button>
                    </div>
                  </div>
                ) : null}

                {utilNeeds.power ? (
                  <div className="space-y-1.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                      <Zap className="h-3.5 w-3.5 text-gold" aria-hidden /> Electricity on site (UMEME / Yaka)
                    </p>
                    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Site electricity">
                      <button
                        type="button"
                        aria-pressed={powerSource === "customer"}
                        onClick={() => setPowerSource("customer")}
                        className={`min-h-[44px] rounded-2xl border px-3 py-2 text-left text-xs font-semibold ${
                          powerSource === "customer" ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                        }`}
                      >
                        Power on site
                        <span className="block font-normal text-ink-500">Included</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={powerSource === "provider"}
                        onClick={() => setPowerSource("provider")}
                        className={`min-h-[44px] rounded-2xl border px-3 py-2 text-left text-xs font-semibold ${
                          powerSource === "provider" ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                        }`}
                      >
                        Bring power / gen
                        <span className="block font-normal text-ink-500">{isQuote ? "Included in quote" : `+${formatUgx(powerFeeUgx)}`}</span>
                      </button>
                    </div>
                  </div>
                ) : null}

                {utilNeeds.waste ? (
                  <div className="space-y-1.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                      <Trash2 className="h-3.5 w-3.5 text-gold" aria-hidden /> Grass clippings & debris
                    </p>
                    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Waste handling">
                      <button
                        type="button"
                        aria-pressed={wasteHandling === "bag_leave"}
                        onClick={() => setWasteHandling("bag_leave")}
                        className={`min-h-[44px] rounded-2xl border px-3 py-2 text-left text-xs font-semibold ${
                          wasteHandling === "bag_leave" ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                        }`}
                      >
                        Bag & leave at gate
                        <span className="block font-normal text-ink-500">Included</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={wasteHandling === "haul_away"}
                        onClick={() => setWasteHandling("haul_away")}
                        className={`min-h-[44px] rounded-2xl border px-3 py-2 text-left text-xs font-semibold ${
                          wasteHandling === "haul_away" ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                        }`}
                      >
                        Haul away off-site
                        <span className="block font-normal text-ink-500">{isQuote ? "Included in quote" : `+${formatUgx(haulAwayFeeUgx)}`}</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}

            <section className={`${cardClass} space-y-2`}>
              <label htmlFor="work-details" className="text-xs font-bold uppercase tracking-wider">
                2. Details {isQuote ? "(what needs doing?)" : "(optional)"}
              </label>
              <textarea
                id="work-details"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                maxLength={1000}
                rows={3}
                placeholder={type === "fix" ? "Describe the problem so the provider can prepare" : "Gate instructions, surface material, pet warning, or specific stains"}
                className={fieldClass}
              />
            </section>

            {clean ? (
              <button type="button" className={`${cardClass} flex w-full items-center justify-between gap-3 text-left`}
                onClick={() => setLocationPromptOpen(true)}>
                <span><strong className="block">{selectedPlace?.label || "Location and time"}</strong><small>{when === "later" ? whenLabel(whenValue) : "Now"}</small></span>
                <span className="text-sm text-ink-500">Change</span>
              </button>
            ) : addressFields}

            <section id="work-when-panel" className={`${cardClass} space-y-3`} hidden={clean} aria-labelledby="when-heading">
              <h2 id="when-heading" className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                <Clock className="h-4 w-4 text-gold" aria-hidden /> {clean ? "Schedule" : "4. When?"}
              </h2>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="When">
                {(
                  [
                    ["asap", "As soon as possible"],
                    ["later", "Pick a time"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={when === id}
                    onClick={() => setWhen(id)}
                    className={`min-h-[48px] rounded-2xl border px-2 text-sm font-semibold ${
                      when === id ? "border-gold bg-gold/15 text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {when === "later" ? (
                <div className="space-y-3">
                  {presets.length > 0 ? (
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Quick times">
                      {presets.map((p) => (
                        <button key={p.id} type="button" aria-pressed={whenValue === p.at} onClick={() => setWhenValue(p.at)} className={`ride-chip booking-time-pill ${whenValue === p.at ? "is-on" : ""}`}>
                          {p.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <BookingDateTimePicker value={whenValue || null} min={minWhen} max={maxWhen} onChange={setWhenValue} />
                  <div>
                  <p className="mt-1 text-xs text-ink-500">
                    At least {hoursLabelMinutes(minLead)} ahead, and up to {settings.maxAdvanceDays} days in advance.
                  </p>
                  </div>
                </div>
              ) : null}
            </section>

            {clean && (chooseMatching || effectiveMatching === "broadcast") ? matchingFields : null}
            {clean && step === "details" ? <Notice text={localError ?? undefined} /> : null}
          </div>
          <div className="space-y-5" hidden={clean && step !== "review"}>
            {clean ? (
              <>
                <h2 ref={step === "review" ? stepHeading : null} tabIndex={-1} className="ph-section-title">Review booking</h2>
                <dl className={`${cardClass} divide-y divide-[var(--border-faint)] text-sm`}>
                  <div className="flex justify-between gap-3 pb-3"><dt>Service</dt><dd className="text-right font-semibold">{service.name}</dd></div>
                  <div className="flex justify-between gap-3 py-3"><dt>Address</dt><dd className="text-right font-semibold">{address}</dd></div>
                  <div className="flex justify-between gap-3 py-3"><dt>When</dt><dd className="text-right font-semibold">{when === "later" && whenValue ? new Date(whenValue).toLocaleString("en-UG") : "As soon as possible"}</dd></div>
                  <div className="flex items-center justify-between gap-3 pt-3"><dt>Find a cleaner</dt><dd className="text-right font-semibold">
                    {MATCHING_COPY[effectiveMatching].title}
                    <button type="button" className="ml-2 min-h-11 text-gold underline" onClick={() => go("details")}>Change</button>
                  </dd></div>
                </dl>
              </>
            ) : null}
            {!clean && chooseMatching ? matchingFields : null}

            <WorkBoostCard
              config={settings.boost}
              boostTier={boostTier}
              onBoostTier={setBoostTier}
              urgentBonusUgx={urgentBonusUgx}
              onUrgentBonus={setUrgentBonusUgx}
              compact
            />

            <PriceSummary
              service={service}
              quantity={effectiveQuantity}
              settings={settings}
              utilityExtraUgx={isQuote ? 0 : utilityExtraUgx}
              urgentBonusUgx={effectiveBonusUgx}
              boostFeeUgx={boostFeeUgx}
            />

            {clean ? (
              <section className={`${cardClass} flex items-center gap-3`} aria-label="Payment method">
                <span className="ph-icon-chip"><Wallet className="h-5 w-5" aria-hidden /></span>
                <div><strong>Peebee wallet</strong><p className="text-sm text-ink-500">Payment is held until you confirm the job is done.</p></div>
              </section>
            ) : null}
            {!clean || step === "review" ? <Notice text={localError ?? undefined} /> : null}
            <Notice failure={failure} inlineTopUp={!!topUp} />
            {topUp ? <WorkTopUp key={topUp.nonce} neededUgx={topUp.needed} onCredited={() => void attempt()} /> : null}

            {/* Paying happens from the nav's gold button; this keeps Enter-to-submit working. */}
            {!clean ? <button type="submit" disabled={busy} className="sr-only">
              {busy ? "Booking..." : payLabel}
            </button> : null}
            {!clean || settings.photosEnabled ? <p className="flex items-start gap-2 text-xs text-ink-500">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
              {settings.photosEnabled ? "You can add photos of the job right after booking. " : ""}{!clean ? "Payment comes from your Peebee wallet. Peebee holds the money and only pays the provider after you confirm the job is done." : null}
            </p> : null}
          </div>
        </>
      ) : !clean ? (
        <p className="text-center text-sm text-ink-500">Choose a service above to continue.</p>
      ) : null}
      {clean && locationPromptOpen && !placeOpen ? (
        <BookingLocationTimePrompt onClose={() => {
            if (step === "service") setServiceId(null);
            setLocationPromptOpen(false);
            setTimeOpen(false);
            setManualOpen(false);
            setLocalError(null);
          }}
          onDone={() => {
            const error = validateDetails(!chooseMatching);
            if (error) { setLocalError(error); return; }
            setLocationPromptOpen(false);
            setTimeOpen(false);
            if (step === "service") go("details");
          }}>
          <BookingPlaceField label={selectedPlace?.label || "Come to?"} onSearch={() => setPlaceOpen(true)}
            whenLabel={when === "later" ? (whenValue ? whenLabel(whenValue) : "Pick a time") : "Now"}
            whenOpen={timeOpen} whenControls="clean-when-panel" onToggleWhen={() => setTimeOpen((open) => !open)} />
          {timeOpen ? (
            <BookingTimeChoices id="clean-when-panel"
              choices={[{ id: "now", label: "Now", at: null }, ...presets.filter((preset) => preset.at >= minWhen && preset.at <= maxWhen)]}
              value={when === "later" ? whenValue : null}
              onPick={(at) => {
                setWhen(at ? "later" : "asap");
                if (at) setWhenValue(at);
                setTimeOpen(false);
              }}
              custom={{ min: minWhen, max: maxWhen, onChange: (value) => { setWhen("later"); setWhenValue(value); setTimeOpen(false); } }} />
          ) : null}
          <BookingPlaceSuggestions onPick={applyPlace} value={selectedPlace} />
          <button type="button" aria-expanded={manualOpen} aria-controls="work-address-panel"
            className="min-h-11 text-sm font-semibold text-ink-500 underline" onClick={() => setManualOpen((open) => !open)}>
            Enter address manually
          </button>
          {manualOpen ? addressFields : null}
          {!chooseMatching && cleanNeedsPin && (
            <p className="text-sm text-ink-500" role="status">First to accept needs a map pin. Search for an address, choose a saved pin, or use the map.</p>
          )}
          <Notice text={localError ?? undefined} />
        </BookingLocationTimePrompt>
      ) : null}
      {placeOpen ? (
        <PlaceFlow concept="shopping" initial={{ destination: selectedPlace }}
          labels={{ destination: "Come to?", search: "Come to?", confirm: "Use this place" }}
          onClose={() => setPlaceOpen(false)}
          onDone={({ destination }) => { applyPlace(destination); setPlaceOpen(false); }} />
      ) : null}
    </form>
  );
}

function hoursLabelMinutes(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return hoursLabel(minutes / 60);
  return `${minutes} minutes`;
}

function PriceSummary({
  service,
  quantity,
  settings,
  utilityExtraUgx,
  urgentBonusUgx,
  boostFeeUgx,
}: {
  service: WorkService;
  quantity: number;
  settings: WorkPublicSettings;
  utilityExtraUgx: number;
  urgentBonusUgx: number;
  boostFeeUgx: number;
}) {
  if (service.pricingMode === "fixed") {
    const base = service.unitPriceUgx * quantity;
    const total = base + utilityExtraUgx + urgentBonusUgx + boostFeeUgx;
    return (
      <section className={`${cardClass} space-y-2`} aria-label="Price">
        <h2 className="text-xs font-bold uppercase tracking-wider">Price</h2>
        <div className="flex justify-between text-sm">
          <span className="text-ink-500">
            {formatUgx(service.unitPriceUgx)} x {quantity}
          </span>
          <span className="font-semibold text-ink">{formatUgx(base)}</span>
        </div>
        {utilityExtraUgx > 0 ? (
          <div className="flex justify-between text-xs text-ink-500">
            <span>Site utilities / haul-away</span>
            <span>+{formatUgx(utilityExtraUgx)}</span>
          </div>
        ) : null}
        {urgentBonusUgx > 0 ? (
          <div className="flex justify-between text-xs text-ink-500">
            <span>Urgent Express Bonus (escrow)</span>
            <span>+{formatUgx(urgentBonusUgx)}</span>
          </div>
        ) : null}
        {boostFeeUgx > 0 ? (
          <div className="flex justify-between text-xs text-ink-500">
            <span>Boost visibility fee</span>
            <span>+{formatUgx(boostFeeUgx)}</span>
          </div>
        ) : null}
        <div className="flex justify-between border-t border-[var(--border-faint)] pt-2 text-sm">
          <span className="font-bold">Total due now</span>
          <span className="font-bold text-gold">{formatUgx(total)}</span>
        </div>
        <p className="text-xs leading-relaxed text-ink-500">The job amount is held safely in escrow when you book. If nobody takes the job, your held funds are refunded.</p>
      </section>
    );
  }
  const totalNow = service.calloutFeeUgx + urgentBonusUgx + boostFeeUgx;
  return (
    <section className={`${cardClass} space-y-2`} aria-label="Price">
      <h2 className="text-xs font-bold uppercase tracking-wider">Price</h2>
      <div className="flex justify-between text-sm">
        <span className="text-ink-500">Call-out fee held now</span>
        <span className="font-semibold text-ink">{service.calloutFeeUgx > 0 ? formatUgx(service.calloutFeeUgx) : "None"}</span>
      </div>
      {urgentBonusUgx > 0 ? (
        <div className="flex justify-between text-xs text-ink-500">
          <span>Urgent Express Bonus (escrow)</span>
          <span>+{formatUgx(urgentBonusUgx)}</span>
        </div>
      ) : null}
      {boostFeeUgx > 0 ? (
        <div className="flex justify-between text-xs text-ink-500">
          <span>Boost visibility fee</span>
          <span>+{formatUgx(boostFeeUgx)}</span>
        </div>
      ) : null}
      {totalNow !== service.calloutFeeUgx ? (
        <div className="flex justify-between border-t border-[var(--border-faint)] pt-2 text-sm">
          <span className="font-bold">Total due now</span>
          <span className="font-bold text-gold">{formatUgx(totalNow)}</span>
        </div>
      ) : null}
      <p className="text-xs leading-relaxed text-ink-500">
        This job is priced after inspection. The provider comes to look at the work and sends you a quote{settings.quoteValidHours ? `, valid for ${hoursLabel(settings.quoteValidHours)}` : ""}.
        {service.calloutFeeUgx > 0
          ? " If you accept it, the call-out fee counts towards the price and you only pay the difference. If you decline, the call-out fee goes to the provider for the visit."
          : " You only pay if you accept it."}
      </p>
    </section>
  );
}
