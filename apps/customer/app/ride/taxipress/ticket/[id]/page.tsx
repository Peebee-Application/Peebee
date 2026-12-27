"use client";

import { receiptUrl, TAXIPRESS_LUGGAGE_LABELS, taxipressTown, type RidePassenger, type SavedPassenger, type TaxipressBooking, type TaxipressSendResult } from "@peebee/shared";
import { ChevronLeft, Send, Share2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CodeQr } from "../../../../../components/CodeQr";
import { PaperReceipt, ReceiptRow } from "../../../../../components/PaperReceipt";
import { WhoIsRiding } from "../../../../../components/WhoIsRiding";
import { api, errorMessage } from "../../../../../lib/api";
import { setPayReturn } from "../../../../../lib/taxipress-draft";
import { bookedFareBreakdown, cancellationQuote, ticketPayment } from "../../../../../lib/taxipress-disclosure";

const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

/** The ticket: show the code (or QR) to the driver when you board. */
export default function TaxipressTicketPage() {
  const { id } = useParams<{ id: string }>();
  const [booking, setBooking] = useState<TaxipressBooking | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // Sending the ticket on: the contacts sheet, the people saved from earlier bookings, and what the last send returned.
  const [picking, setPicking] = useState(false);
  const [saved, setSaved] = useState<SavedPassenger[]>([]);
  const [sent, setSent] = useState<TaxipressSendResult | null>(null);
  const [sendBusy, setSendBusy] = useState(false);
  const [sendError, setSendError] = useState("");
  const [sentBefore, setSentBefore] = useState(true);
  useEffect(() => { api.getPassengers().then((res) => setSaved(res.passengers)).catch(() => undefined); }, []);
  useEffect(() => {
    try { setSentBefore(window.localStorage.getItem(`txp-sent:${id}`) === "1"); } catch { setSentBefore(false); }
  }, [id]);

  // Back from a Mobile Money payment: settle it now so the ticket shows Paid without waiting.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("order");
    if (params.get("payment_return") !== "1" || !orderId) return;
    let live = true;
    api.getOrder(orderId)
      .then(async (detail) => {
        const pending = detail.payments.find((p) => p.type === "collection" && ["pending", "unknown"].includes(p.status));
        if (pending) await api.refreshPayment(pending.id);
      })
      .catch(() => {})
      .finally(() => {
        if (!live) return;
        window.history.replaceState(null, "", window.location.pathname);
        setTick((t) => t + 1);
      });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    api.getTaxipressBooking(id)
      .then((res) => { if (live) setBooking(res.booking); })
      .catch((err) => { if (live) setError(errorMessage(err)); })
      .finally(() => { if (live) setLoaded(true); });
    const timer = window.setTimeout(() => setTick((t) => t + 1), 10_000);
    return () => { live = false; window.clearTimeout(timer); };
  }, [id, tick]);

  const cancelled = booking?.paymentStatus === "cancelled" || booking?.status === "cancelled" || booking?.status === "no_show";
  const taxi = booking?.taxi;
  const fareBreakdown = booking ? bookedFareBreakdown(booking) : null;

  async function sendTo(person: RidePassenger) {
    if (!booking) return;
    setSendBusy(true);
    setSendError("");
    try {
      const result = await api.sendTaxipressTicket(booking.id, person);
      setSent(result);
      setSentBefore(true);
      try { window.localStorage.setItem(`txp-sent:${booking.id}`, "1"); } catch { /* the prompt just shows again */ }
      setTick((t) => t + 1);
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      setSendBusy(false);
    }
  }

  /** The words that carry the ticket to a phone without the app: the code, the trip and what to do. */
  function shareText(b: TaxipressBooking, code: string) {
    return `Taxipress ticket ${code}: ${taxipressTown(b.route.fromName)} to ${taxipressTown(b.route.toName)}, taxi ${b.taxi.plate}, ${b.seats} seat${b.seats === 1 ? "" : "s"}. Show this code to the driver when you board. See the details: ${window.location.origin}/ticket/${encodeURIComponent(sent?.publicViewToken || b.publicViewToken || "")}`;
  }

  async function shareCode(b: TaxipressBooking, code: string) {
    if (!sent?.publicViewToken && !b.publicViewToken) { setSendError('Refresh this ticket to get its secure viewing link.'); return; }
    const text = shareText(b, code);
    try {
      if (navigator.share) await navigator.share({ text });
      else await navigator.clipboard.writeText(text);
    } catch { /* the sheet was closed */ }
  }

  async function cancel() {
    if (!booking) return;
    setBusy(true);
    setError("");
    try {
      await api.cancelTaxipressBooking(booking.id);
      setConfirming(false);
      setTick((t) => t + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="space-y-5 px-5 pb-8 pt-6">
      {!loaded ? null : !booking || !taxi ? (
        <p className="text-sm text-ink-500" role="alert">{error || "That ticket wasn't found."}</p>
      ) : (
        <>
          <h1 className="page-title">{taxipressTown(booking.route.fromName)} → {taxipressTown(booking.route.toName)}</h1>
          <section className="home-card space-y-4 border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 text-center">
            {cancelled ? (
              <p className="text-sm font-semibold text-ink-500" role="status">{outcomeText(booking)}</p>
            ) : booking.status === "boarded" || booking.status === "completed" ? (
              <p className="text-sm font-bold text-green" role="status">{booking.status === "completed" ? "Trip complete. Thank you for travelling with Taxipress." : "You're on board. Have a good trip."}</p>
            ) : (
              <>
                {booking.ticketCode && (
                  <div className="flex flex-col items-center gap-2">
                    <CodeQr value={booking.ticketCode} size={180} />
                    <p className="font-mono text-2xl font-bold tracking-widest text-ink">{booking.ticketCode}</p>
                    <p className="text-xs text-ink-500">Show this to the driver when you board.</p>
                  </div>
                )}
              </>
            )}
          </section>

          <PaperReceipt
            eyebrow="Taxipress Receipt"
            title={`${taxipressTown(booking.route.fromName)} → ${taxipressTown(booking.route.toName)}`}
            meta={booking.ticketCode ? `Ticket ${booking.ticketCode}` : `#${booking.id.slice(-6).toUpperCase()}`}
            stamp={ticketPayment(booking).stamp}
            referenceCode={booking.receiptRef ? booking.receiptRef.toUpperCase() : undefined}
          >
            <div className="space-y-2">
              <ReceiptRow label="Taxi" value={`${taxi.plate} · ${taxi.seatLayout}-seater`} />
              <ReceiptRow label="Driver" value={taxi.driverName ?? "—"} />
              <ReceiptRow label="Seats" value={seatsText(booking)} />
              {!!booking.seatNumbers?.length && <ReceiptRow label="Seat numbers" value={booking.seatNumbers.join(", ")} />}
              {fareBreakdown && <ReceiptRow label="Passenger fare" value={ugx(fareBreakdown.passengerFare)} mono />}
              {!!booking.seatChoiceFee && <ReceiptRow label="Seat-choice fee" value={ugx(booking.seatChoiceFee)} mono />}
              {fareBreakdown && <ReceiptRow label="Luggage included in booking" value={ugx(fareBreakdown.luggage)} mono />}
              {booking.details?.forSomeoneElse && booking.details.travellerName && (
                <ReceiptRow
                  label="Passenger"
                  value={`${booking.details.travellerName}${booking.details.travellerPhone ? ` · ${booking.details.travellerPhone}` : ""}`}
                />
              )}
              {booking.details?.emergencyPhone && <ReceiptRow label="Emergency contact" value={booking.details.emergencyPhone} />}
              {luggageText(booking) && <ReceiptRow label="Luggage requested" value={luggageText(booking)!} />}
              {luggageText(booking) && <p className="text-xs text-ink-500">Any separately assessed stage charges are not included in this booking receipt.</p>}
              {booking.details?.assistance && booking.details.assistance !== "none" && (
                <ReceiptRow
                  label="Assistance requested"
                  value={{ boarding: "Boarding help", priority: "Priority seating", mobility: "Mobility support" }[booking.details.assistance]}
                />
              )}
              {booking.details?.language && (
                <ReceiptRow
                  label="Language preference"
                  value={({ en: "English", lg: "Luganda", sw: "Swahili" } as Record<string, string>)[booking.details.language] ?? booking.details.language.toUpperCase()}
                />
              )}
              <ReceiptRow label="Payment" value={ticketPayment(booking).label} />
              <ReceiptRow label="Travel status" value={booking.status === "completed" ? "Trip complete" : booking.status === "boarded" ? "Boarded" : booking.status === "no_show" ? "Missed taxi" : cancelled ? "Cancelled" : "Booked"} />
              {!cancelled && booking.status === "booked" && (
                <ReceiptRow
                  label="Place in the line"
                  value={taxi.status === "boarding" ? "Boarding now" : taxi.status === "on_road" ? "On the road" : taxi.position ? `${taxi.position}${taxi.position === 1 ? "st" : taxi.position === 2 ? "nd" : taxi.position === 3 ? "rd" : "th"}` : "—"}
                />
              )}
              <div className="receipt-rule my-2" aria-hidden />
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs font-extrabold uppercase tracking-wider text-ink">Booked amount</span>
                <span className="font-mono text-xl font-black tabular-nums text-ink">{ugx(booking.amount)}</span>
              </div>
            </div>
          </PaperReceipt>

          {booking.openTicket && booking.status === "booked" && !cancelled && (
            <p className="rounded-2xl bg-gold/15 p-4 text-center text-sm font-semibold text-ink" role="status">
              Open ticket · {booking.openTicket.validUntil ? `valid until ${new Date(`${booking.openTicket.validUntil.replace(" ", "T")}Z`).toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" })}` : "never expires"}. Show the code to the driver of any available taxi on this route when you board.
            </p>
          )}

          {booking.sharedWithMe && booking.sentBy && !cancelled && (
            <p className="rounded-2xl bg-gold/15 p-4 text-center text-sm font-semibold text-ink" role="status">{booking.sentBy} sent you this ticket. Show the code to the driver when you board.</p>
          )}

          {!booking.sharedWithMe && booking.status === "booked" && !cancelled && booking.ticketCode && (
            <section className={`home-card space-y-3 border p-5 text-center ${booking.details?.forSomeoneElse && !sentBefore && !sent ? "border-gold bg-gold/10" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
              {sent ? (
                <>
                  <p className="text-sm font-bold text-ink">{sent.onPeebee ? `${sent.travellerName} has it in their Peebee tickets.` : `${sent.travellerName} isn't on Peebee yet.`} Send the code too, so they can travel without the app.</p>
                  <p className="font-mono text-2xl font-bold tracking-widest text-ink">{sent.code}</p>
                </>
              ) : (
                <p className="text-sm font-bold text-ink">{booking.details?.forSomeoneElse && !sentBefore ? `Send ${booking.details.travellerName ?? "them"} their ticket` : "Send this ticket to the person travelling"}</p>
              )}
              <div className="flex gap-2">
                {!sent && booking.details?.forSomeoneElse && booking.details.travellerName && booking.details.travellerPhone ? (
                  <button type="button" disabled={sendBusy} onClick={() => sendTo({ name: booking.details!.travellerName!, phone: booking.details!.travellerPhone! })} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-gold font-bold text-ink-gold disabled:opacity-60">
                    <Send className="h-4 w-4" aria-hidden /> {sendBusy ? "Sending…" : `Send to ${booking.details.travellerName.split(" ")[0]}`}
                  </button>
                ) : !sent ? (
                  <button type="button" onClick={() => setPicking(true)} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-gold font-bold text-ink-gold">
                    <Send className="h-4 w-4" aria-hidden /> Send ticket
                  </button>
                ) : null}
                <button type="button" onClick={() => shareCode(booking, sent?.code ?? booking.ticketCode!)} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full border border-[var(--border-faint)] font-bold text-ink">
                  <Share2 className="h-4 w-4" aria-hidden /> Share the code
                </button>
              </div>
              {!sent && booking.details?.forSomeoneElse && <button type="button" onClick={() => setPicking(true)} className="text-xs font-semibold text-ink-500 underline-offset-2 hover:underline">Send to someone else</button>}
              {sendError && <p className="text-sm text-ink-500" role="alert">{sendError}</p>}
              <p className="text-xs text-ink-500">The secure link opens the ticket's details on any phone, so it also works for someone without a smartphone.</p>
            </section>
          )}

          {booking.receiptRef && (
            <section className="home-card space-y-2 border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 text-center">
              <p className="text-sm font-bold text-ink">Your receipt</p>
              <div className="flex justify-center"><CodeQr value={receiptUrl(booking.receiptRef)} size={150} /></div>
              <p className="text-xs text-ink-500">Scan it with any phone camera to check it is a genuine Peebee receipt.</p>
              <Link href={`/receipt/${encodeURIComponent(booking.receiptRef)}`} className="text-sm font-semibold text-gold underline-offset-2 hover:underline">Open the receipt</Link>
            </section>
          )}

          {booking.paymentStatus === "unpaid" && !cancelled && booking.status === "booked" && booking.paymentMethod === "app" && (
            <Link href={`/orders/${booking.orderId}/pay`} onClick={() => setPayReturn(booking.orderId, `/ride/taxipress/ticket/${booking.id}`)} className="flex min-h-12 w-full items-center justify-center rounded-full bg-gold font-bold text-ink-gold">Pay now</Link>
          )}
          {!cancelled && booking.status === "booked" && taxi.driverPhone && (
            <a href={`tel:${taxi.driverPhone}`} className="flex min-h-12 w-full items-center justify-center rounded-full border border-[var(--border-faint)] font-bold text-ink">Call the driver</a>
          )}
          {booking.status === "booked" && booking.cancel.allowed && !booking.sharedWithMe && (
            confirming ? (
              <div className="space-y-3 rounded-2xl border border-[var(--border-faint)] p-4 text-center text-sm" role="alert">
                <p className="font-semibold text-ink">{cancellationQuote(booking.cancel)}</p>
                <p className="text-xs text-ink-500">Cancellation terms may change with time or departure. The final outcome appears on this ticket.</p>
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="min-h-11 flex-1 rounded-full border border-[var(--border-faint)] font-bold text-ink">Keep my seat</button>
                  <button type="button" disabled={busy} onClick={cancel} className="min-h-11 flex-1 rounded-full bg-gold font-bold text-ink-gold disabled:opacity-60">{busy ? "Cancelling…" : "Yes, cancel"}</button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className="flex min-h-12 w-full items-center justify-center rounded-full border border-[var(--border-faint)] font-bold text-ink">Cancel booking</button>
            )
          )}
          {error && booking.status === "booked" && <p className="text-center text-sm text-ink-500" role="alert">{error}</p>}
          <Link href={`/orders/${booking.orderId}`} className="block text-center text-sm font-semibold text-ink-500 underline-offset-2 hover:underline">Order details and chat</Link>
        </>
      )}
      {picking && (
        <WhoIsRiding
          passenger={null}
          saved={saved}
          onSaved={setSaved}
          onPick={(person) => { setPicking(false); if (person) void sendTo(person); }}
          onClose={() => setPicking(false)}
        />
      )}
    </main>
  );
}

function outcomeText(b: TaxipressBooking) {
  const o = b.outcome;
  const refund = o && o.refunded > 0 ? ` ${ugx(o.refunded)} wallet refund recorded.` : "";
  const kept = o && o.fee > 0 ? ` ${ugx(o.fee)} was kept.` : "";
  if (o?.kind === "taxi_removed") return `This taxi left the line, so your booking was cancelled.${refund || " No wallet refund is recorded on this ticket."}`;
  if (o?.kind === "no_show" || b.status === "no_show") return `You weren't at the stage when the taxi left, so the seats were released.${refund}${kept}`;
  return `This booking was cancelled and the seats were given back.${refund}${kept}`;
}

function seatsText(b: TaxipressBooking) {
  const d = b.details;
  if (!d || d.children === 0) return String(b.seats);
  const lap = d.children - d.childSeats;
  return `${b.seats} · ${d.adults} adult${d.adults === 1 ? "" : "s"}, ${d.children} child${d.children === 1 ? "" : "ren"}${lap > 0 ? ` (${lap} on lap)` : ""}`;
}

function luggageText(b: TaxipressBooking) {
  const items = Object.entries(b.details?.luggage ?? {}).filter(([, n]) => (n ?? 0) > 0);
  if (items.length === 0) return null;
  return items.map(([t, n]) => `${n} ${TAXIPRESS_LUGGAGE_LABELS[t as keyof typeof TAXIPRESS_LUGGAGE_LABELS].name.toLowerCase()}`).join(", ");
}
