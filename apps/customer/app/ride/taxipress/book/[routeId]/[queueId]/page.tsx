"use client";

import { isPracticeMode, isServerPractice, TAXIPRESS_LUGGAGE_LABELS, taxipressFarePerSeat, taxipressPassengerFare, taxipressTown, type TaxipressAssistance, type TaxipressLanguage, type TaxipressLuggageType, type TaxipressQueueView } from "@peebee/shared";
import { Accessibility, ArrowRight, Armchair, Ban, Box, Briefcase, Bus, Gem, Infinity, HandHelping, Luggage, Minus, Package, Plus, ShoppingBag, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api, errorMessage } from "../../../../../../lib/api";
import { isCustomerUiPractice } from "../../../../../../lib/practice/mode";
import { goBackOr, useRegisterNavBack, useRegisterNavPrimaryAction } from "../../../../../../lib/nav-primary-action";
import { taxipressOptions, useTaxipress } from "../../../../../../lib/taxipress";
import { summarizeLuggageQuote } from "../../../../../../lib/taxipress-disclosure";
import { clearDraft, clock, emptyDraft, readDraft, saveDraft, seatsFor, setPayReturn, taxipressDraftForTaxi, taxipressTravellerReady, updateTaxipressDraft, ugx, type TaxipressDraft } from "../../../../../../lib/taxipress-draft";

const practicePaysImmediately = () => isCustomerUiPractice() || (!isServerPractice() && isPracticeMode());
function subscribePracticeChange(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

const LUGGAGE_ICON: Record<TaxipressLuggageType, typeof Luggage> = { personal: Briefcase, standard: Luggage, large: Box, excess: Package, fragile: Gem, commercial: ShoppingBag };
const ASSISTANCE: Array<{ id: TaxipressAssistance; label: string; icon: typeof Ban }> = [
  { id: "none", label: "None required", icon: Ban },
  { id: "boarding", label: "Boarding help", icon: HandHelping },
  { id: "priority", label: "Priority seating", icon: Armchair },
  { id: "mobility", label: "Mobility support", icon: Accessibility },
];

/** TaxiPress step 3 (optional): luggage, assistance and language, then book and hand over to the checkout. */
export default function OptionsPage() {
  const { routeId, queueId } = useParams<{ routeId: string; queueId: string }>();
  const router = useRouter();
  const taxipress = useTaxipress();
  const practice = useSyncExternalStore(subscribePracticeChange, practicePaysImmediately, () => false);
  const [queue, setQueue] = useState<TaxipressQueueView | null>(null);
  const [draft, setDraftState] = useState<TaxipressDraft | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // eslint-disable-next-line react-hooks/set-state-in-effect -- the draft lives in sessionStorage, readable only after mount
  useEffect(() => { setDraftState(taxipressDraftForTaxi(readDraft(routeId), routeId, queueId)); setDraftLoaded(true); }, [routeId, queueId]);
  useEffect(() => {
    let live = true;
    api.getTaxipressQueue(routeId).then((q) => { if (live) setQueue(q); }).catch((err) => { if (live) setError(errorMessage(err)); });
    return () => { live = false; };
  }, [routeId]);
  const setDraft = (patch: Partial<TaxipressDraft>) => setDraftState((d) => { if (!d) return null; const next = updateTaxipressDraft(d, patch); saveDraft(next); return next; });

  const van = queue?.line.find((v) => v.id === queueId) ?? null;
  const route = queue?.route ?? null;
  const details = true;
  const maxLap = taxipress.maxLapChildren ?? 2;
  const d = draft ?? emptyDraft(routeId, queueId);
  const fare = van?.farePerSeat ?? (route && (van?.serviceClass !== "vip" || taxipress.vipFareMarkupPercent != null)
    ? taxipressFarePerSeat(route.farePerSeat, van?.serviceClass === "vip", taxipress.vipFareMarkupPercent ?? 0) : null);
  const childSeats = details ? Math.max(0, d.children - maxLap) : 0;
  const seats = details ? seatsFor(d.adults, d.children, maxLap) : d.adults;
  const ride = fare == null ? null : taxipressPassengerFare(fare, d.adults, childSeats, taxipress.childSeatFarePercent ?? 100);
  const opts = taxipressOptions(taxipress);
  const passengerReviewed = !!draft && taxipressTravellerReady(draft, opts.forOthers);
  const prices = opts.prices;
  const luggageOn = details && opts.luggage;
  const { pricedAmount: luggageAmount, selectedCount, assessmentCount } = summarizeLuggageQuote(luggageOn, opts.luggageTypes, prices, d.luggage);
  const total = ride == null ? null : ride + luggageAmount;
  const chosen = selectedCount > 0
    || (opts.assistance && !!d.assistance && d.assistance !== "none")
    || (opts.language && !!d.language);
  const openOffered = taxipress.openTicketsEnabled === true;
  const party = d.children > 0 ? `${d.adults}+${d.children}` : `${d.adults}`;

  async function book(withOptions: boolean) {
    if (!van || !draft || !passengerReviewed || busy || ride == null) return;
    setBusy(true);
    setError("");
    try {
      const { booking, order } = await api.bookTaxipressSeats({
        queueId: van.id,
        ...(details ? {
          adults: d.adults, children: d.children,
          ...(withOptions ? {
            luggage: luggageOn ? Object.fromEntries(Object.entries(d.luggage).filter(([t]) => (opts.luggageTypes as string[]).includes(t))) : undefined,
            assistance: opts.assistance ? d.assistance : undefined,
            language: opts.language && opts.languages.some((l) => l.code === d.language) ? d.language : undefined,
          } : {}),
          ...(openOffered && d.openTicket ? { openTicket: true } : {}),
          ...(d.forSomeoneElse ? { forSomeoneElse: true, travellerName: d.travellerName.trim(), travellerPhone: d.travellerPhone.trim(), emergencyPhone: d.emergencyPhone.trim() || null } : {}),
        } : { seats }),
      });
      clearDraft();
      const ticket = `/ride/taxipress/ticket/${booking.id}`;
      if (booking.paymentStatus !== "unpaid") { router.push(ticket); return; }
      // The shared checkout takes it from here (wallet, Mobile Money or cash) and comes back to the ticket.
      setPayReturn(order.id, ticket);
      router.push(`/orders/${order.id}/pay`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  useRegisterNavBack(true, () => goBackOr(router, `/ride/taxipress/book/${routeId}`));
  // v5 sticky bar: Back + one action. Continue once an option is chosen, otherwise Skip (never the module nav).
  useRegisterNavPrimaryAction(chosen ? {
    tone: "gold",
    icon: ArrowRight,
    label: busy ? "Booking…" : practice ? "Book with practice wallet" : "Payment",
    detail: total == null ? "Fare unavailable" : assessmentCount > 0 ? `${ugx(total)} + stage quote` : ugx(total),
    busy,
    disabled: busy || !passengerReviewed || !van || ride == null,
    onClick: () => void book(true),
  } : {
    tone: "gold",
    icon: X,
    label: busy ? "Booking…" : practice ? "Book with practice wallet" : "Skip to payment",
    detail: ride == null ? "Fare unavailable" : ugx(ride),
    busy,
    disabled: busy || !passengerReviewed || !van || ride == null,
    onClick: () => void book(false),
  });

  if (draftLoaded && !passengerReviewed) return (
    <main className="space-y-3 px-5 pb-8 pt-6">
      <h1 className="page-title">Review passenger details</h1>
      <p role="status" className="text-sm text-ink-500">Return to the selected taxi and review who will travel before booking.</p>
      <Link href={`/ride/taxipress/book/${routeId}?taxi=${queueId}`} className="inline-flex min-h-11 items-center font-bold text-gold">Review passenger</Link>
    </main>
  );

  if (queue && (!van || !route)) {
    return (
      <main className="space-y-3 px-5 pb-8 pt-6">
        <h1 className="page-title">That taxi isn&apos;t available</h1>
        <p className="text-sm text-ink-500">It may have started boarding, left or been booked full. Choose another taxi.</p>
        <Link href={`/ride/taxipress/book/${routeId}`} className="inline-flex min-h-11 items-center font-bold text-gold">See the line</Link>
      </main>
    );
  }

  return (
    <main className="space-y-5 px-5 pb-32 pt-6">
      <header className="space-y-3">
        <h1 className="page-title">Make it yours</h1>
        {route && van && (
          <div className="flex items-center gap-2 rounded-full bg-[rgb(var(--color-black-700))] px-4 py-3 text-white" aria-label="Your booking so far">
            <Bus className="h-4 w-4 shrink-0 text-gold" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-sm">
              {taxipressTown(route.fromName)} → {taxipressTown(route.toName)} · <span className="font-mono">{van.plate}</span>{van.departsAt ? ` · ~${clock(van.departsAt)}` : ""} · {party}
            </span>
            <span className="shrink-0 text-sm font-bold text-gold">{ride == null ? "Fare unavailable" : ride.toLocaleString("en-UG")}</span>
          </div>
        )}
      </header>

      {draft?.forSomeoneElse && (
        <section aria-label="Reviewed passenger" className="space-y-1 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 text-sm">
          <h2 className="font-bold text-ink">Travelling passenger</h2>
          <p className="text-ink">{draft.travellerName} · {draft.travellerPhone}</p>
          <p className="text-xs text-ink-500">You are booking for this person. They need their ticket to travel. You manage this booking and any cancellation or refund.</p>
          <Link href={`/ride/taxipress/book/${routeId}?taxi=${queueId}`} className="inline-flex min-h-9 items-center font-bold text-gold">Change passenger</Link>
        </section>
      )}

      {luggageOn && (
        <section aria-label="Luggage" className="space-y-2">
          <div className="flex items-baseline justify-between px-1">
            <h2 className="text-base font-bold text-ink">Luggage</h2>
            {luggageAmount > 0 && <span className="text-sm text-ink-500">+ {ugx(luggageAmount)}</span>}
          </div>
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {opts.luggageTypes.map((t) => {
              const n = d.luggage[t] ?? 0;
              const price = prices[t];
              const Icon = LUGGAGE_ICON[t];
              return (
                <div key={t} className={`flex w-[8.25rem] shrink-0 snap-start flex-col rounded-[22px] border p-3 ${n > 0 ? "border-gold bg-gold/15" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold/15 text-gold"><Icon className="h-5 w-5" aria-hidden /></span>
                  <span className="mt-2 text-sm font-bold text-ink">{TAXIPRESS_LUGGAGE_LABELS[t].name}</span>
                  <span className="mt-auto pt-3 text-xs text-ink-500">{price == null ? (t === "commercial" ? "Priced at the stage" : `${TAXIPRESS_LUGGAGE_LABELS[t].note} · Priced at the stage`) : price === 0 ? "Free" : `${TAXIPRESS_LUGGAGE_LABELS[t].note.replace("Up to ", "≤")} · ${price.toLocaleString("en-UG")}`}</span>
                  <span className="mt-2 flex items-center justify-between rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-0.5">
                    <button type="button" aria-label={`Fewer ${TAXIPRESS_LUGGAGE_LABELS[t].name}`} disabled={n <= 0} onClick={() => setDraft({ luggage: { ...d.luggage, [t]: n - 1 } })} className="flex h-9 w-9 items-center justify-center rounded-full text-ink disabled:opacity-30"><Minus className="h-4 w-4" aria-hidden /></button>
                    <span className="text-sm font-bold text-ink">{n}</span>
                    <button type="button" aria-label={`More ${TAXIPRESS_LUGGAGE_LABELS[t].name}`} disabled={n >= 10} onClick={() => setDraft({ luggage: { ...d.luggage, [t]: n + 1 } })} className="flex h-9 w-9 items-center justify-center rounded-full text-ink disabled:opacity-30"><Plus className="h-4 w-4" aria-hidden /></button>
                  </span>
                </div>
              );
            })}
          </div>
          {selectedCount > 0 && ride != null && total != null && (
            <div className="space-y-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3" role="status">
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-ink-500">Passenger fare</dt><dd className="font-semibold text-ink">{ugx(ride)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-500">Priced luggage</dt><dd className="font-semibold text-ink">{ugx(luggageAmount)}</dd></div>
                <div className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-2"><dt className="font-semibold text-ink">Booking estimate</dt><dd className="font-bold text-ink">{ugx(total)}</dd></div>
              </dl>
              {assessmentCount > 0 && <p className="text-sm text-ink-500">{assessmentCount} luggage item{assessmentCount === 1 ? " needs" : "s need"} a stage assessment. The charge is not included in this estimate and is not necessarily free. Ask the operator for a price and confirm that the taxi can carry the items before loading.</p>}
            </div>
          )}
        </section>
      )}

      {details && opts.assistance && (
        <section aria-label="Assistance" className="space-y-2">
          <h2 className="px-1 text-base font-bold text-ink">Assistance request</h2>
          <p className="px-1 text-xs text-ink-500">Tell the operator what help you need. Check that the operator can provide it before boarding.</p>
          <div className="grid grid-cols-2 gap-2">
            {ASSISTANCE.map(({ id, label, icon: Icon }) => {
              const on = d.assistance === id;
              return (
                <button key={id} type="button" aria-pressed={on} onClick={() => setDraft({ assistance: id })} className={`flex min-h-14 items-center gap-2.5 rounded-2xl border px-3 text-left text-sm font-bold ${on ? "border-transparent bg-[rgb(var(--color-black-700))] text-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink"}`}>
                  <Icon className="h-5 w-5 shrink-0" aria-hidden /> <span className="min-w-0">{label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {details && opts.language && (
        <section aria-label="Preferred language" className="space-y-2">
          <h2 className="px-1 text-base font-bold text-ink">Preferred language</h2>
          <p className="px-1 text-xs text-ink-500">This is a preference, not a guarantee that the driver speaks the language.</p>
          <div role="radiogroup" className="flex flex-wrap gap-1 rounded-2xl bg-[rgb(var(--surface-muted))] p-1">
            {opts.languages.map((l) => (
              <button key={l.code} type="button" role="radio" aria-checked={d.language === l.code} onClick={() => setDraft({ language: d.language === l.code ? null : l.code })} className={`min-h-11 flex-1 rounded-xl px-3 text-sm font-bold ${d.language === l.code ? "bg-[rgb(var(--surface-card))] text-ink shadow-sm" : "text-ink-500"}`}>
                {l.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {openOffered && (
        <section aria-label="Open ticket" className="space-y-2">
          <button type="button" aria-pressed={!!d.openTicket} onClick={() => setDraft({ openTicket: !d.openTicket })} className={`flex w-full items-center gap-3 rounded-2xl border p-4 text-left ${d.openTicket ? "border-gold bg-gold/15" : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))]"}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold"><Infinity className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-ink">Make it an open ticket</span>
              <span className="block text-xs text-ink-500">Same fare. If you&apos;re late or miss this taxi, use it on any available taxi on this route when you board. Paid in the app.</span>
            </span>
          </button>
        </section>
      )}

      {!luggageOn && !opts.assistance && !opts.language && !openOffered && (
        <section className="home-card space-y-1 border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 text-center" role="status">
          <h2 className="text-base font-bold text-ink">No extras to choose</h2>
          <p className="text-sm text-ink-500">Luggage, assistance and language choices aren&apos;t offered right now. {practice ? "Use the practice wallet to try a booking." : "Tap Skip below to go to payment."}</p>
        </section>
      )}

      {practice && <p role="status" className="text-sm text-ink-500">This demo pays immediately from your practice wallet. No real money is used, and there’s no separate payment screen.</p>}
      {error && <p role="alert" className="text-sm font-semibold text-[rgb(var(--color-red,200_40_40))]">{error}</p>}
    </main>
  );
}
