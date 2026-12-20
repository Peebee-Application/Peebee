"use client";

import type { OrderDetail } from "@peebee/shared";
import { CheckCircle2, Circle, LoaderCircle, MapPin, type LucideIcon } from "lucide-react";
import localFont from "next/font/local";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { canCancelSearch, searchCancelMoneyNote, searchSheetOutcome, type SearchSheetSource } from "../../lib/ride-search-cancel";
import { BottomDrawer } from "../BottomDrawer";
import { RideApplicants } from "./RideApplicants";

const roboto = localFont({ src: "../../lib/fonts/roboto/Roboto.ttf", display: "swap" });

/** How long "Request cancelled" stays on screen before going back to rides. */
const CANCELLED_PAUSE_MS = 1800;

/** The shared matching screen for on-demand ride services, never a shopping menu. */
export function RideSearch({ detail, label, icon: Icon, busy, error, canCancel,
  onConfirmCancel, onChanged }: {
  detail: OrderDetail; label: string; icon: LucideIcon; busy: boolean; error: string | null;
  canCancel: boolean;
  /** Cancels the request on the server. Resolves ok once it is cancelled, with the server's reason otherwise. */
  onConfirmCancel: () => Promise<{ ok: boolean; message?: string }>; onChanged: () => void;
}) {
  const { order } = detail;
  const router = useRouter();
  const [offerCount, setOfferCount] = useState(0);
  const [sheet, setSheet] = useState<SearchSheetSource | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const left = useRef(false);
  const choosesRider = order.matching_mode === "customer_selects";
  const paid = detail.payments.some((payment) => payment.type === "collection" && payment.status === "successful");
  const paymentPending = detail.payments.some((payment) => payment.type === "collection" && payment.status === "pending");
  const status = offerCount > 0 ? "Choose your rider" : choosesRider ? "Waiting for rider offers" : "Looking for an available driver";
  const showCancel = !cancelled && canCancelSearch(order, canCancel);

  const leaveScreen = () => {
    if (left.current) return;
    left.current = true;
    router.push("/ride");
  };

  // Back asks first while the search is live, so it never quietly walks away from a running request.
  useRegisterNavBack(true, () => {
    if (showCancel) setSheet("leave");
    else leaveScreen();
  });
  useEffect(() => {
    if (!cancelled) return;
    const timer = setTimeout(leaveScreen, CANCELLED_PAUSE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cancelled]);

  async function confirmCancel() {
    setCancelling(true);
    setCancelError(null);
    const result = await onConfirmCancel();
    setCancelling(false);
    if (!result.ok) {
      setCancelError(result.message || "We couldn't cancel this request. A driver may have just accepted it. Please try again.");
      return;
    }
    setSheet(null);
    setCancelled(true);
  }

  function keepSearching() {
    const outcome = searchSheetOutcome(sheet ?? "cancel", "keep");
    setSheet(null);
    if (outcome === "leave") leaveScreen();
  }

  if (cancelled) return <div className={`ride-search ${roboto.className}`}>
    <section className="flex flex-col items-center gap-4 py-10 text-center" role="status" aria-live="polite">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gold/15 text-gold"><CheckCircle2 className="h-9 w-9" aria-hidden /></span>
      <h1 className="text-3xl font-bold text-ink">Request cancelled</h1>
      <p className="text-[17px] text-ink-500">{paid || paymentPending ? "Any payment for this request goes back to your Peebee wallet." : "You won't be charged for this request."}</p>
      <button type="button" onClick={leaveScreen} className="mt-2 flex min-h-14 w-full max-w-sm items-center justify-center rounded-full bg-gold px-5 text-lg font-bold text-ink-gold">Back to rides</button>
    </section>
  </div>;

  return <div className={`ride-search ${roboto.className}`}>
    <header className="ride-search-heading" aria-live="polite">
      <h1>{label === "Ambulance" ? "Ambulance request received" : offerCount > 0 ? `Choose your ${label}` : `Finding your ${label}`}</h1>
      <p>{label === "Ambulance" ? "No crew has accepted yet. An app request is not an emergency call." : status}</p>
    </header>
    <section className="ride-search-glass ride-search-status" aria-label="Search status" aria-live="polite">
      <span className="ride-search-signal"><Icon aria-hidden />{offerCount === 0 && <LoaderCircle className="ride-search-orbit motion-safe:animate-spin" aria-hidden />}</span>
      <h2>{offerCount > 0 ? `${offerCount} rider${offerCount === 1 ? "" : "s"} available` : "Searching nearby"}</h2>
      {paid && <p>Payment received</p>}
    </section>
    <section className="ride-search-glass ride-search-route" aria-label="Your route">
      <div className="ride-search-place"><Circle className="ride-search-pickup" aria-hidden /><div><p>Pickup</p><h2>{order.pickup_area || order.pickup_address || "Pickup location"}</h2>{order.pickup_address && order.pickup_address !== order.pickup_area && <span>{order.pickup_address}</span>}</div></div>
      {(detail.rideStops ?? []).map((stop) => <div className="ride-search-place" key={stop.position}><Circle aria-hidden /><div><p>Stop {stop.position}</p><h2>{stop.area || stop.address || "Stop location"}</h2></div></div>)}
      <div className="ride-search-place"><MapPin aria-hidden /><div><p>Drop-off</p><h2>{order.destination_area || order.destination_address || "Destination"}</h2>{order.destination_address && order.destination_address !== order.destination_area && <span>{order.destination_address}</span>}</div></div>
    </section>
    {showCancel && (
      <button type="button" onClick={() => { setCancelError(null); setSheet("cancel"); }} disabled={busy}
        className="mx-auto flex min-h-12 items-center justify-center rounded-full border border-[rgb(var(--color-ink)/0.25)] bg-[rgb(var(--surface-card))] px-8 text-[17px] font-bold text-ink disabled:opacity-60">
        Cancel request
      </button>
    )}
    {choosesRider && <RideApplicants orderId={order.id} kind={label} onSelected={onChanged} hideEmpty onCountChange={setOfferCount} />}
    {error && <p className="ride-search-error" role="alert">{error}</p>}

    <BottomDrawer isOpen={sheet !== null} onClose={() => { if (!cancelling) setSheet(null); }} title="Cancel this request?">
      <p className="text-[15px] leading-6 text-ink-500">
        {sheet === "leave"
          ? `If you go back, we'll keep looking for your ${label}. Cancel the request if you no longer need it.`
          : `We'll stop looking for your ${label}.`}
        {" "}{searchCancelMoneyNote(paid, paymentPending)}
      </p>
      {cancelError && <p className="rounded-lg bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink" role="alert">{cancelError}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={keepSearching} disabled={cancelling}
          className="min-h-12 flex-1 rounded-full bg-gold px-4 text-[15px] font-bold text-ink-gold disabled:opacity-60">
          Keep searching
        </button>
        <button type="button" onClick={() => void confirmCancel()} disabled={cancelling || busy}
          className="min-h-12 flex-1 rounded-full border border-[rgb(var(--color-ink)/0.25)] px-4 text-[15px] font-bold text-ink disabled:opacity-60">
          {cancelling ? "Cancelling…" : "Cancel request"}
        </button>
      </div>
    </BottomDrawer>
  </div>;
}
