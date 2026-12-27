"use client";

import { VIP_EXTRA_LABELS, ambulanceTransportStatus, type OrderRow, type RideStop } from "@peebee/shared";
import { CalendarClock, MessageCircle, Phone, Share2, ShieldCheck } from "lucide-react";
import { useChatDrawer } from "../../lib/chat-drawer";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useCalls } from "../../lib/calls-context";
import { formatUgx, stageLabel } from "../../lib/order-display";
import { rideProgress, whenLabel, toLocalInput } from "../../lib/ride-home";
import { RiderProfileModal } from "../RiderProfileModal";
import { scheduledCarNotice } from "../../lib/car-scheduled-notice";
import { downloadCalendarEvent } from "../../lib/booking-calendar";

type CarInfo = Awaited<ReturnType<typeof api.carBookingInfo>>;
type RiderFacts = { verified: boolean; vehicleInfo: string | null; rating: number | null };

/** Extra fields some order payloads carry (Peebee Car joins, practice mode). */
type CarFields = { car_plate?: string | null; car_make?: string | null; car_model?: string | null };

export function useRideTripDetails(order: OrderRow | null, refresh = 0) {
  const [carResult, setCarResult] = useState<{ key: string; car: CarInfo | null; known: boolean } | null>(null);
  const [riderResult, setRider] = useState<{ key: string; facts: RiderFacts } | null>(null);
  const orderId = order?.id ?? null;
  const riderId = order?.rider_id ?? null;
  // Practice reuses the order ID between bookings; scope cached details to the
  // assigned rider too so a previous Car cannot appear on the next Boda.
  const key = JSON.stringify([orderId, riderId]);
  const pollScheduled = !!carResult?.car?.scheduledFor && carResult.key === key && carResult.car.serviceGroup === "standard"
    && carResult.car.vehicleKind === "passenger" && ["Create", "Match", "Fund", "Shop", "Substitute", "Approve", "Deliver"].includes(order?.stage ?? "");
  const pollHire = order?.stage === "PickedUp" && carResult?.key === key && !!carResult.car?.hireHours;

  useEffect(() => {
    if (!orderId) return;
    let live = true;
    let loading = false;
    const load = () => {
      if (loading) return;
      loading = true;
      return api.carBookingInfo(orderId)
      .then((info) => { if (live) setCarResult({ key, car: info, known: true }); })
      .catch((error) => {
        if (live && error?.status === 404) setCarResult({ key, car: null, known: true });
        else if (live) setCarResult(previous => previous?.key === key && previous.car
          ? { ...previous, car: { ...previous.car, pickupWatch: undefined } } : previous);
      }).finally(() => { loading = false; });
    };
    void load();
    const timer = pollHire || pollScheduled ? window.setInterval(load, 15000) : undefined;
    return () => { live = false; window.clearInterval(timer); };
  }, [orderId, key, pollHire, pollScheduled, refresh, order?.stage]);

  // Riders who offered to take the ride have a public track record; others don't, and that's fine.
  useEffect(() => {
    if (!orderId || !riderId) return setRider(null);
    let live = true;
    api.getApplicantProfile(orderId, riderId)
      .then((p) => {
        if (!live) return;
        const ratings = p.reviews.map((r) => r.rating).filter((r) => Number.isFinite(r));
        setRider({ key, facts: { verified: p.verified, vehicleInfo: p.vehicleInfo, rating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null } });
      })
      .catch(() => live && setRider(null));
    return () => { live = false; };
  }, [orderId, riderId, key]);

  return { car: carResult?.key === key ? carResult.car : null, rider: riderResult?.key === key ? riderResult.facts : null, vehicleKnown: carResult?.key === key && carResult.known };
}

/** Customer-only: never include the cargo note in public trip sharing. */
export function MoveBookingSummary({ order, car }: { order: OrderRow; car: CarInfo | null }) {
  if (car?.vehicleKind !== "cargo") return null;
  const mv = car.move;
  const pickupTime = car.scheduledFor
    ? new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(car.scheduledFor))
    : "As soon as a driver is ready";
  const rows: Array<[string, string | null | undefined]> = [
    ["Vehicle", car.categoryName],
    ...(mv?.freight_stage ? [["Freight status", mv.freight_stage.replace(/_/g, " ")]] as Array<[string, string]> : []),
    ["Pickup", order.pickup_address || order.pickup_area],
    ["Destination", order.destination_address || order.destination_area],
    ["Pickup time (Uganda)", pickupTime],
    ...(mv?.declared_weight_kg ? [["Declared load", `${mv.declared_weight_kg} kg${mv.package_count ? ` · ${mv.package_count} pcs` : ""}`]] as Array<[string, string]> : []),
    ...(mv ? [["Helpers", mv.helpers_accepted ? `${mv.helpers_accepted} contracted (${formatUgx(Number(mv.helper_fare ?? 0))})` : "Customer arranges"]] as Array<[string, string]> : []),
    ...(mv && Number(mv.access_fare ?? 0) > 0 ? [["Access / stairs", formatUgx(Number(mv.access_fare))]] as Array<[string, string]> : []),
    ...(mv && Number(mv.revised_extras_fare ?? 0) > 0 ? [["Approved extras", formatUgx(Number(mv.revised_extras_fare))]] as Array<[string, string]> : []),
    ...(car.cargoDescription ? [["Cargo", car.cargoDescription]] as Array<[string, string]> : []),
    ["Agreed total", formatUgx(Number(mv?.total_agreed_fare ?? order.final_total ?? order.estimated_total ?? 0))],
    ...(mv?.loading_code && !mv.custody_active ? [["Sender loading code", mv.loading_code]] as Array<[string, string]> : []),
    ...(mv?.unloading_code && mv.custody_active ? [["Recipient unloading code", mv.unloading_code]] as Array<[string, string]> : []),
  ];
  return <section className="home-card" aria-label="Move booking details">
    <h2 className="mb-2 text-sm font-bold text-ink">Move freight details</h2>
    <dl className="space-y-1 text-sm">
      {rows.map(([label, value]) => value ? <div key={label} className="flex justify-between gap-3"><dt className="shrink-0 text-ink-500">{label}</dt><dd className="min-w-0 break-words text-right text-ink">{value}</dd></div> : null)}
    </dl>
  </section>;
}

export function VipBookingSummary({ order, car }: { order: OrderRow; car: CarInfo | null }) {
  const vehicleId = car?.vip?.vehicleId;
  const photoId = car?.vip?.photoIds[0];
  const [photo, setPhoto] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!vehicleId || !photoId) return;
    let active = true;
    let url: string | undefined;
    api.carVehiclePhotoBlob(vehicleId, photoId).then((blob) => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setPhoto({ id: photoId, url });
    }).catch(() => {});
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [vehicleId, photoId]);
  if (car?.serviceGroup !== "luxury") return null;
  const pickupTime = car.scheduledFor && Number.isFinite(Date.parse(car.scheduledFor))
    ? new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(car.scheduledFor))
    : "As soon as a driver is ready";
  const facts = [
    ["Reservation", car.vip ? car.vip.reserved ? "Chauffeur confirmed · vehicle reserved" : "Awaiting chauffeur acceptance" : null],
    ["Vehicle", car.categoryName], ["Pickup", order.pickup_address || order.pickup_area],
    ["Destination", order.destination_address || order.destination_area], ["Pickup time (Uganda)", pickupTime],
    ["Chauffeur hire", car.hireHours ? `${car.hireHours} h after the trip` : "Trip only"],
    ["Booked fare", formatUgx(Number(order.estimated_total ?? 0))],
    ["Private event note", car.eventNote],
    ["Assigned vehicle", [car.vehicleName, car.plate].filter(Boolean).join(" · ")],
    ["Passenger requirements", car.vip ? `${car.vip.requirements.passengers} passengers · ${car.vip.requirements.luggage} luggage pieces${car.vip.requirements.wheelchairAccessible ? " · wheelchair access" : ""}` : null],
    ["Equipment instructions", car.vip?.requirements.instructions],
    ...(car.vip?.extras.map((extra) => [`${VIP_EXTRA_LABELS[extra.kind]} × ${extra.quantity}`, formatUgx(extra.quantity * extra.unitPrice)]) ?? []),
  ];
  return <section className="home-card" aria-label="VIP booking details">
    <h2 className="mb-2 text-sm font-bold text-ink">VIP booking details</h2>
    {photo && photo.id === photoId && <img src={photo.url} alt="Assigned VIP vehicle" className="mb-3 h-36 w-full rounded-xl object-cover" />}
    <dl className="space-y-1 text-sm">
      {facts.map(([label, fact]) => fact ? <div key={label} className="flex justify-between gap-3"><dt className="shrink-0 text-ink-500">{label}</dt><dd className="min-w-0 break-words text-right text-ink">{fact}</dd></div> : null)}
    </dl>
    {car.vip?.reserved && car.scheduledFor && car.vip.plannedEndAt && order.stage !== "Cancelled" && <button type="button" className="mt-3 min-h-10 rounded-full bg-gold/15 px-4 text-sm font-bold" onClick={() => {
      if (car.scheduledFor && car.vip?.plannedEndAt) downloadCalendarEvent(new Date(car.scheduledFor), new Date(car.hire?.endsAt ?? car.vip.plannedEndAt), "VIP booking", "");
    }}>Add to calendar</button>}
  </section>;
}

/** Concept 3's live-trip card: who's coming, in what, and one-tap chat / call / share. */
export function RideTripCard({ order, car, rider, stops = [] }: { order: OrderRow; car: CarInfo | null; rider: RiderFacts | null; stops?: RideStop[] }) {
  const { openThread } = useChatDrawer();
  const { startCall } = useCalls();
  const [shared, setShared] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const extra = order as OrderRow & CarFields;
  const name = order.rider_name ?? car?.driverName ?? null;
  const firstName = name?.split(" ")[0] ?? null;
  const scheduled = car?.scheduledFor && new Date(car.scheduledFor).getTime() > Date.now() ? car.scheduledFor : null;
  const scheduledWatch = car?.scheduledFor && car.serviceGroup === "standard" && car.vehicleKind === "passenger"
    ? scheduledCarNotice(car, order.stage, !!order.rider_id) : null;
  const plate = car?.plate ?? extra.car_plate ?? null;
  const vehicle = car?.vehicleName ?? ([extra.car_make, extra.car_model].filter(Boolean).join(" ") || rider?.vehicleInfo || null);
  const awaitingPayment = !!order.rider_id && order.stage === "Match" && order.payment_rail === "escrow";
  const atStop = order.stage === "PickedUp" ? stops.find((s) => s.status === "arrived") : undefined;
  const status = car?.serviceGroup === "ambulance" ? ambulanceTransportStatus(order.stage, !!order.rider_id).title : atStop
    ? `At stop ${atStop.position}${atStop.area ? ` · ${atStop.area}` : ""}`
    : scheduledWatch?.detail
    ? scheduledWatch.label
    : scheduled
    ? `Scheduled · ${whenLabel(toLocalInput(new Date(scheduled)))}`
    : awaitingPayment
      ? `${firstName ?? "Your rider"} is matched · pay to start`
      : order.rider_id && order.stage === "Shop"
        ? `${firstName ?? "Your rider"} is confirmed · getting ready`
      : order.rider_id && order.eta_minutes != null && order.stage === "Deliver"
        ? `${firstName ?? "Your rider"} · ${order.eta_minutes} min away`
        : order.rider_id && firstName && order.stage === "Arrived"
          ? `${firstName} is here`
          : stageLabel(order.stage, order.type, true);
  const facts = [plate, vehicle, rider?.rating != null ? `★ ${rider.rating.toFixed(1)}` : null].filter(Boolean).join(" · ");
  const progress = rideProgress(order.stage);

  async function share() {
    const to = order.destination_area || order.destination_address?.split(",")[0] || "my destination";
    const link = order.share_token ? `${window.location.origin}/trip/${order.share_token}` : null;
    const text = `I'm on a Peebee ride${name ? ` with ${name}` : ""}${plate ? ` (${plate})` : ""} to ${to}.${link ? "" : ` Status: ${stageLabel(order.stage, order.type, true)}.`}`;
    try {
      if (navigator.share) {
        await navigator.share(link ? { text, url: link } : { text });
        return;
      }
      await navigator.clipboard?.writeText(link ? `${text} ${link}` : text);
      setShared("Trip details copied");
    } catch {
      /* the share sheet was dismissed */
    }
  }

  const btn = "ride-trip-card__btn flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-bold";
  return (
    <section aria-label="Your ride" aria-live="polite" className="ride-trip-card relative overflow-hidden rounded-[22px] p-3.5 pb-3">
      {/* Tapping who is coming opens their profile, with Call and Chat. */}
      <button type="button" disabled={!order.rider_id} aria-haspopup="dialog" onClick={() => setProfileOpen(true)} className="relative flex w-full items-center gap-3 text-left">
        <span className="ride-trip-card__avatar flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-extrabold">
          {scheduled ? <CalendarClock className="h-5 w-5" aria-hidden /> : (name ?? "P").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold text-ink">{name || scheduled || scheduledWatch?.detail ? status : "Finding your rider…"}</span>
          <span className="flex items-center gap-1 truncate text-xs text-ink-500">
            {rider?.verified && car?.serviceGroup !== "ambulance" && <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-green" aria-label="Verified" />}
            <span className="truncate">{facts || (order.destination_area ? `To ${order.destination_area}` : stageLabel(order.stage, order.type, true))}</span>
          </span>
        </span>
        {order.pin_code && <span className="shrink-0 rounded-full bg-gold/15 px-2 py-1 text-[10px] font-bold tracking-wider text-ink" aria-label={`Trip PIN ${order.pin_code}`}>PIN {order.pin_code}</span>}
      </button>
      {car?.serviceGroup === "ambulance" && <p className="mt-2 text-xs text-ink-500">General transport profile and ratings do not verify clinical qualifications or equipment.</p>}
      {scheduledWatch?.detail && <p className="mt-2 text-xs text-ink-500">{scheduledWatch.detail}</p>}
      {stops.length > 0 && (
        <ol className="relative mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5" aria-label={`${stops.length} stop${stops.length === 1 ? "" : "s"} on the way`}>
          {stops.map((s) => (
            <li
              key={s.position}
              className={`ride-stop-chip flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${s.status === "done" ? "is-done" : s.status === "arrived" ? "is-here" : ""}`}
            >
              <span className="ride-stop-chip__n" aria-hidden>{s.status === "done" ? "✓" : s.position}</span>
              <span className="max-w-[120px] truncate">{s.area ?? s.address ?? `Stop ${s.position}`}</span>
              <span className="sr-only">{s.status === "done" ? ", done" : s.status === "arrived" ? ", rider is here" : ", coming up"}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="relative mt-3 flex gap-2">
        {order.rider_id && (
          <>
            <button type="button" onClick={() => openThread({ type: "rider", id: order.rider_id! })} aria-label={`Chat with ${firstName ?? "your rider"}`} className={btn}><MessageCircle className="h-4 w-4" aria-hidden />Chat</button>
            <button type="button" onClick={() => startCall({ calleeId: order.rider_id!, orderId: order.id })} aria-label={`Call ${firstName ?? "your rider"} in the app`} className={btn}><Phone className="h-4 w-4" aria-hidden />Call</button>
          </>
        )}
        <button type="button" onClick={() => void share()} className={btn}><Share2 className="h-4 w-4" aria-hidden />Share trip</button>
      </div>
      <span className="absolute inset-x-0 bottom-0 h-[3px] ride-trip-card__track" role="progressbar" aria-label="Trip progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <span className="block h-full ride-gold-fill" style={{ width: `${progress * 100}%` }} />
      </span>
      {shared && <p role="status" className="relative mt-2 text-xs font-semibold text-ink-500">{shared}</p>}
      {profileOpen && order.rider_id && (
        <RiderProfileModal
          orderId={order.id}
          applicant={{ riderId: order.rider_id, riderName: name ?? "Your rider", distanceKm: null, outOfServiceRange: false, avgRating: rider?.rating ?? null, reviewCount: 0, recommendCount: 0, commentCount: 0, recentComments: [] }}
          onCall={() => startCall({ calleeId: order.rider_id!, orderId: order.id })}
          onChat={() => { setProfileOpen(false); openThread({ type: "rider", id: order.rider_id! }); }}
          onClose={() => setProfileOpen(false)}
        />
      )}
    </section>
  );
}
