"use client";

import {
  kampalaCarpoolDate, rideshareRouteKey, type RideshareDriverTrip, type RideshareRouteDetail, type RideshareRouteSummary,
} from "@peebee/shared";
import {
  ArrowRight, Armchair, Bell, CalendarDays, Car, Check, ChevronDown, ChevronRight, Clock, FileText, Flag, Luggage, MapPin, MessageCircle,
  Navigation, Phone, Receipt, RotateCcw, Route, Search, Share2, Star, Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import {
  Avatar, B4Row, BeforeYouPay, cx, ErrorNote, Head, IcoChip, Kv, MapArt, OD, OkTick, PayWith, PickList, Pill, RouteBox, Seats, SecHead, Sheet,
  Stepper, Success, Toggle, ugx, type PayMethod,
} from "./ui";
import { payForOrder, useFlowState } from "./flow-state";
import { PracticeVehiclePhotoCredits } from "../PracticeVehiclePhoto";
import { defaultRideshareSegment, rideshareOfferKey, rideshareOfferMatches, rideshareHoldNextStep, ridesharePointChoices, rideshareRouteMatches, rideshareSeatLimit, rideshareSegment, validRideshareSeatCount } from "../../lib/rideshare-segment-review";

type Step = "home" | "route" | "seats" | "checkout" | "booked" | "tracking" | "rate";
type State = {
  step: Step; from: string | null; to: string | null; date: string; tripId: string | null; seats: number;
  orderId: string | null; pin: string | null; trip: RideshareDriverTrip | null; pickup: string | null; dropoff: string | null;
};
const START: State = { step: "home", from: null, to: null, date: "", tripId: null, seats: 1, orderId: null, pin: null, trip: null, pickup: null, dropoff: null };
const BACK: Partial<Record<Step, Step>> = { route: "home", seats: "route", checkout: "seats", tracking: "booked" };

const kampalaTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Kampala" });
const dayShort = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" }).replace(",", "");
const dayLong = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
const plusDays = (n: number) => kampalaCarpoolDate(new Date(Date.now() + n * 86_400_000));
const dayOfIso = (iso: string) => kampalaCarpoolDate(new Date(iso));
function whenLabel(iso: string | null) {
  if (!iso) return "No trips yet";
  const day = dayOfIso(iso);
  const t = new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Kampala" });
  return day === plusDays(0) ? `Today ${t}` : day === plusDays(1) ? `Tomorrow ${t}` : `${dayShort(day)} · ${t}`;
}
const relDay = (day: string) => day === plusDays(0) ? "Today" : day === plusDays(1) ? "Tomorrow" : dayShort(day);

export function RideshareFlow() {
  const router = useRouter();
  const { user } = useAuth();
  const [s, setS] = useFlowState<State>("peebee_rideshare_flow_v1", START);
  const patch = useCallback((p: Partial<State>) => setS((prev) => ({ ...prev, ...p })), [setS]);
  const [routes, setRoutes] = useState<RideshareRouteSummary[] | null>(null);
  const [detail, setDetail] = useState<RideshareRouteDetail | null>(null);
  const [loadedDetailKey, setLoadedDetailKey] = useState<string | null>(null);
  const [routeLoadingError, setRouteLoadingError] = useState<string | null>(null);
  const [routeRefresh, setRouteRefresh] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [pointSheet, setPointSheet] = useState<"pickup" | "dropoff" | null>(null);
  const [dateSheet, setDateSheet] = useState(false);
  const [pay, setPay] = useState<PayMethod>("wallet");
  const [approvedKey, setApprovedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const paymentInFlight = useRef(false);
  const [orderStage, setOrderStage] = useState<string | null>(null);
  const [seatStatus, setSeatStatus] = useState<"paid" | "payment_pending" | "awaiting_payment" | "cancelled" | null>(null);
  const [rating, setRating] = useState(0);
  const [praise, setPraise] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    api.rideshareRoutes().then((r) => { if (!live) return; setRoutes(r.routes); setS((prev) => prev.from ? prev : { ...prev, from: r.routes[0]?.from ?? null, to: r.routes[0]?.to ?? null }); })
      .catch((e) => { if (live) { setRoutes([]); setError(errorMessage(e)); } });
    return () => { live = false; };
  }, [setS]);

  const date = s.date || plusDays(0);
  // A newly selected route/day/step cannot reuse another search's offer while it loads.
  const detailKey = JSON.stringify([s.from,s.to,date,s.step,routeRefresh]);
  useEffect(() => {
    if (!s.from || !s.to || !["route", "seats", "checkout"].includes(s.step) || (s.step === "checkout" && s.orderId)) return;
    let live = true;
    setRouteLoadingError(null);
    const from=s.from,to=s.to;
    api.rideshareRoute(from, to, date).then((d) => {
      if (!live) return;
      setDetail(d);
      setLoadedDetailKey(detailKey);
      if (s.step === "checkout") return; // Price/segment changes must be reviewed explicitly, not substituted.
      setS((prev) => {
        if (prev.step!==s.step || prev.from!==from || prev.to!==to || (prev.date||plusDays(0))!==date) return prev;
        const keep = d.trips.find((t) => t.tripId === prev.tripId && t.seatsLeft > 0);
        const first = keep ?? (!prev.tripId && prev.step === "route" ? d.trips.find((t) => t.seatsLeft > 0) : null);
        if (!first) return { ...prev, trip: null, pickup:null, dropoff:null };
        const old = keep ? rideshareSegment(first,prev.pickup,prev.dropoff) : null;
        const segment = old ?? (prev.pickup==null&&prev.dropoff==null ? defaultRideshareSegment(first,from,to) : null);
        return { ...prev, tripId:first.tripId, trip:first, pickup:segment?.pickup.label??null, dropoff:segment?.dropoff.label??null };
      });
    }).catch((e) => { if (live) { setRouteLoadingError(errorMessage(e)); setLoadedDetailKey(detailKey); setDetail(null); } });
    return () => { live = false; };
  }, [s.from, s.to, date, s.step, detailKey, s.orderId, setS]);

  const currentDetail=loadedDetailKey===detailKey&&rideshareRouteMatches(detail,s.from,s.to,date)?detail:null;
  const routeLoaded=loadedDetailKey===detailKey;
  const selected = routes?.find((r) => s.from && s.to && r.key === rideshareRouteKey(s.from, s.to)) ?? null;
  const currentTrip = currentDetail?.trips.find((t) => t.tripId === s.tripId) ?? null;
  const trip = s.step === "route" || s.step === "seats" ? currentTrip : s.trip;
  const segment=rideshareSegment(trip,s.pickup,s.dropoff);
  const validPickups=ridesharePointChoices(currentTrip,"pickup",s.dropoff);
  const validDropoffs=ridesharePointChoices(currentTrip,"dropoff",s.pickup);
  const maxBookableSeats=rideshareSeatLimit(currentTrip,currentDetail?.maxSeatsPerBooking);
  const canReview=!!segment&&!!currentTrip&&validRideshareSeatCount(s.seats,maxBookableSeats);
  const offerStillCurrent=rideshareOfferMatches(s.trip,currentTrip,s.pickup,s.dropoff,s.seats,currentDetail?.maxSeatsPerBooking);
  const offerKey=rideshareOfferKey(s.trip,segment,s.seats);
  const terms=offerKey!==null&&approvedKey===offerKey;
  const total = (trip?.seatPrice ?? 0) * s.seats;
  const firstName = trip?.driverName.split(" ")[0] ?? "Driver";

  function chooseRoute(from:string,to:string) {
    setApprovedKey(null);
    patch({from,to,tripId:null,trip:null,pickup:null,dropoff:null,seats:1});
  }
  function chooseDate(newDate:string) {
    setApprovedKey(null);
    patch({date:newDate,tripId:null,trip:null,pickup:null,dropoff:null,seats:1});
  }
  function chooseTrip(t:RideshareDriverTrip) {
    const chosen=defaultRideshareSegment(t,s.from,s.to);
    setApprovedKey(null);
    patch({tripId:t.tripId,trip:t,pickup:chosen?.pickup.label??null,dropoff:chosen?.dropoff.label??null,seats:1});
  }

  async function slideToPay() {
    if (s.orderId) { router.push("/orders/"+s.orderId); return; }
    if (!trip || !segment || !offerStillCurrent || !terms || busy || paymentInFlight.current) return;
    paymentInFlight.current=true;
    setBusy(true); setError(null);
    try {
      const { order, repeated } = await api.carpoolBook(trip.tripId, s.seats, segment.pickup.label, trip.seatPrice, segment.dropoff.label, { pickupStopId:segment.pickup.id, dropoffStopId:segment.dropoff.id });
      // A server-created seat hold has its own order. Preserve it before initiating the existing checkout.
      patch({orderId:order.id,trip,pickup:segment.pickup.label,dropoff:segment.dropoff.label});
      const next=rideshareHoldNextStep(order,total,!!repeated);
      if (next!=="pay-new") {
        router.push("/orders/"+order.id+(next==="open-checkout"?"/pay":""));
        return;
      }
      const paid = await payForOrder(order.id, pay, total, user?.phone ?? null);
      if (paid === "redirect") return;
      if (paid !== "paid") { router.push("/orders/"+order.id+"/pay"); return; }
      setOrderStage("Shop");
      setSeatStatus("paid");
      patch({ step: "booked", orderId: order.id, pin: order.pin_code ?? null });
    } catch (e) {
      setError(errorMessage(e));
    } finally { setBusy(false); paymentInFlight.current=false; }
  }

  async function finishRating(skip: boolean) {
    if (!skip && s.orderId && rating > 0) await api.rateOrder(s.orderId, { rating, ...(praise.length ? { comment: praise.join(" · ") } : {}) }).catch(() => undefined);
    setRating(0); setPraise([]); setApprovedKey(null);
    setS({ ...START, from: s.from, to: s.to });
  }

  const back = BACK[s.step];
  useRegisterNavBack(!!back && !(s.step==="checkout"&&s.orderId) && !searchOpen && !pointSheet && !dateSheet, () => back && patch({ step: back }));

  const action: NavPrimaryAction | null = useMemo(() => {
    if (searchOpen || pointSheet || dateSheet) return null;
    switch (s.step) {
      case "home": return selected ? { label: "See route", sublabel: selected.from+" → "+selected.to, onClick: () => { chooseDate(plusDays(0)); patch({step:"route"}); } } : null;
      case "route":
        if (trip) return { label: "Choose seats", sublabel: "Route departs "+kampalaTime(trip.departAt)+" · "+trip.driverName, disabled:!segment||maxBookableSeats===0, onClick: () => patch({ step: "seats", trip, seats:1 }) };
        if (currentDetail?.nextTrip) { const next = currentDetail.nextTrip; return { label: "See "+relDay(dayOfIso(next.departAt))+" trip", onClick: () => chooseDate(dayOfIso(next.departAt)) }; }
        return null;
      case "seats": return trip ? { label: "Continue", sublabel: s.seats+" seat"+(s.seats===1?"":"s")+" · "+ugx(total), disabled:!canReview, onClick: () => { setApprovedKey(null); patch({step:"checkout",trip}); } } : null;
      case "checkout":
        if (s.orderId) return {label:"Open seat hold",busy,disabled:busy,onClick:()=>router.push("/orders/"+s.orderId)};
        if (!offerStillCurrent) return routeLoaded ? {label:"Review current trips",onClick:()=>patch({step:"route"})} : null;
        return { label: "Pay", detail: ugx(total)+" seat fare · "+(pay==="wallet"?"Wallet":"Mobile Money"), confirmation: true, confirmationLabel: "Slide to pay", disabled: !terms || !trip, busy, onClick: slideToPay };
      case "booked": return { label: "Track trip", icon: Navigation, companion: { label: "Receipt", onClick: () => { if (s.orderId) router.push(`/receipt/${s.orderId}`); } }, onClick: () => patch({ step: "tracking" }) };
      case "tracking": return { label: "Trip details", companion: { label: "Share trip", onClick: () => { void navigator.share?.({ title: "My Peebee trip", text: `${s.from} → ${s.to} with ${trip?.driverName ?? "Peebee"}` }).catch(() => undefined); } }, onClick: () => { if (s.orderId) router.push(`/orders/${s.orderId}`); } };
      case "rate": return { label: "Done", icon: Check, companion: { label: "Skip", onClick: () => void finishRating(true) }, onClick: () => finishRating(false) };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, selected, trip, currentDetail, routeLoaded, maxBookableSeats, canReview, segment, offerStillCurrent, total, pay, terms, busy, searchOpen, pointSheet, dateSheet, rating, praise]);
  useRegisterNavPrimaryAction(action);

  // Sync live order stage immediately on entering booked/tracking and poll every 10s so status is never fabricated.
  useEffect(() => {
    if ((s.step !== "tracking" && s.step !== "booked") || !s.orderId) return;
    const id = s.orderId;
    let live = true;
    const sync = () => {
      api.getOrder(id).then((o) => {
        if (!live) return;
        const stage = String(o.order?.stage ?? "");
        setOrderStage(stage || null);
        if (["Handover", "Settle"].includes(stage)) patch({ step: "rate" });
      }).catch(() => undefined);
      api.carpoolMySeats(id).then((r) => {
        if (!live) return;
        const hold = r.holds?.[0];
        if (hold?.status) setSeatStatus(hold.status);
      }).catch(() => undefined);
    };
    sync();
    const timer = window.setInterval(sync, 10_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [s.step, s.orderId, patch]);

  return (
    <div className="rfx">
      {s.step === "home" && <RoutesHome routes={routes} selectedKey={selected?.key ?? null} onSelect={(r) => { if (selected?.key === r.key) {chooseDate(plusDays(0));patch({step:"route"});} else chooseRoute(r.from,r.to); }} onSearch={() => setSearchOpen(true)} />}
      {s.step === "route" && s.from && s.to && <RoutePage from={s.from} to={s.to} date={date} detail={currentDetail} tripId={s.tripId} pickup={s.pickup} dropoff={s.dropoff}
        onDate={chooseDate} onPickDate={() => setDateSheet(true)} onTrip={chooseTrip}
        onPoint={setPointSheet} canChoosePoints={!!currentTrip}
        onFollow={async (follow, notifyOn) => { if (!s.from || !s.to) return; setDetail((d) => d ? { ...d, following: follow, notifyOn: notifyOn ?? d.notifyOn } : d); await api.rideshareFollow(s.from, s.to, follow, notifyOn).catch((e) => setError(errorMessage(e))); }} />}
      {s.step === "seats" && trip && segment && <SeatsStep trip={trip} seats={s.seats} maxSeats={maxBookableSeats} pickup={segment.pickup.label} dropoff={segment.dropoff.label} fullRoute={segment.fullRoute} onSeats={(n) => {setApprovedKey(null);patch({ seats: n });}} />}
      {s.step === "seats" && (!trip||!segment) && <><Head title="Your trip" /><div className="rfx-card" role="status">{routeLoaded ? <><p>This trip or stop selection is no longer available. Choose a current trip and stops.</p><button type="button" className="rfx-btn" onClick={()=>patch({step:"route"})}>Review current trips</button></> : "Checking current trip and seats…"}</div></>}
      {s.step === "checkout" && s.orderId && <><Head title="Seat hold" /><div className="rfx-card" role="status"><h2 className="rfx-h2">Your seat hold has an order</h2><p className="rfx-s">Open the saved order to confirm seat availability, payment status and any remaining payment. Do not create a second hold to retry.</p><button type="button" className="rfx-btn" disabled={busy} onClick={()=>router.push("/orders/"+s.orderId)}>Open seat hold</button></div></>}
      {s.step === "checkout" && !s.orderId && !offerStillCurrent && <><Head title="Checkout" /><div className="rfx-card" role="status">{routeLoaded ? <><p>Trip, stops, fare or available quantity may have changed. Review the current offer before placing a hold.</p><button type="button" className="rfx-btn" onClick={()=>patch({step:"route"})}>Review current trips</button></> : "Checking current trip and fare…"}</div></>}
      {s.step === "checkout" && !s.orderId && trip && segment && offerStillCurrent && (
        <>
          <Head title="Checkout" />
          <PayWith value={pay} onChange={setPay} phone={user?.phone} />
          <div className="rfx-card">
            <div className="rfx-row" style={{ marginBottom: 8 }}>
              {trip.vehiclePhoto ? <img src={trip.vehiclePhoto} alt="" style={{ width: 56, height: 56, borderRadius: 16, objectFit: "cover" }} /> : <IcoChip icon={Car} />}
              <div className="rfx-sp"><div className="rfx-t">Rideshare · {s.seats} seat{s.seats === 1 ? "" : "s"}</div><div className="rfx-s">{segment.pickup.label} → {segment.dropoff.label} · Route departs {relDay(dayOfIso(trip.departAt))} {kampalaTime(trip.departAt)}</div></div>
            </div>
            <Kv k={`${s.seats} × ${ugx(trip.seatPrice)}`} v={ugx(total)} />
            <Kv k="Seat fare total" v={ugx(total)} total />
            <p className="rfx-s">This is the listed seat fare, not a confirmed seat hold. {!segment.fullRoute&&"Stop-specific pickup and arrival times are not published."}</p>
          </div>
          <BeforeYouPay>
            <B4Row icon={Armchair} title="Seat belt for every seat" right={<OkTick on label="Seat belt for every seat" />} />
            <B4Row icon={Luggage} title="1 small bag per seat" right={<OkTick on label="1 small bag per seat" />} />
            <B4Row icon={FileText} title="I agree to the ride rules" right={<Toggle on={terms} onChange={(on)=>setApprovedKey(on?offerKey:null)} label="I agree to the ride rules" />} />
          </BeforeYouPay>
        </>
      )}
      {s.step === "booked" && trip && (
        <>
          <Success icon={Check} title={seatStatus==="paid"&&orderStage!=="Cancelled" ? "Seats booked" : orderStage==="Cancelled"||seatStatus==="cancelled" ? "Seat cancelled" : "Checking seat status"} sub={`${relDay(dayOfIso(trip.departAt))} · ${kampalaTime(trip.departAt)} · Route departure; check pickup instructions`} />
          {s.pin && <div className="rfx-card rfx-center"><div className="rfx-s" style={{ marginBottom: 10 }}>Trip completion PIN</div><div className="rd-pin">{s.pin.split("").map((d, i) => <span key={i}>{d}</span>)}</div></div>}
          <div className="rfx-card">
            <RouteBox a={s.pickup ?? trip.pickup} b={s.dropoff ?? trip.dropoff} right={<span />} />
            <div style={{ height: 12 }} />
            <div className="rd-drv"><Avatar src={trip.driverPhoto} name={trip.driverName} /><div className="rfx-sp"><div className="rfx-t">{trip.driverName}</div><div className="rfx-s">{trip.vehicleName} · {s.seats} seat{s.seats === 1 ? "" : "s"}</div></div>{trip.plate && <span className="rd-plate">{trip.plate}</span>}</div>
          </div>
        </>
      )}
      {s.step === "tracking" && trip && (() => {
        const st = orderStage ?? "";
        const isCancelled = st === "Cancelled";
        const isPickedUp = st === "PickedUp";
        const isArrived = st === "Arrived";
        const isEnRouteToPickup = st === "Deliver";
        const isScheduled = !!orderStage && !isCancelled && !isPickedUp && !isArrived && !isEnRouteToPickup;
        const badgeText = !orderStage ? "Checking trip status" : isCancelled
          ? "Cancelled"
          : isPickedUp
            ? "On the way to drop-off"
            : isArrived
              ? "Driver at pick-up"
              : isEnRouteToPickup
                ? "Driver heading to pick-up"
                : `Route scheduled · ${relDay(dayOfIso(trip.departAt))} ${kampalaTime(trip.departAt)}`;
        return (
        <>
          <div className="rd-map" style={{ height: 300 }}>
            <MapArt height={300} kind="ride" />
            <span className="rfx-pill glass" style={{ position: "absolute", left: 12, top: 12 }}>
              <span className="rfx-dot" />{badgeText}
            </span>
          </div>
          <div className="rfx-card">
            <div className="rd-drv">
              <Avatar src={trip.driverPhoto} name={trip.driverName} lg />
              <div className="rfx-sp"><div className="rfx-t">{trip.driverName}</div><div className="rfx-s" style={{ whiteSpace: "nowrap" }}>{trip.vehicleName}{trip.rating ? ` · ★ ${trip.rating.toFixed(1)}` : ""}</div></div>
              <button type="button" className="rfx-ico sm grey" aria-label={`Message ${firstName}`} onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?chat=1`); }}><MessageCircle size={20} aria-hidden /></button>
              <button type="button" className="rfx-ico sm" aria-label={`Call ${firstName}`} onClick={() => { if (s.orderId) router.push(`/orders/${s.orderId}?call=1`); }}><Phone size={20} aria-hidden /></button>
            </div>
            <div style={{ height: 14 }} />
            {isCancelled ? (
              <p className="rfx-s">This RideShare seat was cancelled. Open trip details to check any refund and its status.</p>
            ) : (
              <>
                {seatStatus === "payment_pending" && <p className="rfx-s" style={{ marginBottom: 8 }}>Payment is still confirming — your seat remains held.</p>}
                {orderStage && <div className="rd-prog">
                  <div className={cx("n", isScheduled ? "on" : "done")}><i><Clock size={16} aria-hidden /></i>Scheduled</div>
                  <div className={cx("l", !isScheduled && "done")} />
                  <div className={cx("n", (isEnRouteToPickup || isArrived) ? "on" : isPickedUp ? "done" : "")}><i><Check size={16} aria-hidden /></i>{isArrived ? "At pick-up" : "Board"}</div>
                  <div className={cx("l", isPickedUp && "done")} />
                  <div className={cx("n", isPickedUp ? "on" : "")}><i><Car size={16} aria-hidden /></i>On trip</div>
                </div>}
              </>
            )}
          </div>
          <RouteBox a={s.pickup ?? trip.pickup} b={s.dropoff ?? trip.dropoff} right={<Pill tone="gold">{s.seats} seat{s.seats === 1 ? "" : "s"}</Pill>} />
        </>
        );
      })()}
      {s.step === "rate" && trip && (
        <>
          <Success icon={Flag} title="You arrived" sub={`${s.dropoff ?? trip.dropoff} · Paid ${ugx(total)}`} />
          <div className="rfx-card" style={{ textAlign: "center" }}>
            <div className="rfx-row" style={{ justifyContent: "center" }}><Avatar src={trip.driverPhoto} name={trip.driverName} lg /><div style={{ textAlign: "left" }}><div className="rfx-t">Rate {firstName}</div><div className="rfx-s">Rideshare · {s.seats} seat{s.seats === 1 ? "" : "s"}</div></div></div>
            <div className="rd-stars" style={{ marginTop: 16 }} role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n === 1 ? "" : "s"}`} onClick={() => setRating(n)}><Star size={44} style={{ color: n <= rating ? "var(--rfx-gold)" : "var(--rfx-line)", fill: n <= rating ? "var(--rfx-gold)" : "none" }} aria-hidden /></button>)}
            </div>
          </div>
          <div className="rfx-grid g2">
            {["Safe driving", "On time", "Clean car", "Friendly"].map((p) => <button key={p} type="button" aria-pressed={praise.includes(p)} className={cx("rfx-choice", praise.includes(p) && "on")} onClick={() => setPraise((x) => x.includes(p) ? x.filter((y) => y !== p) : [...x, p])}>{p}</button>)}
          </div>
        </>
      )}
      {routeLoaded && routeLoadingError && ["route","seats","checkout"].includes(s.step) && !s.orderId && <div className="rfx-card" role="alert"><p>{routeLoadingError}</p><button type="button" className="rfx-btn" onClick={()=>setRouteRefresh(n=>n+1)}>Reload current trips</button></div>}
      <ErrorNote message={error} />
      {(s.step === "route" || s.step === "seats") && <PracticeVehiclePhotoCredits />}

      {searchOpen && <SearchSheet routes={routes ?? []} from={s.from ?? ""} onClose={() => setSearchOpen(false)} onPick={(r) => { chooseRoute(r.from,r.to); setSearchOpen(false); }} />}
      {pointSheet && currentDetail && currentTrip && (
        <Sheet title={pointSheet === "pickup" ? "Pick-up point" : "Drop-off point"} icon={MapPin} onClose={() => setPointSheet(null)}>
          <PickList items={pointSheet === "pickup" ? validPickups : validDropoffs} value={(pointSheet === "pickup" ? s.pickup : s.dropoff) ?? ""} onPick={(v) => { setApprovedKey(null);patch(pointSheet === "pickup" ? { pickup: v } : { dropoff: v }); setPointSheet(null); }} />
        </Sheet>
      )}
      {dateSheet && (
        <Sheet title="Pick a date" icon={CalendarDays} onClose={() => setDateSheet(false)}>
          <div className="rfx-grid g3">
            {Array.from({ length: 12 }, (_, i) => plusDays(i)).map((d) => <button key={d} type="button" className={cx("rfx-choice", d === date && "on")} onClick={() => { chooseDate(d); setDateSheet(false); }}>{relDay(d)}<small>{dayLong(d).split(" ").slice(1).join(" ")}</small></button>)}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function RouteCard({ r, on, tag, onClick }: { r: RideshareRouteSummary; on: boolean; tag?: string; onClick: () => void }) {
  return (
    <button type="button" className={cx("rr-card rr-row", on && "on")} aria-pressed={on} onClick={onClick}>
      {tag && <span className="rr-tag">{tag}</span>}
      <div className="rr-rtop"><OD a={r.from} b={r.to} /><b className="rr-price">{ugx(r.price)}</b></div>
      <div className="rr-rbot"><div className="rr-meta"><span><Clock size={14} aria-hidden />{whenLabel(r.nextDepartAt)}</span><i className="rr-sep" /><span><CalendarDays size={14} aria-hidden />{r.tripsPerWeek} trips/wk</span></div><small className="rr-pf">per seat</small></div>
    </button>
  );
}

function RoutesHome({ routes, selectedKey, onSelect, onSearch }: { routes: RideshareRouteSummary[] | null; selectedKey: string | null; onSelect: (r: RideshareRouteSummary) => void; onSearch: () => void }) {
  const popular = routes?.filter((r) => !r.upcountry) ?? [];
  const upcountry = routes?.filter((r) => r.upcountry) ?? [];
  return (
    <>
      <Head title="Rideshare" right={<Pill icon={Users}>Shared seats</Pill>} />
      <button type="button" className="rr-search" onClick={onSearch} aria-label="Search routes by from and to"><Search size={22} aria-hidden /><span className="rr-ft"><b>From</b><i /><b>To</b></span></button>
      {routes === null && <div className="rr-rows"><div className="rfx-skel" style={{ height: 96 }} /><div className="rfx-skel" style={{ height: 96 }} /><div className="rfx-skel" style={{ height: 96 }} /></div>}
      {popular.length > 0 && (
        <div className="rr-grp">
          <SecHead title="Popular routes" />
          <div className="rr-rows">{popular.map((r, i) => <RouteCard key={r.key} r={r} on={r.key === selectedKey} tag={i === 0 ? "Most trips" : undefined} onClick={() => onSelect(r)} />)}</div>
        </div>
      )}
      {upcountry.length > 0 && (
        <div className="rr-grp">
          <SecHead title="Upcountry" />
          <div className="rr-rows">{upcountry.map((r) => <RouteCard key={r.key} r={r} on={r.key === selectedKey} onClick={() => onSelect(r)} />)}</div>
        </div>
      )}
      {routes?.length === 0 && <div className="rfx-card rr-empty"><span className="rr-empty-ico"><Route size={44} aria-hidden /></span><h2>No routes yet</h2></div>}
    </>
  );
}

function SearchSheet({ routes, from: initialFrom, onClose, onPick }: { routes: RideshareRouteSummary[]; from: string; onClose: () => void; onPick: (r: RideshareRouteSummary) => void }) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState("");
  const match = (a: string, q: string) => !q.trim() || a.toLowerCase().includes(q.trim().toLowerCase());
  const list = routes.filter((r) => match(r.from, from) && match(r.to, to));
  return (
    <Sheet title="Find a route" icon={Search} onClose={onClose}>
      <div className="rr-fromto">
        <div className="ln"><i /><b /><i className="sq" /></div>
        <div className="rfx-sp" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <input className="rfx-field grey" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="From" aria-label="From" />
          <input className="rfx-field grey" value={to} onChange={(e) => setTo(e.target.value)} placeholder="To" aria-label="To" />
        </div>
        <button type="button" className="rfx-ico sm grey" aria-label="Swap" onClick={() => { setFrom(to); setTo(from); }}><RotateCcw size={20} aria-hidden /></button>
      </div>
      <div>
        <span className="rfx-label">{from.trim() ? `Routes from ${from.trim()}` : "All routes"}</span>
        <div className="rr-list">
          {list.map((r) => (
            <button key={r.key} type="button" className="rr-loc" onClick={() => onPick(r)}>
              <IcoChip icon={Route} tone="grey" />
              <div className="rfx-sp"><div className="rfx-t" style={{ fontSize: 15 }}>{r.from} → {r.to}</div><div className="rfx-s" style={{ fontSize: 13 }}>{r.tripsPerWeek} trips/wk · next {whenLabel(r.nextDepartAt)}</div></div>
              <b className="rr-amt">{ugx(r.price)}</b>
            </button>
          ))}
          {list.length === 0 && <p className="rfx-s">No routes match yet.</p>}
        </div>
      </div>
    </Sheet>
  );
}

function RoutePage({ from, to, date, detail, tripId, pickup, dropoff, onDate, onPickDate, onTrip, onPoint, onFollow, canChoosePoints }: {
  from: string; to: string; date: string; detail: RideshareRouteDetail | null; tripId: string | null; pickup: string | null; dropoff: string | null;
  onDate: (d: string) => void; onPickDate: () => void; onTrip: (t: RideshareDriverTrip) => void; onPoint: (p: "pickup" | "dropoff") => void;
  onFollow: (follow: boolean, notifyOn?: string) => void; canChoosePoints:boolean;
}) {
  const chips = [plusDays(0), plusDays(1), plusDays(2)];
  const loaded = detail && detail.from.toLowerCase() === from.toLowerCase() && detail.to.toLowerCase() === to.toLowerCase() && detail.date === date;
  const custom = !chips.includes(date);
  return (
    <>
      <div className="rfx-row"><h1 className="page-title rd-h1 rfx-sp rr-title">{from} <ArrowRight size={24} aria-hidden /> {to}</h1>{detail && <Pill icon={Users}>{detail.drivers} driver{detail.drivers === 1 ? "" : "s"}</Pill>}</div>
      <div className="rr-fit rr-route-days" role="radiogroup" aria-label="Day">
        {chips.map((d) => <button key={d} type="button" role="radio" aria-checked={d === date} className={cx("rfx-chip", d === date && "on")} onClick={() => onDate(d)}>{relDay(d)}</button>)}
        <button type="button" className={cx("rfx-chip", custom && "on")} onClick={onPickDate}><CalendarDays size={16} aria-hidden />{custom ? dayShort(date) : "Pick date"}</button>
      </div>
      {!loaded && <><div className="rfx-skel" style={{ height: 120 }} /><div className="rfx-skel" style={{ height: 150 }} /></>}
      {loaded && detail.trips.length > 0 && (
        <>
          <div className="rfx-card rr-stops">
            <button type="button" className="rr-stop" disabled={!canChoosePoints} onClick={() => onPoint("pickup")}><span className="rr-dot a" /><div className="rfx-sp"><small>Pick-up point</small><b>{pickup ?? "Select trip pickup"}</b></div><ChevronDown size={20} aria-hidden /></button>
            <button type="button" className="rr-stop" disabled={!canChoosePoints} onClick={() => onPoint("dropoff")}><span className="rr-dot b" /><div className="rfx-sp"><small>Drop-off point</small><b>{dropoff ?? "Select trip drop-off"}</b></div><ChevronDown size={20} aria-hidden /></button>
          </div>
          <div className={cx("rr-follow", detail.following && "on")}>
            <IcoChip icon={Bell} />
            <div className="rfx-sp"><div className="rfx-t" style={{ fontSize: 15 }}>Follow route</div><div className="rfx-s" style={{ fontSize: 13 }}>Alerts when trips are posted</div></div>
            <Toggle on={detail.following} onChange={(v) => onFollow(v)} label="Follow route" />
          </div>
          <p className="rfx-s">Stops belong to the selected trip. Changing driver resets stop choices to the requested route. Times below are route departures, not stop-specific pickup times.</p>
          <SecHead title="Regular drivers" right={`${relDay(date)} · ${dayShort(date)}`} />
          {detail.trips.map((t) => (
            <button key={t.tripId} type="button" className={cx("rd-trip rr-drv", t.tripId === tripId && "on")} aria-pressed={t.tripId === tripId} disabled={t.seatsLeft === 0} onClick={() => onTrip(t)}>
              <div className="rfx-row"><div className="rd-time">{kampalaTime(t.departAt)}<small>Route departs {t.schedule ?? ""}</small></div><div className="rfx-sp" /><div className="rd-price">{ugx(t.seatPrice)}<small>per seat</small></div></div>
              <div className="rfx-row"><Avatar src={t.driverPhoto} name={t.driverName} /><div className="rfx-sp"><div className="rfx-t">{t.driverName}</div><div className="rfx-s rr-car">{t.vehicleName}{t.rating ? ` · ★ ${t.rating.toFixed(1)}` : ""}</div></div>{t.vehiclePhoto && <img className="rd-vimg" src={t.vehiclePhoto} alt="" />}</div>
              <div className="rfx-row"><Seats free={t.seatsLeft} total={t.seatsTotal} /><span className="rfx-s">{t.seatsLeft} seat{t.seatsLeft === 1 ? "" : "s"} left</span><span className="rfx-sp" /><ChevronRight size={20} aria-hidden /></div>
            </button>
          ))}
        </>
      )}
      {loaded && detail.trips.length === 0 && (
        <>
          <div className="rfx-card rr-empty">
            <span className="rr-empty-ico"><Route size={44} aria-hidden /></span>
            <h2>No trips on {dayShort(date)}</h2>
            {detail.nextTrip && <span className="rfx-s">Next trip · {dayLong(dayOfIso(detail.nextTrip.departAt))} · {new Date(detail.nextTrip.departAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Kampala" })}</span>}
            <div className="rfx-grid g2" style={{ width: "100%", marginTop: 8 }}>
              <button type="button" className={cx("rfx-btn", detail.following && "on")} aria-pressed={detail.following} onClick={() => onFollow(!detail.following)}><Bell size={20} aria-hidden />{detail.following ? "Following" : "Follow route"}</button>
              <button type="button" className="rfx-btn primary" aria-pressed={detail.notifyOn === date} onClick={() => onFollow(true, date)}><Bell size={20} aria-hidden />{detail.notifyOn === date ? "We'll notify you" : "Notify me"}</button>
            </div>
          </div>
          {detail.nextTrip && (
            <button type="button" className="rfx-card rr-next" onClick={() => onDate(dayOfIso(detail.nextTrip!.departAt))}>
              <div className="rd-time">{kampalaTime(detail.nextTrip.departAt)}<small>{dayShort(dayOfIso(detail.nextTrip.departAt))}</small></div>
              <div className="rfx-sp"><div className="rfx-t">{detail.nextTrip.driverName}</div><div className="rfx-s">{detail.nextTrip.vehicleName}{detail.nextTrip.rating ? ` · ★ ${detail.nextTrip.rating.toFixed(1)}` : ""} · {detail.nextTrip.seatsLeft} seats left</div></div>
              {detail.nextTrip.vehiclePhoto && <img className="rd-vimg" src={detail.nextTrip.vehiclePhoto} alt="" />}
            </button>
          )}
        </>
      )}
    </>
  );
}

function SeatsStep({ trip, seats, maxSeats, pickup, dropoff, fullRoute, onSeats }: { trip: RideshareDriverTrip; seats: number; maxSeats: number; pickup: string; dropoff: string; fullRoute:boolean; onSeats: (n: number) => void }) {
  const day = dayOfIso(trip.departAt);
  return (
    <>
      <Head title="Your trip" />
      <div className="rfx-card" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ position: "relative", height: 136 }}>
          {trip.vehiclePhoto ? <img src={trip.vehiclePhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <div className="rfx-skel" style={{ height: "100%", borderRadius: 0 }} />}
          <span className="rfx-pill glass" style={{ position: "absolute", left: 12, top: 12 }}><Clock size={14} aria-hidden />Route departs {relDay(day)} · {kampalaTime(trip.departAt)}</span>
          {trip.schedule && <span className="rfx-pill glass" style={{ position: "absolute", right: 12, top: 12 }}><Route size={14} aria-hidden />{trip.schedule}</span>}
        </div>
        <div style={{ padding: "14px 16px" }} className="rfx-row"><Avatar src={trip.driverPhoto} name={trip.driverName} lg /><div className="rfx-sp"><div className="rfx-t">{trip.driverName}</div><div className="rfx-s">{trip.vehicleName}{trip.rating ? ` · ★ ${trip.rating.toFixed(1)}` : ""}</div></div>{trip.plate && <span className="rd-plate">{trip.plate}</span>}</div>
      </div>
      <RouteBox a={pickup} b={dropoff} right={trip.durationMin&&fullRoute ? <Pill>~{trip.durationMin} min full route</Pill> : <span />} />
      {!fullRoute&&<p className="rfx-s">This is a segment of the trip. Stop-specific pickup and arrival times are not published.</p>}
      <div className="rfx-card">
        <div className="rfx-row" style={{ marginBottom: 12 }}><div className="rfx-sp"><div className="rfx-t">Seats</div><div className="rfx-s">{trip.seatsLeft} seat{trip.seatsLeft === 1 ? "" : "s"} left</div></div><Seats free={trip.seatsLeft} total={trip.seatsTotal} /></div>
        {maxSeats>0 ? <Stepper value={seats} label="seats" min={1} max={maxSeats} onChange={onSeats} /> : <p role="status">No seats are currently offered on this trip.</p>}
        {maxSeats>0 && seats>maxSeats && <p role="status">Your requested quantity is no longer available. Choose at most {maxSeats}.</p>}
      </div>
      <div className="rfx-card"><Kv k={`${seats} seat${seats === 1 ? "" : "s"} × ${ugx(trip.seatPrice)}`} v={ugx(seats * trip.seatPrice)} /><Kv k="Seat fare total" v={ugx(seats * trip.seatPrice)} total /></div>
    </>
  );
}
