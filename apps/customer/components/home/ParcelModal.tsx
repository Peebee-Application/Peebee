"use client";

import { ApiError, roundFare, type RelayQuote } from "@peebee/shared";
import { Route } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Modal } from "../Modal";
import { useRegisterNavPrimaryAction, useRegisterNavBack, goBackOr } from "../../lib/nav-primary-action";
import { PlaceFlow, type PlaceResult } from "../PlaceFlow";
import { api, errorMessage } from "../../lib/api";
import { useTranslate } from "../../lib/i18n";
import { placeFields } from "../../lib/places";
import { matchingParcelQuote } from "../../lib/parcel-quote";
import { RouteSummary } from "./RouteSummary";
import { LastMileChoice, RelayStationDisclosure, pickMeetStageId, type LastMileChoiceValue } from "../LastMileChoice";
import { OrderVoiceNoteRecorder } from "./OrderVoiceNoteRecorder";
import { deliveryModeName, deliveryModeSubtitle } from "../../lib/delivery-modes";

type BodaQuote = { distanceKm: number; fee: number };
type DeliveryMode = "relay" | "rider";

export function ParcelModal({ onClose }: { onClose: () => void }) {
  const t = useTranslate();
  const router = useRouter();
  const [route, setRoute] = useState<PlaceResult | null>(null);
  const [choosing, setChoosing] = useState(true);
  const [description, setDescription] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [parcelSize, setParcelSize] = useState<"small" | "medium" | "large">("small");
  const [fragile, setFragile] = useState(false);
  const [estimatedTotal, setEstimatedTotal] = useState("");
  const [voiceNote, setVoiceNote] = useState<Blob | null>(null);
  // Only the minimum fee is needed, to round a typed estimate when the map has no pins.
  const [minimumFee, setMinimumFee] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingParcel, setPendingParcel] = useState<string | null>(null);
  const [noteOrderId, setNoteOrderId] = useState<string | null>(null);
  const attempt = useRef<{ key: string; listId?: string; input?: string; orderKey?: string } | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    let current = true;
    void api.getActiveOrder().then(async ({ activeOrder }) => {
      if (current && activeOrder?.type === "parcel" && !activeOrder.is_ride && ["Create", "Match", "Fund"].includes(activeOrder.stage)) {
        const detail = await api.getOrder(activeOrder.id);
        if (current && !detail.payments.some(p => p.type === "collection" && p.status === "successful")) setPendingParcel(activeOrder.id);
      }
    }).catch(() => {});
    return () => { current = false; };
  }, []);

  useEffect(() => {
    api
      .getSettings()
      .then((res) => setMinimumFee(res.settings.minimumDeliveryFee))
      .catch(() => {});
  }, []);

  const p = route?.pickup;
  const d = route?.destination;

  // The server prices the trip along the road: one boda all the way, and for
  // long parcels a boda -> matatu -> boda relay. Both totals are exactly what
  // the order will charge, so submit waits for the quote.
  const quoteKey = p?.lat != null && p.lng != null && d?.lat != null && d.lng != null ? JSON.stringify([p.lat, p.lng, p.area ?? p.address, d.lat, d.lng, d.area ?? d.address]) : null;
  const [relayQuote, setRelayQuote] = useState<{ key: string; relay: RelayQuote | null; boda: BodaQuote | null; directMaxHours?: number; failed?: boolean } | null>(null);
  const [quoteRetry, setQuoteRetry] = useState(0);
  useEffect(() => {
    if (!quoteKey || !p || !d) return;
    let cancelled = false;
    api
      .getRelayQuote({
        pickupLat: p.lat as number,
        pickupLng: p.lng as number,
        destinationLat: d.lat as number,
        destinationLng: d.lng as number,
        pickupName: placeFields(p).area ?? placeFields(p).address ?? undefined,
        destinationName: placeFields(d).area ?? placeFields(d).address ?? undefined,
      })
      .then((res) => !cancelled && setRelayQuote({ key: quoteKey, relay: res.relay, boda: res.boda ?? null, directMaxHours: res.directMaxHours }))
      .catch(() => !cancelled && setRelayQuote({ key: quoteKey, relay: null, boda: null, failed: true }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteKey, quoteRetry]);
  const currentQuote = matchingParcelQuote(quoteKey, relayQuote);
  const quoteFailed = currentQuote?.failed === true;
  const quoteLoading = quoteKey != null && (!currentQuote || quoteFailed);
  const relay = !quoteLoading ? currentQuote?.relay ?? null : null;
  const boda = !quoteLoading ? currentQuote?.boda ?? null : null;
  // When both are offered the customer picks; the relay is the default for each new route.
  const [modeChoice, setModeChoice] = useState<{ key: string; mode: DeliveryMode } | null>(null);
  const canChoose = relay != null && boda != null;
  const mode: DeliveryMode = canChoose && modeChoice?.key === quoteKey && modeChoice.mode === "rider" ? "rider" : "relay";
  const relayed = relay != null && mode === "relay";
  // Station drops: the matatu leaves it at a petrol station near the customer.
  const [lastMile, setLastMile] = useState<LastMileChoiceValue>("door");
  const [meetStageId, setMeetStageId] = useState<string | null>(null);
  const station = relay?.dropMode === "station" && relay.station && relay.collectTotal != null ? relay.station : null;
  const choiceAtOrder = relay?.choiceAtOrder === true;
  const meetStages = station ? relay?.meetStages ?? [] : [];
  const stationChoice = station != null && (choiceAtOrder || meetStages.length > 0);
  const meeting = stationChoice && lastMile === "meet" && meetStages.length > 0;
  const toDoor = !station || (stationChoice && choiceAtOrder && lastMile === "door");
  const pendingStation = !!station && !choiceAtOrder && !meeting;
  const relayFare = relay ? (toDoor ? relay.total : (relay.collectTotal as number)) : null;
  const relayLegs = relay ? relay.legs.filter((leg) => toDoor || leg.leg < 3) : [];
  const fare = relayed ? relayFare : boda ? boda.fee : null;

  // "Next: payment" is the bottom nav's right capsule (intermediate step).
  const typedFare = Number(estimatedTotal);
  const navFare = quoteLoading ? null : fare ?? (!quoteKey && Number.isSafeInteger(typedFare) && typedFare > 0 && minimumFee != null ? roundFare(typedFare, minimumFee) : null);
  useRegisterNavPrimaryAction(!choosing && route ? {
    tone: "step",
    label: busy || quoteLoading ? "Please wait…" : noteOrderId ? "Retry voice note" : "Payment",
    detail: navFare != null && Number.isFinite(navFare) && navFare > 0 ? `UGX ${navFare.toLocaleString("en-UG")}` : undefined,
    disabled: busy || quoteLoading || (!noteOrderId && navFare == null),
    busy,
    onClick: () => void submit(),
  } : null);

  useRegisterNavBack(!choosing && !!route, () => setChoosing(true));

  if (choosing || !route) {
    return (
      <>
      <PlaceFlow
        concept="parcel"
        labels={{ destination: "Send to?", search: "Send to?" }}
        initial={route ?? undefined}
        onClose={() => (route ? setChoosing(false) : onClose())}
        onBack={() => (route ? setChoosing(false) : goBackOr(router, "/deliver"))}
        onDone={(r) => {
          setRoute(r);
          setModeChoice(null);
          setLastMile("door");
          setMeetStageId(null);
          setChoosing(false);
        }}
      />
      {pendingParcel && (
        <div className="fixed inset-x-0 bottom-24 z-[81] mx-auto w-fit rounded-xl bg-surface-1 p-2 shadow-lg">
          <button type="button" className="min-h-11 rounded-lg px-4 font-bold" onClick={() => openPayment(pendingParcel)}>Resume parcel payment</button>
        </div>
      )}
      </>
    );
  }

  function openPayment(orderId: string) {
    onClose();
    router.push(`/orders/${orderId}/pay`);
  }

  async function submit() {
    if (!route || submitting.current || quoteLoading || (navFare == null && !noteOrderId)) return;
    const pf = placeFields(route.pickup);
    const df = placeFields(route.destination);
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      let orderId = noteOrderId;
      if (!orderId) {
        const draft = attempt.current ??= { key: crypto.randomUUID() };
        if (!draft.listId) {
          const list = await api.createList({
            parcelDraftKey: draft.key,
            items: description.trim() ? [{ name: "Parcel", quantity: 1, note: description.trim() }] : [],
          });
          draft.listId = list.listId;
        }
        const handoff = relayed
          ? meeting ? "meet" : toDoor ? "door" : stationChoice && choiceAtOrder ? "collect" : "pending"
          : undefined;
        const input: Parameters<typeof api.createOrder>[0] = {
          listId: draft.listId,
          type: "parcel" as const,
          pickupArea: pf.area, pickupAddress: pf.address, pickupLat: pf.lat, pickupLng: pf.lng,
          destinationArea: df.area, destinationAddress: df.address, destinationLat: df.lat, destinationLng: df.lng,
          paymentRail: "escrow" as const,
          deliveryMode: relayed ? "relay" as const : "rider" as const,
          relayLastMile: handoff === "pending" ? undefined : handoff,
          relayMeetStageId: meeting ? pickMeetStageId(meetStages, meetStageId) : undefined,
          estimatedTotal: navFare!,
          parcelReview: { amount: navFare!, relayPlanKey: relayed ? relay?.planKey : undefined, lastMile: handoff },
          ...(recipientName.trim() ? {
            parcelRecipient: {
              name: recipientName.trim(),
              ...(recipientPhone.trim() ? { phone: recipientPhone.trim() } : {}),
            },
          } : {}),
          ...(showDetails || fragile || parcelSize !== "small" ? {
            parcelMeta: {
              size: parcelSize,
              fragile,
              prohibitedAccepted: true,
            },
          } : {}),
        };
        const fingerprint = JSON.stringify(input);
        if (draft.input !== fingerprint) {
          draft.input = fingerprint;
          draft.orderKey = crypto.randomUUID();
        }
        const { order } = await api.createOrder(input, draft.orderKey);
        orderId = order.id;
        setPendingParcel(orderId);
      }
      if (voiceNote) {
        try {
          await api.uploadOrderVoiceNote(orderId, voiceNote);
        } catch {
          setNoteOrderId(orderId);
          setError("Your parcel was saved, but the voice note did not attach. Retry it or continue without it.");
          return;
        }
      }
      openPayment(orderId);
    } catch (err) {
      if (err instanceof ApiError && err.code === "parcel_quote_changed" && quoteKey) {
        setRelayQuote(null);
        setModeChoice(null);
        setLastMile("door");
        setMeetStageId(null);
        setQuoteRetry(n => n + 1);
      }
      if (err instanceof ApiError && err.code === "active_order" && typeof err.details?.orderId === "string") {
        setPendingParcel(err.details.orderId);
      }
      setError(errorMessage(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal withMap mapRoute={route} title={t("parcel_title")} onClose={onClose}>
      <div className="space-y-4">
        <RouteSummary pickup={route.pickup} destination={route.destination} destinationLabel={t("place_delivery")} onChange={() => setChoosing(true)} />

        <label htmlFor="parcel-description" className="block text-sm font-bold text-ink">What are you sending?</label>
        <input
          id="parcel-description"
          aria-describedby="parcel-description-help"
          disabled={busy || attempt.current != null}
          maxLength={240}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("parcel_whats_it")}
          className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
        />

        <p id="parcel-description-help" className="text-xs text-ink-500">Describe the parcel briefly, without phone numbers or private instructions.</p>

        <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
          <button
            type="button"
            disabled={busy || attempt.current != null}
            aria-expanded={showDetails}
            onClick={() => setShowDetails((v) => !v)}
            className="flex w-full items-center justify-between text-left text-sm font-bold text-ink"
          >
            <span>Recipient &amp; handling (optional)</span>
            <span className="text-xs font-semibold text-gold">{showDetails ? "Hide" : "Add"}</span>
          </button>
          {showDetails && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="parcel-recipient-name" className="block text-xs font-semibold text-ink-500">Recipient name</label>
                  <input
                    id="parcel-recipient-name"
                    disabled={busy || attempt.current != null}
                    maxLength={120}
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Who will receive it?"
                    className="mt-1 w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm outline-none focus:border-gold"
                  />
                </div>
                <div>
                  <label htmlFor="parcel-recipient-phone" className="block text-xs font-semibold text-ink-500">Recipient phone (optional)</label>
                  <input
                    id="parcel-recipient-phone"
                    disabled={busy || attempt.current != null}
                    maxLength={24}
                    inputMode="tel"
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    placeholder="e.g. 0772..."
                    className="mt-1 w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm outline-none focus:border-gold"
                  />
                </div>
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold text-ink-500">Package size</p>
                <div className="filter-bar flex gap-1.5" role="radiogroup" aria-label="Package size">
                  {(["small", "medium", "large"] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      role="radio"
                      aria-checked={parcelSize === sz}
                      data-active={parcelSize === sz}
                      disabled={busy || attempt.current != null}
                      onClick={() => setParcelSize(sz)}
                      className="min-h-9 flex-1 rounded-full px-3 text-xs font-bold capitalize"
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  disabled={busy || attempt.current != null}
                  checked={fragile}
                  onChange={(e) => setFragile(e.target.checked)}
                />
                Fragile — handle with care
              </label>
              <p className="text-[11px] text-ink-500">
                No cash, illegal items, weapons, or hazardous goods. Valuables require sender confirmation at handover.
              </p>
            </div>
          )}
        </div>

        {quoteFailed ? (
          <div className="flex items-center gap-2 rounded-xl border border-gold bg-gold/10 p-3">
            <p className="flex-1 text-sm text-ink-500">Couldn&apos;t get the price.</p>
            <button
              type="button"
              onClick={() => { setRelayQuote(null); setQuoteRetry((n) => n + 1); }}
              className="text-sm font-bold text-gold"
            >
              Retry
            </button>
          </div>
        ) : quoteLoading ? (
          <div className="flex items-center gap-2 rounded-xl border border-gold bg-gold/10 p-3">
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-gold border-t-transparent" aria-hidden />
            <p className="text-sm text-ink-500">Getting price…</p>
          </div>
        ) : relay ? (
          <div className="space-y-2">
            {canChoose && (
              <div role="radiogroup" aria-label="How it travels" className="grid grid-cols-2 gap-2">
                {([
                  { value: "relay", label: deliveryModeName("relay"), note: deliveryModeSubtitle("relay"), total: relayFare ?? relay.total },
                  { value: "rider", label: deliveryModeName("rider"), note: deliveryModeSubtitle("rider", currentQuote?.directMaxHours), total: boda.fee },
                ] as const).map((option) => {
                  const selected = mode === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={busy}
                      onClick={() => quoteKey && setModeChoice({ key: quoteKey, mode: option.value })}
                      className="select-card gap-0.5 text-left"
                    >
                      <span className="select-card__title text-sm text-ink">{option.label}</span>
                      <span className="select-card__sub">{option.note}</span>
                      <span className="select-card__title mt-1 text-sm text-ink">UGX {option.total.toLocaleString("en-UG")}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {relayed ? (
              <div className="space-y-2 rounded-xl border border-gold bg-gold/10 p-3">
                <div className="flex items-center gap-2">
                  <Route className="h-4 w-4 shrink-0 text-gold" strokeWidth={2.25} aria-hidden />
                  <p className="flex-1 text-sm font-bold text-ink">Delivery · {deliveryModeName("relay")}</p>
                  <p className="text-sm font-bold text-ink">{pendingStation ? "Total now" : "Total"} UGX {(relayFare ?? relay.total).toLocaleString("en-UG")}</p>
                </div>
                {station && stationChoice ? (
                  <LastMileChoice
                    value={lastMile}
                    onChange={setLastMile}
                    stationName={station.name}
                    doorTotal={relay.total}
                    collectTotal={relay.collectTotal as number}
                    choiceAtOrder={choiceAtOrder}
                    meetStages={meetStages}
                    meetStageId={meetStageId}
                    onMeetStageChange={setMeetStageId}
                    disabled={busy}
                  />
                ) : station ? (
                  <div className="space-y-1">
                    <p className="text-xs text-ink-500">Collect at {station.name}, or send a rider when it arrives.</p>
                    <RelayStationDisclosure collectTotal={relay.collectTotal} doorTotal={relay.total} />
                  </div>
                ) : null}
                <ul className="space-y-1 border-t border-[var(--border-faint)] pt-2">
                  {relayLegs.map((leg) => (
                    <li key={leg.leg} className="flex justify-between gap-3 text-xs text-ink">
                      <span className="min-w-0">
                        <span className="font-semibold">{leg.kind === "matatu" ? `Matatu${relay.direction ? ` ${relay.direction}` : ""}` : "Boda"}:</span> {leg.fromName} to{" "}
                        {leg.leg === 3 ? "door" : leg.leg === 2 && meeting ? meetStages.find(stage => stage.id === pickMeetStageId(meetStages, meetStageId))?.name ?? leg.toName : leg.toName}
                      </span>
                      <span className="shrink-0 font-semibold">{leg.fee.toLocaleString("en-UG")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : boda ? (
              <BodaPrice boda={boda} label={`Delivery · ${deliveryModeName("rider")}`} />
            ) : null}
          </div>
        ) : boda ? (
          <BodaPrice boda={boda} />
        ) : quoteKey ? (
          <p className="text-sm text-ink-500">The delivery price is shown on the next step.</p>
        ) : (
          <input
            value={estimatedTotal}
            onChange={(e) => setEstimatedTotal(e.target.value.replace(/[^\d]/g, ""))}
            inputMode="numeric"
            placeholder={t("parcel_estimated_fee")}
            className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold"
          />
        )}

        <OrderVoiceNoteRecorder blob={voiceNote} onChange={setVoiceNote} />

        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {noteOrderId ? (
          <button type="button" className="min-h-11 text-sm font-semibold text-ink" disabled={busy} onClick={() => openPayment(noteOrderId)}>Continue without voice note</button>
        ) : pendingParcel ? (
          <button type="button" className="min-h-11 text-sm font-semibold text-ink" disabled={busy} onClick={() => openPayment(pendingParcel)}>Resume parcel payment</button>
        ) : null}

      </div>
    </Modal>
  );
}

/** The server's price for one boda carrying the parcel all the way, along the road. */
function BodaPrice({ boda, label = "Delivery" }: { boda: BodaQuote; label?: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-gold bg-gold/10 p-3">
      <Route className="h-4 w-4 shrink-0 text-gold" strokeWidth={2.25} aria-hidden />
      <p className="text-sm text-ink">
        {label} <span className="font-bold">UGX {boda.fee.toLocaleString("en-UG")}</span> · {boda.distanceKm.toFixed(1)} km
      </p>
    </div>
  );
}
