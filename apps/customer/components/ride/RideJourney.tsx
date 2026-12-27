"use client";

import { ambulanceRequestedScope, ambulanceTransportStatus, rideArrivalPayment, type OrderDetail, type OrderRating } from "@peebee/shared";
import { Ambulance, Bike, Car, CheckCircle2, CreditCard, Crown, MapPin, Navigation, ReceiptText, Route, Smartphone, Truck, Wallet } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RideApplicants } from "./RideApplicants";
import { RideSearch } from "./RideSearch";
import { RideTimeFeeRecords } from "./RideTimeFeeRecords";
import { LiveTrackingMap } from "../LiveTrackingMap";
import { RateDeliveryCard } from "../RateDeliveryCard";
import { BottomDrawer } from "../BottomDrawer";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { formatUgx } from "../../lib/order-display";
import { api, errorMessage } from "../../lib/api";
import { vipRetainedAdjustmentReview, vipRetainedStatus } from "../../lib/vip-retained-review";
import { RideStopsList } from "./RideStopsList";
import { MoveBookingSummary, RideTripCard, VipBookingSummary, useRideTripDetails } from "./RideTripCard";
import { scheduledCarRecovery } from "../../lib/car-scheduled-notice";
import { ScheduledCarRecovery } from "./ScheduledCarRecovery";
import { MoveFreightHandover } from "./MoveFreightHandover";

/** The four things a rider-passenger cares about, in order. Everything before the rider is moving is "finding". */
export type RideMoment = "finding" | "ready" | "onway" | "here" | "riding" | "arrived";

export function rideMoment(stage: string, hasRider = false): RideMoment {
  switch (stage) {
    // Paid and matched, the rider has not set off yet: the ride is confirmed, nobody is being searched for any more.
    case "Shop": return hasRider ? "ready" : "finding";
    case "Deliver": return "onway";
    case "Arrived": return "here";
    case "PickedUp": return "riding";
    case "Handover":
    case "Settle": return "arrived";
    default: return "finding";
  }
}

const STEPS: RideMoment[] = ["ready", "onway", "here", "riding", "arrived"];

/**
 * A ride is not a shopping order: no timeline, no item lists, no breakdown.
 * One screen that says what is happening right now — on the way, here,
 * ride on, arrived — with the map, the rider, and the money only at the end.
 */
export function RideJourney({
  detail,
  busy,
  error,
  onComplete,
  onCashPaid,
  onCancel,
  onChanged,
  onRated,
  canCancel,
  onConfirmCancelSearch,
}: {
  detail: OrderDetail;
  busy: boolean;
  error: string | null;
  onComplete: (confirmChauffeurService?: boolean) => Promise<void>;
  onCashPaid: () => Promise<void>;
  onCancel: () => void;
  onChanged: () => void;
  onRated: (rating: OrderRating) => void;
  canCancel: boolean;
  /** Cancels a still-searching request on the server; resolves ok once it is cancelled. */
  onConfirmCancelSearch: () => Promise<{ ok: boolean; message?: string }>;
}) {
  const { order } = detail;
  const router = useRouter();
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [hireRefresh, setHireRefresh] = useState(0);
  const [adjusting, setAdjusting] = useState(false);
  const [adjustError, setAdjustError] = useState("");
  const [issue, setIssue] = useState("");
  const [recoveryAvailable, setRecoveryAvailable] = useState(false);
  const [replacement, setReplacement] = useState<Awaited<ReturnType<typeof api.offerVipReplacement>> | null>(null);
  const [recovering, setRecovering] = useState(false);
  const trip = useRideTripDetails(order, hireRefresh);
  const moment = rideMoment(order.stage, !!order.rider_id);
  const group = trip.car?.serviceGroup;
  const standardScheduled = !!trip.car?.scheduledFor && group === "standard" && trip.car?.vehicleKind === "passenger";
  const scheduledRecovery = scheduledCarRecovery(trip.car, order.stage, order.rider_id);
  const vipContract = Boolean(trip.car?.vip);
  const hire = trip.car?.hire;
  const adjustment = hire?.adjustment;
  const vipAdjustmentReview = vipContract && hire ? vipRetainedAdjustmentReview(hire) : null;
  const activeHire = moment === "riding" && hire?.startedAt && hire.endsAt;
  const moving = trip.car?.vehicleKind === "cargo";
  const structuredMove = moving && !!trip.car?.move;
  const Kind = group === "ambulance" ? "Ambulance" : group === "luxury" ? "Luxury ride" : moving ? "moving vehicle" : trip.car ? "Car" : trip.vehicleKnown ? "Boda" : "ride";
  const KindIcon = group === "ambulance" ? Ambulance : group === "luxury" ? Crown : moving ? Truck : trip.car ? Car : trip.vehicleKnown ? Bike : Route;
  const firstName = (order.rider_name ?? trip.car?.driverName ?? "").split(" ")[0] || null;
  const destination = order.destination_area || order.destination_address?.split(",")[0] || "your destination";

  const paid = detail.payments.some((p) => p.type === "collection" && p.status === "successful");
  const cash = order.payment_rail === "float";
  const arrivalPayment = rideArrivalPayment(detail);
  const fare = order.final_total ?? order.delivery_fee ?? order.estimated_total ?? null;
  const awaitingPay = moment === "finding" && !!order.rider_id && order.stage === "Match" && !cash && !paid;
  // A booking made for later keeps its pickup time; once the rider is moving the live stages take over.
  const scheduled = moment === "finding" ? trip.car?.scheduledFor ?? null : null;
  useEffect(() => {
    if (!vipContract || ["PickedUp", "Handover", "Settle", "Cancelled"].includes(order.stage)) return;
    let active = true;
    const load = () => api.vipRecoveryStatus(order.id).then(({ available }) => { if (active) setRecoveryAvailable(available); }).catch(() => {});
    void load();
    const timer = window.setInterval(load, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [order.id, order.stage, vipContract]);

  async function recover(action: "offer" | "approve" | "refund") {
    setRecovering(true); setAdjustError("");
    try {
      if (action === "offer") setReplacement(await api.offerVipReplacement(order.id));
      else {
        if (action === "approve" && replacement) await api.approveVipReplacement(order.id, replacement.offerId);
        if (action === "refund") await api.cancelUnavailableVip(order.id);
        setReplacement(null);
        setRecoveryAvailable(false);
        onChanged();
        setHireRefresh((n) => n + 1);
      }
    } catch (err) { setAdjustError(errorMessage(err)); }
    finally { setRecovering(false); }
  }

  let title: string;
  let sub: string | null;
  if (moment === "ready") {
    title = moving ? "Your truck is confirmed" : `Your ${Kind} is confirmed`;
    sub = `${firstName ?? (moving ? "Your driver" : "Your rider")} is getting ready to head to collection`;
  } else if (moment === "onway") {
    title = moving ? "Your truck is on the way" : `Your ${Kind} is on the way`;
    sub = [firstName, !standardScheduled && order.eta_minutes ? `~${order.eta_minutes} min away` : null].filter(Boolean).join(" · ") || null;
  } else if (moment === "here") {
    title = moving ? "Truck arrived for loading" : standardScheduled ? "Driver reported arrival" : "Your ride is here";
    sub = standardScheduled ? "Confirm the vehicle and driver at pickup." : firstName ? `${firstName} is at collection — verify manifest & loading` : "Your driver is waiting at collection";
  } else if (moment === "riding") {
    title = structuredMove ? "Move freight handover" : moving ? "Cargo in transit" : activeHire ? "Chauffeur service" : "Ride on…";
    sub = activeHire
      ? vipContract ? vipRetainedStatus(hire) : hire.driverConfirmedAt ? "Your chauffeur confirmed delivery. Please review the service."
        : hire.pausedUntil ? `Agreed break until ${new Date(hire.pausedUntil).toLocaleTimeString("en-UG", { timeZone: "Africa/Kampala", timeStyle: "short" })} EAT`
        : `Ends ${new Date(activeHire).toLocaleTimeString("en-UG", { timeZone: "Africa/Kampala", timeStyle: "short" })} EAT · ${Math.ceil(hire.remainingSeconds / 60)} min remaining`
      : `To ${destination}${order.eta_minutes ? ` · ~${order.eta_minutes} min` : ""}`;
  } else if (moment === "arrived") {
    title = structuredMove ? "Move handover" : moving ? "Move delivered" : hire ? order.stage === "Settle" ? "Chauffeur service complete" : "Chauffeur service confirmed" : "You’ve arrived!";
    sub = destination;
  } else if (awaitingPay) {
    title = trip.car?.vip?.reserved ? "Chauffeur confirmed · payment required" : `Pay to confirm your ${Kind}`;
    sub = firstName ? `${firstName} is matched` : "Your rider is matched";
  } else {
    title = scheduled ? moving ? "Move booked" : group === "luxury" ? "VIP request" : standardScheduled ? "Scheduled ride request" : "Ride booked" : `Finding your ${Kind}…`;
    sub = scheduled ? new Date(scheduled).toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }) : paid && !order.rider_id ? "Paid. Waiting for an eligible driver to accept" : "This usually takes a minute";
  }

  if (scheduledRecovery && !awaitingPay && moment !== "onway") {
    title = scheduledRecovery.title;
    sub = scheduledRecovery.detail;
  }
  if (group === "ambulance") {
    const transport = ambulanceTransportStatus(order.stage, !!order.rider_id);
    title = transport.title;
    sub = `${transport.detail}${awaitingPay ? " Review payment status separately." : ""}`;
  }
  const at = STEPS.indexOf(moment);

  const arrivalLabel = group === "ambulance" ? "Record transport arrival" : moving ? "CONFIRM UNLOADING" : hire ? activeHire ? "Confirm chauffeur service" : "Start chauffeur service" : "I’VE ARRIVED";
  useRegisterNavPrimaryAction(moment === "riding" ? structuredMove || (activeHire && !hire.driverConfirmedAt) ? null : {
    label: arrivalLabel, confirmation: true, confirmationLabel: arrivalLabel, closeToHome: !hire,
    disabled: busy || !order.pin_code, busy, onClick: async () => {
      if (hire) await onComplete(!!hire.driverConfirmedAt);
      else await onComplete();
      if (hire) setHireRefresh((n) => n + 1);
    },
  } : moment === "arrived" ? arrivalPayment.receiptAvailable ? {
    label: "View receipt", icon: ReceiptText, closeToHome: true, onClick: () => setReceiptOpen(true),
  } : cash ? {
    label: arrivalPayment.cashReported ? "Waiting for rider" : "I have Paid", icon: CheckCircle2, closeToHome: true,
    disabled: busy || arrivalPayment.cashReported, busy, onClick: onCashPaid,
  } : {
    label: "Check payment", icon: Wallet, closeToHome: true, disabled: busy, onClick: () => router.push(`/orders/${order.id}/pay`),
  } : null, 10);

  if (order.stage === "Cancelled") return <div className="ride-search"><header className="ride-search-heading"><h1>Ride cancelled</h1></header><Link href="/ride" className="flex min-h-14 items-center justify-center rounded-full bg-gold px-5 text-lg font-bold text-ink-gold">Back to rides</Link></div>;

  if (moment === "finding" && !order.rider_id && !scheduled && !trip.car?.vip) return <RideSearch
    key={order.id} detail={detail} label={Kind} icon={KindIcon} busy={busy} error={error}
    canCancel={canCancel} onConfirmCancel={onConfirmCancelSearch} onChanged={onChanged}
  />;


  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 pb-6 pt-5">
      <header className="space-y-3" aria-live="polite">
        {moment !== "finding" && (
          <ol className="flex gap-1.5" aria-label="Ride progress">
            {STEPS.map((s, i) => (
              <li key={s} aria-current={i === at ? "step" : undefined} className={`h-1.5 flex-1 rounded-full ${i <= at ? "ride-gold-fill" : "bg-[rgb(var(--surface-muted))]"}`} />
            ))}
          </ol>
        )}
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold">
            {moment === "arrived" ? <CheckCircle2 className="h-6 w-6" aria-hidden /> : moment === "riding" ? <Navigation className="h-6 w-6" aria-hidden /> : moment === "finding" && !awaitingPay ? (
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-gold border-t-transparent" aria-hidden />
            ) : <KindIcon className="h-6 w-6" aria-hidden />}
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight text-ink">{title}</h1>
            {sub && <p className="truncate text-sm text-ink-500">{sub}</p>}
          </div>
        </div>
      </header>

      {moment === "finding" && !order.rider_id && order.matching_mode === "customer_selects" && (
        <RideApplicants orderId={order.id} kind={Kind} onSelected={onChanged} />
      )}

      {awaitingPay && (
        <Link href={`/orders/${order.id}/pay`} className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-gold px-4 text-[15px] font-bold text-ink-gold">
          <Wallet className="h-5 w-5" aria-hidden /> Pay{fare != null ? ` ${formatUgx(fare)}` : ""}
        </Link>
      )}

      {(moment === "onway" || moment === "here" || moment === "riding") && <LiveTrackingMap order={order} events={detail.events} />}

      <MoveBookingSummary order={order} car={trip.car} />
      {structuredMove && <MoveFreightHandover key={order.id} orderId={order.id} orderStage={order.stage} assigned={!!order.rider_id} paymentConfirmed={paid} onChanged={() => { setHireRefresh((n) => n + 1); onChanged(); }} />}
      <VipBookingSummary order={order} car={trip.car} />
      {hire && !hire.startedAt && order.stage === "Handover" && <button type="button" disabled={busy} className="min-h-12 rounded-full bg-gold/15 px-4 font-bold" onClick={async () => {
        await onComplete(false);
        setHireRefresh((n) => n + 1);
      }}>Resume retained service</button>}
      {vipContract && recoveryAvailable && !["PickedUp", "Handover", "Settle"].includes(order.stage) && <section className="home-card space-y-3">
        <h2 className="font-bold">Chauffeur recovery</h2>
        {replacement && <p>Same class, equipment and fare. {replacement.startsAt ? `Requested pickup ${new Date(replacement.startsAt).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })} EAT.` : "Pickup as soon as the replacement accepts."}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={recovering} className="min-h-12 rounded-full bg-gold/15 px-4 font-bold" onClick={() => void recover(replacement ? "approve" : "offer")}>{replacement ? "Approve replacement request" : "Find a replacement"}</button>
          <button type="button" disabled={recovering} className="min-h-12 rounded-full bg-gold/15 px-4 font-bold" onClick={() => {
            if (window.confirm("Cancel this VIP request and return eligible funds to the original wallet?")) void recover("refund");
          }}>Cancel and request refund</button>
        </div>
        {adjustError && <p role="alert">{adjustError}</p>}
      </section>}
      {trip.car?.vip && moment === "here" && order.pin_code && <section className="home-card" aria-label="VIP pickup code">
        <h2 className="font-bold">Pickup code</h2>
        <p>Give this code to the assigned chauffeur when the passenger is in the verified vehicle.</p>
        <strong className="text-2xl tabular-nums">{order.pin_code}</strong>
      </section>}
      {trip.car?.vip && activeHire && !hire?.driverConfirmedAt && <section className="home-card space-y-3" aria-label="Chauffeur service changes">
        {adjustment ? <>
          <h2 className="font-bold">{adjustment.kind === "extension" ? "Chauffeur extension" : adjustment.kind === "break" ? "Requested break" : adjustment.kind === "early_end" ? "Early end" : "Service issue"}</h2>
          <p>{adjustment.reason}</p>
          {vipAdjustmentReview && <dl className="space-y-1 text-sm">
            <div className="flex flex-wrap justify-between gap-x-3"><dt>Current recorded end</dt><dd className="font-semibold">{vipAdjustmentReview.currentEnd ?? "Not available"}</dd></div>
            {adjustment.kind !== "dispute" && <div className="flex flex-wrap justify-between gap-x-3"><dt>Proposed service end</dt><dd className="font-semibold">{vipAdjustmentReview.proposedEnd ?? "Not available"}</dd></div>}
          </dl>}
          {vipAdjustmentReview && <p className="text-sm text-ink-500">{vipAdjustmentReview.note}</p>}
          {adjustment.status === "proposed" ? <>
            <p>{adjustment.kind === "extension" ? `${adjustment.duration_minutes} additional minutes · ${formatUgx(adjustment.amount)} from your Peebee Wallet` : adjustment.kind === "break" ? `Pause for ${adjustment.duration_minutes} minutes. Your paid service resumes after the break.` : `Unused service · ${formatUgx(adjustment.amount)} refund subject to Finance review`}</p>
            <div className="flex flex-wrap gap-2">
              {([true, false] as const).map((approve) => <button key={String(approve)} type="button" disabled={adjusting} className="min-h-12 rounded-full bg-gold/15 px-4 font-bold" onClick={async () => {
                setAdjusting(true); setAdjustError("");
                try {
                  await api.decideVipAdjustment(order.id, adjustment.id, { approve, amount: adjustment.amount });
                  setHireRefresh((n) => n + 1);
                } catch (err) { setAdjustError(errorMessage(err)); }
                finally { setAdjusting(false); }
              }}>{approve ? adjustment.kind === "extension" ? "Approve and pay" : adjustment.kind === "break" ? "Approve break" : "Agree to early end" : "Decline"}</button>)}
            </div>
          </> : !vipAdjustmentReview && <p>Awaiting Peebee review.</p>}
        </> : <form className="space-y-2" onSubmit={async (e) => {
          e.preventDefault(); setAdjusting(true); setAdjustError("");
          try {
            await api.proposeVipAdjustment(order.id, { kind: "dispute", reason: issue });
            setIssue(""); setHireRefresh((n) => n + 1);
          } catch (err) { setAdjustError(errorMessage(err)); }
          finally { setAdjusting(false); }
        }}>
          <label className="block font-bold">Report a service issue<input required maxLength={300} value={issue} onChange={(e) => setIssue(e.target.value)} className="mt-2 w-full rounded-xl p-3" /></label>
          <button type="submit" disabled={adjusting} className="min-h-12 rounded-full bg-gold/15 px-4 font-bold">Send to support</button>
        </form>}
        {adjustError && <p role="alert">{adjustError}</p>}
      </section>}
      {group === "ambulance" && <section className="home-card space-y-1" aria-label="Requested ambulance category">
        <p className="font-bold text-ink">{ambulanceRequestedScope(trip.car?.categoryName)}</p>
        <p className="text-xs text-ink-500">The requested category and app progress are not clinical or receiving-facility verification.</p>
      </section>}
      {scheduledRecovery && <ScheduledCarRecovery key={JSON.stringify([order.id, order.rider_id, order.stage])} orderId={order.id} driverId={order.rider_id}
        canChangeDriver={scheduledRecovery.canChangeDriver} canCancel={canCancel} onChanged={() => { setHireRefresh((n) => n + 1); onChanged(); }} />}
      {(order.rider_id || scheduled) && moment !== "arrived" && (
        <RideTripCard order={order} car={trip.car} rider={trip.rider} stops={detail.rideStops ?? []} />
      )}

      {moment !== "arrived" && (
        <section className="flex items-start gap-3 px-1" aria-label="Your trip">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden />
          <div className="min-w-0 space-y-1 text-sm">
            <p className="truncate text-ink-500">{order.pickup_area ?? "Pickup"}</p>
            {(detail.rideStops?.length ?? 0) > 0 && <RideStopsList stops={detail.rideStops!} />}
            <p className="truncate font-semibold text-ink">{destination}</p>
          </div>
        </section>
      )}

      {moment === "arrived" && (
        <>
          <section className="home-card space-y-1 text-center" aria-label="Fare">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
              {arrivalPayment.noCharge ? "No payment due" : arrivalPayment.receiptAvailable ? "Paid" : arrivalPayment.cashReported ? "Awaiting rider confirmation" : cash ? "To pay" : "Payment not confirmed"}
            </p>
            <p className="text-3xl font-bold tabular-nums text-ink">{fare != null ? formatUgx(fare) : "—"}</p>
            <p className="text-sm text-ink-500">
              {arrivalPayment.noCharge ? "Nothing to pay" : cash
                ? arrivalPayment.cashSettled ? "In cash to your rider" : arrivalPayment.cashReported ? "You reported paying cash to your rider" : `Hand the cash to ${firstName ?? "your rider"}`
                : arrivalPayment.digitalPaid ? arrivalPayment.method : "Check your payment status in the app"}
            </p>
            {arrivalPayment.digitalPaid && <p className="pt-2 text-sm text-ink-500">No cash to hand over</p>}
            <RideTimeFeeRecords fees={detail.timeFees} />
          </section>
          {order.stage === "Settle" && <section className="home-card"><RateDeliveryCard orderId={order.id} rating={detail.rating} onRated={onRated} /></section>}
        </>
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {canCancel && moment !== "arrived" && (
        <button type="button" onClick={onCancel} className="mx-auto block min-h-10 px-4 text-sm font-bold text-ink-500">Cancel ride</button>
      )}
      <BottomDrawer isOpen={receiptOpen && arrivalPayment.receiptAvailable} onClose={() => setReceiptOpen(false)} title="Trip receipt">
        <div className="space-y-4 text-[17px]">
          <div className="flex justify-center"><CheckCircle2 size={40} className="text-gold" aria-hidden /></div>
          <p className="text-center font-bold">{arrivalPayment.noCharge ? "No payment due" : "Paid"}</p>
          <p className="text-center text-3xl font-bold tabular-nums">{fare != null ? formatUgx(fare) : "—"}</p>
          <p className="flex items-center justify-center gap-2">{arrivalPayment.method === "Card" ? <CreditCard size={24} aria-hidden /> : arrivalPayment.method === "Mobile money" ? <Smartphone size={24} aria-hidden /> : <Wallet size={24} aria-hidden />}{arrivalPayment.method}</p>
          {!cash && arrivalPayment.collected !== fare && <p className="text-center text-sm text-ink-500">Amount collected: {formatUgx(arrivalPayment.collected)}</p>}
          <dl className="space-y-3"><div><dt className="text-sm text-ink-500">Pickup</dt><dd>{order.pickup_area || "Pickup location"}</dd></div><div><dt className="text-sm text-ink-500">Destination</dt><dd>{destination}</dd></div><div><dt className="text-sm text-ink-500">Ride reference</dt><dd className="break-all">{order.id}</dd></div></dl>
          <RideTimeFeeRecords fees={detail.timeFees} />
          <button type="button" onClick={() => setReceiptOpen(false)} className="flex min-h-14 w-full items-center justify-center rounded-full bg-gold px-5 font-bold text-ink-gold">Done</button>
        </div>
      </BottomDrawer>
    </div>
  );
}
