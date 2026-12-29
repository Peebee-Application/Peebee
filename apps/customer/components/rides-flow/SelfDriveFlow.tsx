"use client";

import type { Rental, RentalVehicle, SelfDriveRenterKycProfile } from "@peebee/shared";
import { PracticeVehiclePhotoCredits } from "../PracticeVehiclePhoto";
import { DatePicker } from "@peebee/shared/date-time-picker";
import { Armchair, Calendar, Camera, Car, ChevronLeft, ChevronRight, Crown, FileText, Gauge, IdCard, KeyRound, Lock, Luggage, MapPin, MessageCircle, Navigation, ShieldCheck, Sparkles, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { clock, dayLong, dayShort, kampalaInstant, plusDays, useRideRoute } from "./common";
import { useFlowState } from "./flow-state";
import { B4Row, BeforeYouPay, Chips, cx, DAYPART_TIMES, daypartOf, ErrorNote, Head, IcoChip, Kv, Ok, OkTick, PayWith, Pill, Sheet, Success, TimeChips, Tod, Toggle, ugx, type PayMethod } from "./ui";

type Step = "dates" | "cars" | "car" | "before" | "payment" | "booked";
type Filter = "all" | "vip" | "standard" | "suv" | "vans";
type PeriodType = "hourly" | "half_day" | "full_day";
type State = { step: Step; start: string; end: string; time: string; periodType: PeriodType; hours: number; vehicleId: string | null; filter: Filter; rentalId: string | null; rentalStatus: string | null; replacePermit: boolean; requestKey: string };
const newRequestKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `sd-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
const START: State = { step: "dates", start: "", end: "", time: "09:00", periodType: "full_day", hours: 3, vehicleId: null, filter: "all", rentalId: null, rentalStatus: null, replacePermit: false, requestKey: "" };
const BACK: Partial<Record<Step, Step>> = { cars: "dates", car: "cars", before: "car", payment: "before" };
const FILTERS: Array<{ id: Filter; label: string; icon?: typeof Crown }> = [
  { id: "all", label: "All" }, { id: "vip", label: "VIP", icon: Crown }, { id: "standard", label: "Standard" }, { id: "suv", label: "SUV & 4WD" }, { id: "vans", label: "Vans" },
];
const PERIODS: Array<{ id: PeriodType; label: string }> = [
  { id: "full_day", label: "Full day" }, { id: "half_day", label: "Half day · 6h" }, { id: "hourly", label: "Hourly" },
];
const isSuv = (v: RentalVehicle) => /suv|4wd|4x4/i.test(`${v.bodyType ?? ""} ${v.category}`);
const isVan = (v: RentalVehicle) => /van|mpv|bus/i.test(`${v.bodyType ?? ""} ${v.category}`) || (v.seats ?? 0) >= 7;
const matches = (v: RentalVehicle, f: Filter) => f === "all" || (f === "vip" ? !!v.isVip : f === "suv" ? isSuv(v) : f === "vans" ? isVan(v) : !v.isVip && !isSuv(v) && !isVan(v));
const MODEL_PHOTOS: Record<string, string> = {
  "suzuki-alto": "/vehicles/practice/suzuki-alto.webp",
  "toyota-passo": "/vehicles/practice/toyota-passo.webp",
  "toyota-vitz": "/vehicles/practice/toyota-vitz.webp",
  "nissan-note": "/vehicles/practice/nissan-note.webp",
  "nissan-note-epower": "/vehicles/practice/nissan-note.webp",
  "honda-fit": "/vehicles/practice/honda-fit.webp",
  "toyota-aqua": "/vehicles/practice/toyota-aqua.webp",
  "toyota-ractis": "/vehicles/practice/toyota-ractis.webp",
  "toyota-belta": "/vehicles/practice/toyota-belta.webp",
  "toyota-axio-petrol": "/vehicles/practice/toyota-corolla-axio.webp",
  "toyota-axio-hybrid": "/vehicles/practice/toyota-corolla-axio.webp",
  "toyota-prius": "/vehicles/practice/toyota-prius.webp",
  "toyota-fielder-petrol": "/vehicles/practice/toyota-fielder.webp",
  "toyota-fielder-hybrid": "/vehicles/practice/toyota-fielder.webp",
  "honda-fit-shuttle": "/vehicles/practice/honda-fit-shuttle.webp",
  "toyota-probox": "/vehicles/practice/toyota-probox.webp",
  "toyota-sienta-petrol": "/vehicles/practice/toyota-sienta.webp",
  "toyota-sienta-hybrid": "/vehicles/practice/toyota-sienta.webp",
  "toyota-rumion": "/vehicles/practice/toyota-rumion.webp",
  "toyota-premio": "/vehicles/practice/toyota-premio.webp",
  "toyota-wish": "/vehicles/practice/toyota-wish-2013.webp",
  "toyota-wish-2013": "/vehicles/practice/toyota-wish-2013.webp",
  "toyota-ist": "/vehicles/practice/toyota-ist.webp",
  "toyota-porte": "/vehicles/practice/toyota-porte.webp",
  "suzuki-swift": "/vehicles/practice/suzuki-swift.webp",
  "toyota-auris": "/vehicles/practice/toyota-auris.webp",
  "toyota-allion": "/vehicles/practice/toyota-allion.webp",
  "honda-grace": "/vehicles/practice/honda-grace.webp",
  "honda-insight": "/vehicles/practice/honda-insight.webp",
  "subaru-impreza": "/vehicles/practice/subaru-impreza-2016.webp",
  "subaru-impreza-2016": "/vehicles/practice/subaru-impreza-2016.webp",
  "toyota-spacio": "/vehicles/practice/toyota-spacio.webp",
  "toyota-isis": "/vehicles/practice/toyota-isis.webp",
  "toyota-noah-2013": "/vehicles/practice/toyota-noah-2013.webp",
  "toyota-noah-hybrid": "/vehicles/practice/toyota-noah-2013.webp",
  "toyota-noah-petrol": "/vehicles/practice/toyota-noah-2013.webp",
  "toyota-voxy-hybrid": "/vehicles/practice/toyota-voxy-2014.webp",
  "mazda-demio-petrol": "/vehicles/practice/mazda-demio.webp",
  "mazda-demio-diesel": "/vehicles/practice/mazda-demio.webp",
  "mitsubishi-mirage": "/vehicles/practice/mitsubishi-mirage.webp",
  "toyota-raize": "/vehicles/practice/toyota-raize.webp",
  "daihatsu-rocky": "/vehicles/practice/daihatsu-rocky.webp",
  "toyota-ipsum": "/vehicles/practice/toyota-ipsum.webp",
  "toyota-corolla": "/vehicles/practice/toyota-corolla.webp",
  "toyota-land-cruiser-tx-kaweesi": "/vehicles/practice/toyota-land-cruiser-tx-kaweesi.webp",
  "toyota-prado-ronaldo-2008": "/vehicles/practice/toyota-prado-ronaldo-2008.webp",
  "toyota-hiace-high-roof-15": "/vehicles/practice/toyota-hiace-high-roof-15.webp",
  "toyota-harrier-2014": "/vehicles/practice/toyota-harrier-2014.webp",
  "range-rover-velar-2018": "/vehicles/practice/range-rover-velar-2018.webp",
  "range-rover-sport-2018": "/vehicles/practice/range-rover-sport-2018.webp",
  "mercedes-benz-station-wagon-2024": "/vehicles/practice/mercedes-benz-station-wagon-2024.webp",
  "mercedes-benz-g-wagon": "/vehicles/practice/mercedes-benz-g-wagon.webp",
  "mercedes-benz-gle-coupe": "/vehicles/practice/mercedes-benz-gle-coupe.webp",
  "porsche-panamera-2013": "/vehicles/practice/porsche-panamera-2013.webp",
  "toyota-alphard-hybrid": "/vehicles/practice/toyota-alphard-hybrid.webp",
  "toyota-alphard-petrol": "/vehicles/practice/toyota-alphard-petrol.webp",
  "mercedes-benz-v-class": "/vehicles/practice/mercedes-benz-v-class.webp",
  "safari-van-10-seater": "/vehicles/practice/safari-van-10-seater.webp",
};
const NAME_PHOTO_RULES: Array<[RegExp, string]> = [
  [/alto/i, "/vehicles/practice/suzuki-alto.webp"],
  [/passo/i, "/vehicles/practice/toyota-passo.webp"],
  [/vitz|yaris/i, "/vehicles/practice/toyota-vitz.webp"],
  [/\bnote\b/i, "/vehicles/practice/nissan-note.webp"],
  [/fit\s*shuttle/i, "/vehicles/practice/honda-fit-shuttle.webp"],
  [/\bfit\b|jazz/i, "/vehicles/practice/honda-fit.webp"],
  [/aqua/i, "/vehicles/practice/toyota-aqua.webp"],
  [/ractis/i, "/vehicles/practice/toyota-ractis.webp"],
  [/belta/i, "/vehicles/practice/toyota-belta.webp"],
  [/axio/i, "/vehicles/practice/toyota-corolla-axio.webp"],
  [/prius/i, "/vehicles/practice/toyota-prius.webp"],
  [/fielder/i, "/vehicles/practice/toyota-fielder.webp"],
  [/probox|succeed/i, "/vehicles/practice/toyota-probox.webp"],
  [/sienta/i, "/vehicles/practice/toyota-sienta.webp"],
  [/rumion/i, "/vehicles/practice/toyota-rumion.webp"],
  [/premio/i, "/vehicles/practice/toyota-premio.webp"],
  [/wish/i, "/vehicles/practice/toyota-wish-2013.webp"],
  [/\bist\b/i, "/vehicles/practice/toyota-ist.webp"],
  [/porte|spade/i, "/vehicles/practice/toyota-porte.webp"],
  [/swift/i, "/vehicles/practice/suzuki-swift.webp"],
  [/auris/i, "/vehicles/practice/toyota-auris.webp"],
  [/allion/i, "/vehicles/practice/toyota-allion.webp"],
  [/grace/i, "/vehicles/practice/honda-grace.webp"],
  [/insight/i, "/vehicles/practice/honda-insight.webp"],
  [/impreza/i, "/vehicles/practice/subaru-impreza-2016.webp"],
  [/spacio/i, "/vehicles/practice/toyota-spacio.webp"],
  [/isis/i, "/vehicles/practice/toyota-isis.webp"],
  [/noah/i, "/vehicles/practice/toyota-noah-2013.webp"],
  [/voxy/i, "/vehicles/practice/toyota-voxy-2014.webp"],
  [/demio|mazda\s*2/i, "/vehicles/practice/mazda-demio.webp"],
  [/mirage/i, "/vehicles/practice/mitsubishi-mirage.webp"],
  [/raize/i, "/vehicles/practice/toyota-raize.webp"],
  [/rocky/i, "/vehicles/practice/daihatsu-rocky.webp"],
  [/ipsum/i, "/vehicles/practice/toyota-ipsum.webp"],
  [/corolla/i, "/vehicles/practice/toyota-corolla.webp"],
];
const photo = (v: RentalVehicle) => {
  if (v.image && (v.image.startsWith("http") || v.image.startsWith("/") || v.image.startsWith("data:"))) return v.image;
  const first = v.photos?.[0];
  if (first && (first.startsWith("http") || first.startsWith("/") || first.startsWith("data:"))) return first;
  if (v.modelCatalogId && MODEL_PHOTOS[v.modelCatalogId]) return MODEL_PHOTOS[v.modelCatalogId];
  for (const [re, url] of NAME_PHOTO_RULES) if (re.test(v.name)) return url;
  return null;
};
const carSub = (v: RentalVehicle) => [v.bodyType ?? v.category, v.seats ? `${v.seats} seats` : null, v.features?.find((f) => /manual|automatic/i.test(f)) ?? null].filter(Boolean).join(" · ");
const daysBetween = (a: string, b: string) => Math.max(1, Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000));
const rangeText = (a: string, b: string) => {
  const [ad, bd] = [new Date(`${a}T12:00:00Z`), new Date(`${b}T12:00:00Z`)];
  const month = (d: Date) => d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
  return month(ad) === month(bd) ? `${ad.getUTCDate()}–${bd.getUTCDate()} ${month(bd)}` : `${ad.getUTCDate()} ${month(ad)}–${bd.getUTCDate()} ${month(bd)}`;
};

export function SelfDriveFlow() {
  const router = useRouter();
  const route = useRideRoute();
  const [s, setS] = useFlowState<State>("peebee_selfdrive_flow_v1", { ...START, start: plusDays(2), end: plusDays(4) });
  const patch = (p: Partial<State>) => setS((prev) => ({ ...prev, ...p }));
  const start = s.start || plusDays(2), end = s.end || plusDays(4);
  const days = daysBetween(start, end);
  const [cars, setCars] = useState<RentalVehicle[] | null>(null);
  const [profile, setProfile] = useState<SelfDriveRenterKycProfile | null>(null);
  const [savedPermit, setSavedPermit] = useState<Pick<Rental, "licence_number" | "licence_expiry" | "renter_name"> | null>(null);
  const [pay, setPay] = useState<PayMethod>("wallet");
  const [terms, setTerms] = useState(false);
  const [age, setAge] = useState(false);
  const [permitPhoto, setPermitPhoto] = useState<File | null>(null);
  const [idPhoto, setIdPhoto] = useState<File | null>(null);
  const [permitNo, setPermitNo] = useState("");
  const [permitExp, setPermitExp] = useState("");
  const [idSheet, setIdSheet] = useState(false);
  const [nin, setNin] = useState("");
  const [address, setAddress] = useState("");
  const [bill, setBill] = useState<File | null>(null);
  const [termsVersion, setTermsVersion] = useState<string>("2026-12-v1");
  const [minRenterAge, setMinRenterAge] = useState<number>(23);
  const requestKey = s.requestKey || newRequestKey();
  useEffect(() => { if (!s.requestKey) patch({ requestKey }); }, [s.requestKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const periodType: PeriodType = s.periodType ?? "full_day";
  const hours = Math.min(24, Math.max(1, s.hours ?? 3));
  const startDate = kampalaInstant(start, s.time);
  const startsAt = startDate.toISOString();
  const endsAt = (
    periodType === "hourly"
      ? new Date(startDate.getTime() + hours * 3_600_000)
      : periodType === "half_day"
      ? new Date(startDate.getTime() + 6 * 3_600_000)
      : kampalaInstant(end, s.time)
  ).toISOString();
  useEffect(() => {
    if (s.step === "dates") return;
    let live = true;
    api.rentalSearch(startsAt, endsAt, route?.pickup.area).then((r) => {
      if (!live) return;
      if (r.termsVersion) setTermsVersion(r.termsVersion);
      if (r.minRenterAge) setMinRenterAge(r.minRenterAge);
      const eligible = r.vehicles.filter((v) => periodType === "hourly" ? v.hourlyEnabled !== false : periodType === "half_day" ? v.halfDayEnabled !== false : v.fullDayEnabled !== false);
      setCars(eligible);
    }).catch((e) => { if (live) { setCars([]); setError(errorMessage(e)); } });
    return () => { live = false; };
  }, [startsAt, endsAt, periodType, s.step === "dates"]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api.selfDriveRenterProfile().then(setProfile).catch(() => setProfile(null));
    api.myRentals().then((r) => { const last = r.rentals.find((x) => x.licence_number); if (last) setSavedPermit(last); }).catch(() => undefined);
  }, []);

  const shown = useMemo(() => (cars ?? []).filter((v) => matches(v, s.filter)), [cars, s.filter]);
  const car = cars?.find((v) => v.id === s.vehicleId) ?? shown[0] ?? null;
  const rent = car
    ? periodType === "hourly"
      ? (car.hourlyPrice ?? Math.round((car.dailyPrice * 1.2) / 24)) * hours
      : periodType === "half_day"
      ? (car.halfDayPrice ?? Math.round(car.dailyPrice * 0.6))
      : car.dailyPrice * days
    : 0;
  const deposit = car?.deposit ?? 0;
  const verified = profile?.status === "approved";
  const returning = verified && !!savedPermit && !s.replacePermit;
  const permitReady = returning || (permitNo.trim().length >= 4 && /^\d{4}-\d{2}-\d{2}$/.test(permitExp) && (verified || (!!permitPhoto && !!idPhoto)));
  const area = route?.pickup.area ?? route?.pickup.label.split(",").pop()?.trim() ?? "Entebbe City";

  async function continueToPayment() {
    setError(null);
    if (profile?.status === "pending") {
      setError("Your identity and driving permit documents are currently under review. Payment unlocks once approved.");
      return;
    }
    if (!verified) {
      if (!idPhoto || !nin.trim() || !address.trim() || !bill) { setIdSheet(true); return; }
      setBusy(true);
      try {
        await api.submitSelfDriveRenterProfile({
          nin: nin.trim(),
          residentialAddress: address.trim(),
          residenceMethod: "bill",
          nationalId: idPhoto,
          residenceBill: bill,
          permitPhoto: permitPhoto ?? undefined,
          permitNumber: permitNo.trim() || undefined,
          permitExpiry: permitExp || undefined,
        });
        const updated = await api.selfDriveRenterProfile();
        setProfile(updated);
        if (updated.status !== "approved") {
          setError("Your identity and permit documents were submitted for review. Payment unlocks once approved.");
          setBusy(false);
          return;
        }
      } catch (e) { setError(errorMessage(e)); setBusy(false); return; }
      setBusy(false);
    }
    patch({ step: "payment" });
  }

  async function payNow() {
    if (!car || busy) return;
    if (pay === "momo") { router.push(`/wallet?topup=${rent + deposit}&returnTo=${encodeURIComponent("/rent")}`); return; }
    setBusy(true); setError(null);
    try {
      const licenceNumber = returning ? savedPermit!.licence_number : permitNo.trim();
      const licenceExpiry = returning ? savedPermit!.licence_expiry.slice(0, 10) : permitExp;
      const r = await api.rentalRequest({
        vehicleId: car.id,
        startsAt,
        endsAt,
        licenceNumber,
        licenceExpiry,
        periodType,
        expectedTotal: rent + deposit,
        quoteVersion: car.quoteVersion,
        termsAccepted: terms,
        termsVersion,
        ageConfirmed: returning || age,
        requestIdempotencyKey: requestKey,
      });
      patch({ step: "booked", rentalId: r.id, rentalStatus: r.status ?? "requested" });
    } catch (e) {
      setError(errorMessage(e));
      // Refresh listings in case the owner updated pricing (quote_changed 409).
      api.rentalSearch(startsAt, endsAt, route?.pickup.area).then((res) => setCars(res.vehicles)).catch(() => undefined);
    } finally { setBusy(false); }
  }

  const back = BACK[s.step];
  useRegisterNavBack(!!back && !idSheet, () => { if (back) patch({ step: back }); });
  const action: NavPrimaryAction | null = idSheet ? null : (() => {
    switch (s.step) {
      case "dates": return { label: "See cars", sublabel: `${days} day${days === 1 ? "" : "s"} · ${rangeText(start, end)}`, onClick: () => patch({ step: "cars" }) };
      case "cars": return car ? { label: "Continue", sublabel: `${car.name.split(" ").slice(-1)[0]} · ${ugx(rent)}`, onClick: () => patch({ step: "car", vehicleId: car.id }) } : null;
      case "car": return car ? { label: "Continue", sublabel: `${days} day${days === 1 ? "" : "s"} · ${ugx(rent)}`, onClick: () => patch({ step: "before" }) } : null;
      case "before": return { label: "Continue to payment", disabled: !permitReady || !terms || (!returning && !age), busy, onClick: continueToPayment };
      case "payment": return { label: pay === "momo" ? "Top up wallet" : "Pay", detail: `${ugx(rent + deposit)} · ${pay === "wallet" ? "Wallet" : "Mobile Money"}`, confirmation: pay === "wallet", confirmationLabel: "Slide to pay", busy, disabled: !car, onClick: payNow };
      case "booked": return { label: "View booking", companion: { label: "Directions", onClick: () => { if (route?.pickup) window.open(`https://www.google.com/maps/dir/?api=1&destination=${route.pickup.lat},${route.pickup.lng}`, "_blank", "noopener"); } }, onClick: () => router.push("/rent/manage") };
    }
  })();
  useRegisterNavPrimaryAction(action);

  const carSummary = car && (
    <div className="rfx-card"><div className="rfx-row">
      {photo(car) && <img src={photo(car)!} alt="" style={{ width: 84, height: 58, borderRadius: 14, objectFit: "cover" }} />}
      <div className="rfx-sp"><div className="rfx-t">{car.name}</div><div className="rfx-s rd-when"><span>{dayShort(start)}, {clock(s.time)} →</span> <span>{dayShort(end)}, {clock(s.time)}</span></div></div>
      <Pill>{days} day{days === 1 ? "" : "s"}</Pill>
    </div></div>
  );

  return (
    <div className="rfx">
      {s.step === "dates" && (
        <>
          <Head title="Self drive" right={<Pill icon={MapPin}>{area}</Pill>} />
          <Chips items={PERIODS} value={periodType} onChange={(p) => patch({ periodType: p })} />
          {periodType === "hourly" && (
            <div className="rfx-card rfx-row">
              <div className="rfx-sp"><div className="rfx-t">Hours</div><div className="rfx-s">1–24 hours</div></div>
              <input type="number" min={1} max={24} value={hours} aria-label="Rental hours" onChange={(e) => patch({ hours: Math.min(24, Math.max(1, Number(e.target.value) || 1)) })} className="rfx-field grey" style={{ width: 84, textAlign: "center" }} />
            </div>
          )}
          <div className="rfx-tiles">
            <div className="rfx-tile"><small>Pick-up</small><b style={{ fontSize: 17 }}>{dayLong(start)}</b><span className="rfx-s" style={{ fontSize: 13 }}>{clock(s.time)}</span></div>
            <div className="rfx-tile"><small>Return</small><b style={{ fontSize: 17 }}>{dayLong(end)}</b><span className="rfx-s" style={{ fontSize: 13 }}>{clock(s.time)}</span></div>
          </div>
          <div className="rfx-card" style={{ padding: "14px 12px" }}><RangeCalendar start={start} end={end} onChange={(a, b) => patch({ start: a, end: b })} /></div>
          <div><span className="rfx-label">Pick-up time</span><Tod value={daypartOf(s.time)} onChange={(p) => patch({ time: DAYPART_TIMES[p][2]! })} /></div>
          <TimeChips times={DAYPART_TIMES[daypartOf(s.time)].slice(1, 5)} value={s.time} onChange={(t) => patch({ time: t })} />
        </>
      )}
      {s.step === "cars" && (
        <>
          <Head title="Choose a car" right={<Pill>{days} day{days === 1 ? "" : "s"}</Pill>} />
          <Chips className="rr-fit5" items={FILTERS} value={s.filter} onChange={(f) => patch({ filter: f, vehicleId: null })} />
          {cars === null && <><div className="rfx-skel" style={{ height: 104 }} /><div className="rfx-skel" style={{ height: 104 }} /></>}
          {shown.map((v) => (
            <button key={v.id} type="button" aria-pressed={car?.id === v.id} className={cx("rd-veh row", car?.id === v.id && "on")} onClick={() => car?.id === v.id ? patch({ step: "car", vehicleId: v.id }) : patch({ vehicleId: v.id })}>
              <div className="ph">{photo(v) ? <img src={photo(v)!} alt="" /> : <Car size={34} aria-hidden />}</div>
              <div className="rfx-sp" style={{ minWidth: 0 }}><div className="nm" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", textOverflow: "ellipsis" }}>{v.name}{v.isVip && <> <span className="rfx-pill gold" style={{ height: 22, fontSize: 11, padding: "0 8px" }}>VIP</span></>}</div><div className="sb">{carSub(v)}</div><div className="pr" style={{ marginTop: 4 }}>{ugx(v.dailyPrice)} <small style={{ fontSize: 12, color: "var(--rfx-mute)", fontWeight: 650 }}>/ day</small></div></div>
              <ChevronRight size={20} aria-hidden />
            </button>
          ))}
          {cars && shown.length === 0 && <div className="rfx-card rr-empty"><h2>No cars free for these dates</h2></div>}
        </>
      )}
      {s.step === "car" && car && (
        <>
          <div className="rd-car-hero">
            <div className="ph" style={{ height: 160, overflow: "hidden" }}>{photo(car) ? <img src={photo(car)!} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : <Car size={56} aria-hidden />}</div>
            <div style={{ padding: "14px 16px" }} className="rfx-row"><div className="rfx-sp" style={{ minWidth: 0 }}><div className="rfx-t" style={{ fontSize: 19, overflowWrap: "anywhere" }}>{car.name}</div><div className="rfx-s">{carSub(car)}</div></div><div className="rd-price" style={{ flexShrink: 0 }}>{ugx(car.dailyPrice)}<small>per day</small></div></div>
            {(car.photos?.length ?? 0) > 1 && <div className="rd-dots" style={{ paddingBottom: 12 }}>{car.photos!.slice(0, 5).map((_, i) => <i key={i} className={i === 0 ? "on" : ""} />)}</div>}
          </div>
          <div className="rfx-grid g2">
            <div className="rfx-tile" style={{ alignItems: "center", textAlign: "center" }}><Armchair size={22} style={{ color: "var(--rfx-goldtx)" }} aria-hidden /><b style={{ fontSize: 15 }}>{car.seats ?? "—"}</b><small>seats</small></div>
            <div className="rfx-tile" style={{ alignItems: "center", textAlign: "center" }}><Luggage size={22} style={{ color: "var(--rfx-goldtx)" }} aria-hidden /><b style={{ fontSize: 15 }}>{car.luggageLitres ? `${car.luggageLitres} L` : "Boot"}</b><small>luggage</small></div>
            <div className="rfx-tile" style={{ alignItems: "center", textAlign: "center" }}><Gauge size={22} style={{ color: "var(--rfx-goldtx)" }} aria-hidden /><b style={{ fontSize: 15, textTransform: "capitalize" }}>{car.condition ?? "Good"}</b><small>condition</small></div>
            <div className="rfx-tile" style={{ alignItems: "center", textAlign: "center" }}><Calendar size={22} style={{ color: "var(--rfx-goldtx)" }} aria-hidden /><b style={{ fontSize: 15 }}>{car.year ?? "—"}</b><small>model year</small></div>
          </div>
          {(car.features?.length ?? 0) > 0 && (
            <div><h2 className="rfx-h2" style={{ marginBottom: 8 }}>Features</h2><div className="rr-stopchips">{car.features!.slice(0, 8).map((f) => <span key={f} className="rfx-chip"><Sparkles size={16} aria-hidden />{f}</span>)}</div></div>
          )}
          <div className="rfx-card rfx-row"><IcoChip icon={User} tone="grey" /><div className="rfx-sp"><div className="rfx-s">Car owner</div><div className="rfx-t">{car.ownerName ?? "Peebee partner"}</div></div></div>
        </>
      )}
      {s.step === "before" && car && (
        <>
          <Head title="Before you pay" />
          {carSummary}
          {returning ? (
            <BeforeYouPay>
              <B4Row icon={IdCard} title="Saved driving permit" sub={[savedPermit!.renter_name?.toUpperCase(), `Exp ${savedPermit!.licence_expiry.slice(5, 7)}/${savedPermit!.licence_expiry.slice(0, 4)}`].filter(Boolean).join(" · ")} right={<Ok>Saved</Ok>} />
              <B4Row icon={Lock} title="Deposit" sub="Refunded on return" right={<b style={{ fontVariantNumeric: "tabular-nums" }}>{ugx(deposit)}</b>} />
              <B4Row icon={FileText} title={"I agree to the rental\u00a0terms"} right={<Toggle on={terms} onChange={setTerms} label="I agree to the rental terms" />} />
            </BeforeYouPay>
          ) : (
            <>
              <div className="rd-b4">
                <h3><IdCard size={20} style={{ color: "var(--rfx-goldtx)" }} aria-hidden />Driving permit</h3>
                <div style={{ height: 12 }} />
                <div className="rfx-grid g2">
                  <label className={cx("rd-up", permitPhoto && "on")}><Camera size={30} style={{ color: "var(--rfx-goldtx)" }} aria-hidden />{permitPhoto ? "Permit added" : "Front of permit"}<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => setPermitPhoto(e.target.files?.[0] ?? null)} /></label>
                  {verified ? <div className="rd-up on"><ShieldCheck size={30} style={{ color: "var(--rfx-goldtx)" }} aria-hidden />ID verified</div>
                    : <button type="button" className={cx("rd-up", idPhoto && "on")} onClick={() => setIdSheet(true)}><IdCard size={30} style={{ color: "var(--rfx-goldtx)" }} aria-hidden />{idPhoto ? "ID added" : profile?.status === "pending" ? "ID in review" : "National ID"}</button>}
                </div>
                <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                  <input className="rfx-field grey" placeholder="Permit number" aria-label="Permit number" value={permitNo} onChange={(e) => setPermitNo(e.target.value)} />
                  <DatePicker className="rfx-field grey" aria-label="Permit expiry" placeholder="Expiry date" min={plusDays(1)} value={permitExp} onValueChange={setPermitExp} />
                </div>
              </div>
              <BeforeYouPay>
                <B4Row icon={Lock} title="Deposit" sub="Refunded on return" right={<b style={{ fontVariantNumeric: "tabular-nums" }}>{ugx(deposit)}</b>} />
                <B4Row icon={User} title={`Aged ${minRenterAge} or older`} right={<OkTick on={age} onClick={() => setAge(!age)} label={`Aged ${minRenterAge} or older`} />} />
                <B4Row icon={FileText} title={"I agree to the rental\u00a0terms"} right={<Toggle on={terms} onChange={setTerms} label="I agree to the rental terms" />} />
              </BeforeYouPay>
            </>
          )}
          {verified && savedPermit && <button type="button" className="rfx-s" style={{ alignSelf: "center", textDecoration: "underline" }} onClick={() => patch({ replacePermit: !s.replacePermit })}>{s.replacePermit ? "Use my saved permit" : "Use a different permit"}</button>}
        </>
      )}
      {s.step === "payment" && car && (
        <>
          <Head title="Payment" />
          <PayWith value={pay} onChange={setPay} />
          <div className="rfx-card">
            <div className="rfx-row" style={{ marginBottom: 8 }}>{photo(car) && <img src={photo(car)!} alt="" style={{ width: 84, height: 58, borderRadius: 14, objectFit: "cover" }} />}<div className="rfx-sp"><div className="rfx-t">{car.name} · Self drive</div><div className="rfx-s">{days} day{days === 1 ? "" : "s"}</div></div></div>
            <Kv k={`${days} day${days === 1 ? "" : "s"} × ${ugx(car.dailyPrice)}`} v={ugx(rent)} />
            <Kv k="Refundable deposit" v={ugx(deposit)} />
            <Kv k="Total due now" v={ugx(rent + deposit)} total />
          </div>
          <div className="rfx-row" style={{ padding: "0 4px" }}><ShieldCheck size={20} style={{ color: "var(--rfx-goldtx)" }} aria-hidden /><span className="rfx-s rfx-sp">Held safely until the owner confirms · deposit returned on return</span></div>
        </>
      )}
      {s.step === "booked" && car && (
        <>
          <Success
            icon={KeyRound}
            title={s.rentalStatus === "active" ? "Car ready" : s.rentalStatus === "approved" ? "Rental approved" : "Request sent"}
            sub={s.rentalStatus === "requested" ? `Payment held · awaiting owner confirmation for ${dayLong(start)}` : `Pick-up ${dayLong(start)} · ${clock(s.time)}`}
          />
          <div className="rd-car-hero">
            <div className="ph" style={{ height: 170 }}>{photo(car) ? <img src={photo(car)!} alt="" /> : <Car size={56} aria-hidden />}</div>
            <div style={{ padding: "14px 16px" }} className="rfx-row"><div className="rfx-sp"><div className="rfx-t" style={{ fontSize: 19 }}>{car.name}</div><div className="rfx-s">Self drive · {area}</div></div>{car.plate && <span className="rd-plate">{car.plate}</span>}</div>
          </div>
          <div className="rfx-tiles">
            <div className="rfx-tile"><small>Pick-up</small><b style={{ fontSize: 17 }}>{dayLong(start)}</b><span className="rfx-s" style={{ fontSize: 13 }}>{clock(s.time)}</span></div>
            <div className="rfx-tile"><small>Return</small><b style={{ fontSize: 17 }}>{dayLong(end)}</b><span className="rfx-s" style={{ fontSize: 13 }}>{clock(s.time)}</span></div>
          </div>
          <div className="rfx-card rfx-row"><IcoChip icon={User} tone="grey" /><div className="rfx-sp"><div className="rfx-s">Car owner</div><div className="rfx-t">{car.ownerName ?? "Peebee partner"}</div></div><button type="button" className="rfx-ico sm grey" aria-label="Message the owner" onClick={() => router.push("/rent/manage")}><MessageCircle size={20} aria-hidden /></button><button type="button" className="rfx-ico sm" aria-label="Directions" onClick={() => router.push("/rent/manage")}><Navigation size={20} aria-hidden /></button></div>
        </>
      )}
      <ErrorNote message={error} />
      {(s.step === "cars" || s.step === "car") && <PracticeVehiclePhotoCredits />}
      {idSheet && (
        <Sheet title="National ID" icon={IdCard} onClose={() => setIdSheet(false)}>
          <label className={cx("rd-up", idPhoto && "on")}><Camera size={30} style={{ color: "var(--rfx-goldtx)" }} aria-hidden />{idPhoto ? "ID photo added" : "Photo of your ID"}<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => setIdPhoto(e.target.files?.[0] ?? null)} /></label>
          <input className="rfx-field grey" placeholder="NIN" aria-label="National ID number" value={nin} onChange={(e) => setNin(e.target.value)} />
          <input className="rfx-field grey" placeholder="Home address" aria-label="Home address" value={address} onChange={(e) => setAddress(e.target.value)} />
          <label className={cx("rd-up", bill && "on")}><FileText size={30} style={{ color: "var(--rfx-goldtx)" }} aria-hidden />{bill ? "Bill added" : "A bill in your name"}<input type="file" accept="image/*,application/pdf" hidden onChange={(e) => setBill(e.target.files?.[0] ?? null)} /></label>
          <button type="button" className="rfx-btn gold" onClick={() => setIdSheet(false)} disabled={!idPhoto || !nin.trim() || !address.trim() || !bill}>Done</button>
        </Sheet>
      )}
    </div>
  );
}

function RangeCalendar({ start, end, onChange }: { start: string; end: string; onChange: (a: string, b: string) => void }) {
  const today = plusDays(0);
  const [month, setMonth] = useState(start.slice(0, 7));
  const [picking, setPicking] = useState<"start" | "end">("start");
  const first = new Date(`${month}-01T12:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const shift = (n: number) => { const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const pick = (day: string) => {
    if (day < today) return;
    if (picking === "start" || day <= start) { onChange(day, day > end || day === end ? plusFrom(day, 1) : end); setPicking("end"); }
    else { onChange(start, day); setPicking("start"); }
  };
  return (
    <>
      <div className="rfx-cal-h"><b>{first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</b><span><button type="button" aria-label="Previous month" onClick={() => shift(-1)} disabled={month <= today.slice(0, 7)}><ChevronLeft size={18} aria-hidden /></button><button type="button" aria-label="Next month" onClick={() => shift(1)}><ChevronRight size={18} aria-hidden /></button></span></div>
      <div className="rfx-cal rd-cal-r" role="grid">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className="dow">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} className="d mut" />)}
        {Array.from({ length: count }, (_, i) => {
          const day = `${month}-${String(i + 1).padStart(2, "0")}`;
          const cls = day === start ? "s" : day === end ? "e" : day > start && day < end ? "rng" : day === today ? "today" : "";
          return <button key={day} type="button" className={cx("d", cls, day < today && "mut")} disabled={day < today} aria-label={dayLong(day)} aria-pressed={day === start || day === end} onClick={() => pick(day)}><span>{i + 1}</span></button>;
        })}
      </div>
    </>
  );
}
const plusFrom = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
