"use client";

import { Select } from "@peebee/shared/select";

import type { CardInput, ClearanceMode, CustomerWalletSummary, OrderDetail, PaymentNextAction, PaymentOptions, WalletShareReceived } from "@peebee/shared";
import { detectMobileMoneyNetwork, isStayCheckoutId, mobileMoneyNetworkLabel, safeHttpsUrl } from "@peebee/shared";
import { CHECKOUT_METHODS, CheckoutMethodCards, type CheckoutMethod } from "../../../../components/CheckoutMethodCards";
import Link from "next/link";
import { AskSomeoneToPay } from "../../../../components/checkout/AskSomeoneToPay";
import { PaymentScreen } from "../../../../components/checkout/PaymentScreen";
import { SpacePayment } from "../../../../components/checkout/SpacePayment";
import { StayPaymentReview } from "../../../../components/checkout/StayPaymentReview";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApplicantPicker } from "../../../../components/ApplicantPicker";
import { CardFields, CardHostedNote, CardPaymentSteps, cardFromForm, emptyCard, type CardForm } from "../../../../components/CardPayment";
import { MobileNumberPicker } from "../../../../components/MobileNumberPicker";
import { CarpoolSeatSummary, useCarpoolSeatHold } from "../../../../components/CarpoolSeatSummary";
import { MoveBookingSummary, VipBookingSummary } from "../../../../components/ride/RideTripCard";
import { FeeBreakdownLines, OrderBreakdown } from "../../../../components/OrderBreakdown";
import { PaperReceipt } from "../../../../components/PaperReceipt";
import { api, errorMessage } from "../../../../lib/api";
import { formatUgx } from "../../../../lib/order-display";
import { useLivePolling } from "../../../../lib/use-live-polling";
import { useNetworkStatus } from "../../../../lib/use-network-status";
import { useRegisterOrderNavContext } from "../../../../lib/order-nav-context";
import { goBackOr, useRegisterNavPrimaryAction, useRegisterNavBack } from "../../../../lib/nav-primary-action";
import { payReturnKey } from "../../../../lib/taxipress-draft";

/** Where to go once this order is paid (or on Back): a flow that sent the customer here (TaxiPress) can ask to come back. */
function afterPay(id: string, ticketId?: string | null) {
  const fallback = ticketId ? `/ride/taxipress/ticket/${ticketId}` : `/orders/${id}`;
  try { return sessionStorage.getItem(payReturnKey(id)) || fallback; } catch { return fallback; }
}

type Method = CheckoutMethod;
type Quote = Awaited<ReturnType<typeof api.getOrderCheckout>>;

export default function PaymentPage() {
  const { id } = useParams<{ id: string }>();
  if(/^sb_[a-f0-9]{20}$/.test(id))return <SpacePayment key={id} id={id}/>;
  return isStayCheckoutId(id) ? <StayPaymentReview key={id} id={id} /> : <OrderPaymentPage key={id} id={id} />;
}

function OrderPaymentPage({ id }: { id: string }) {
  const router = useRouter();
  const online = useNetworkStatus();
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [booking, setBooking] = useState<Awaited<ReturnType<typeof api.carBookingInfo>> | null>(null);
  useRegisterOrderNavContext(detail?.order);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [method, setMethod] = useState<Method>("mobile_money");
  const [phone, setPhone] = useState("");
  const [wallets, setWallets] = useState<CustomerWalletSummary[] | null>(null);
  const [shares, setShares] = useState<WalletShareReceived[]>([]);
  const [walletKey, setWalletKey] = useState("primary");
  const [walletError, setWalletError] = useState<string | null>(null);
  // Card is offered only when Flutterwave is active. `direct` = Peebee's own form (admin switch), otherwise Flutterwave's hosted page.
  const [payOptions, setPayOptions] = useState<PaymentOptions | null>(null);
  const [cardForm, setCardForm] = useState<CardForm>(emptyCard);
  const [cardStep, setCardStep] = useState<{ paymentId: string; card: CardInput; action: PaymentNextAction } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A promo code the customer typed. Offers that apply by themselves need nothing here.
  const [codeInput, setCodeInput] = useState("");
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  const [promoOpen, setPromoOpen] = useState(false);
  const appliedCodeRef = useRef<string | null>(null);
  const paying = useRef(false);
  const ticketId = useRef<string | null>(null);
  const polling = useRef(false);
  const load = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    try {
      let current = await api.getOrder(id);
      // A combined delivery is paid once, from its first pickup.
      const bundleLead = current.order.delivery_bundle_id && current.order.delivery_bundle_id !== id
        ? current.bundleStops?.find((stop) => stop.id === current.order.delivery_bundle_id)
        : undefined;
      if (bundleLead && ["Create", "Match", "Fund"].includes(bundleLead.stage) && ["Create", "Match"].includes(current.order.stage)) {
        router.replace(`/orders/${current.order.delivery_bundle_id}/pay`);
        return;
      }
      let bundleWindowOpen = false;
      if (!current.order.delivery_bundle_id && current.order.stage === "Create") {
        try {
          const candidates = await api.getDeliveryBundleCandidates();
          bundleWindowOpen = candidates.orders.some((candidate) => candidate.id === id);
          // Adding another restaurant happens while ordering, not at payment: a lone order simply
          // continues here, so its pickup-choice hold is closed automatically.
          if (bundleWindowOpen) {
            await api.closeDeliveryBundleWindow(id);
            bundleWindowOpen = false;
          }
        } catch {
          bundleWindowOpen = false;
        }
      }
      if (!bundleWindowOpen && !current.order.rider_id && ["Create", "Match"].includes(current.order.stage)) {
        await api.matchOrder(id).catch(() => {});
        current = await api.getOrder(id);
      }
      // A ride where the customer picks has nobody to pay yet: its riders are listed on the ride screen, and paying follows the pick.
      if (current.order.is_ride && current.order.matching_mode === "customer_selects" && !current.order.rider_id && ["Create", "Match"].includes(current.order.stage)) {
        router.replace(`/orders/${id}`);
        return;
      }
      const pending = current.payments.find((p) => p.type === "collection" && ["pending", "unknown"].includes(p.status));
      if (pending) await api.refreshPayment(pending.id).catch(() => {});
      const nextQuote = await api.getOrderCheckout(id, appliedCodeRef.current);
      const nextUnpaidPickup = current.order.stage === "Fund"
        ? current.bundleStops?.find((stop) => stop.id !== id && stop.stage === "Match")
        : undefined;
      if (nextUnpaidPickup) {
        router.replace(`/orders/${nextUnpaidPickup.id}/pay`);
        return;
      }
      setDetail(current);
      setQuote(nextQuote);
      ticketId.current = nextQuote.taxipress?.bookingId ?? null;
      // Paid already (a relay paid before its rider): nothing left to do here, the order page follows it.
      const paid = current.payments.some((p) => p.type === "collection" && p.status === "successful");
      if (!["Create", "Match", "Fund"].includes(current.order.stage) || (paid && current.order.stage !== "Fund")) router.replace(afterPay(id, ticketId.current));
    } catch (err) { setError(errorMessage(err)); }
    finally { polling.current = false; }
  }, [id, router]);
  useLivePolling(() => void load(), 4000, [load]);
  // TaxiPress: cash can be switched off, or the passenger may already hold the most cash bookings allowed.
  const cashBlocked = quote?.taxipress?.cashAllowed === false ? quote.taxipress.cashReason ?? "Cash isn't available for this ride." : null;
  const hideCash = !!(quote?.payBeforeRider || quote?.parcelDigitalOnly);
  useEffect(() => {
    if ((hideCash || cashBlocked) && method === "cash") setMethod("mobile_money");
  }, [hideCash, cashBlocked, method]);

  useEffect(() => {
    let active = true;
    Promise.all([api.getWallets(), api.getWalletShares()]).then(([own, shared]) => {
      if (!active) return;
      setWallets(own.wallets);
      setShares(shared.received.filter((w) => w.status === "active"));
    }).catch((err) => { if (active) setWalletError(errorMessage(err)); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    api.getPaymentOptions().then(setPayOptions).catch(() => setPayOptions(null));
  }, []);
  const cardAvailable = !!payOptions?.card.available;
  const cardDirect = cardAvailable && !!payOptions?.card.direct;
  const cardInput = cardFromForm(cardForm);

  const choices = [
    ...(wallets ?? []).map((w) => ({ key: w.id, name: w.isPrimary ? `${w.name} (main wallet)` : w.name, balance: w.balance, walletId: w.id, ownerId: undefined as string | undefined })),
    ...shares.map((w) => ({ key: `shared:${w.id}`, name: `${w.wallet_name} — ${w.owner_name}`, balance: w.owner_balance, walletId: w.wallet_id ?? "primary", ownerId: w.owner_id })),
  ];
  const selectedWallet = choices.find((w) => w.key === walletKey);
  const amount = quote ? (method === "mobile_money" || method === "card" ? quote.mobileMoney : quote[method]) : null;
  const network = detectMobileMoneyNetwork(phone);
  const pending = detail?.payments.some((p) => p.type === "collection" && ["pending", "unknown"].includes(p.status)) ?? false;
  const combinedStops = detail?.bundleStops ?? [];
  // A ride is paid in one glance: the fare, a way to pay, done. No order breakdown, promo code tucked away.
  const isRide = !!detail?.order.is_ride;
  const carpoolHold = useCarpoolSeatHold(id, isRide, detail?.order.stage);
  useEffect(() => {
    if (!isRide) return;
    let active = true;
    api.carBookingInfo(id).then((info) => { if (active) setBooking(info); }).catch(() => {});
    return () => { active = false; };
  }, [id, isRide]);
  const moving = booking?.vehicleKind === "cargo";
  const vipBooking = booking?.serviceGroup === "luxury" ? booking : null;
  // Relay: pay straight away, before any rider (admin setting). Direct: wait until a rider accepts.
  const payFirst = !!quote?.payBeforeRider;
  const ready = !pending && (payFirst || (detail?.order.stage === "Match" && !!detail.order.rider_id
    && (combinedStops.length < 2 || combinedStops.every((stop) => stop.stage === "Match"))));
  const waitingForRider = !!detail && !payFirst && !detail.order.rider_id && ["Create", "Match"].includes(detail.order.stage);
  const methods = CHECKOUT_METHODS.filter((m) => (m.id !== "cash" || !hideCash) && (m.id !== "card" || cardAvailable));
  const insufficient = method === "wallet" && selectedWallet?.balance != null && amount != null && selectedWallet.balance < amount;
  const disabled = busy || (carpoolHold != null && (carpoolHold.status !== "awaiting_payment" || Date.parse(carpoolHold.payBy) <= Date.now())) || !!cardStep || (method === "cash" && (hideCash || !!cashBlocked)) || !online || !ready || amount == null ||
    (method === "mobile_money" && !network) ||
    (method === "card" && cardDirect && !cardInput) ||
    (method === "wallet" && (!selectedWallet || selectedWallet.balance == null || insufficient));

  async function applyCode() {
    const code = codeInput.trim();
    if (!code) return;
    setCodeMessage(null);
    try {
      const res = await api.previewOrderOffer(id, code);
      if (res.codeAccepted) {
        appliedCodeRef.current = code;
        setAppliedCode(code);
        setCodeMessage(`${code.toUpperCase()} applied — you save ${formatUgx(res.discount + res.cashback)}`);
        await load();
      } else {
        setCodeMessage(res.codeMessage ?? "That code isn't valid for this order.");
      }
    } catch (err) { setCodeMessage(errorMessage(err)); }
  }

  function removeCode() {
    appliedCodeRef.current = null;
    setAppliedCode(null);
    setCodeInput("");
    setCodeMessage(null);
    void load();
  }

  async function pay() {
    if (disabled || paying.current || amount == null) return;
    paying.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await api.fundOrder(id, {
        paymentMethod: method, acceptedAmount: amount, ...(appliedCode ? { offerCode: appliedCode } : {}),
        ...(method === "mobile_money" ? { msisdn: phone } : {}),
        ...(method === "card" && cardDirect && cardInput ? { card: cardInput } : {}),
        ...(method === "wallet" ? { useWallet: true, walletId: selectedWallet?.walletId, walletOwnerId: selectedWallet?.ownerId } : {}),
      });
      const redirect = safeHttpsUrl(result.redirectUrl);
      if (redirect) { window.location.href = redirect; return; }
      if (method === "card" && cardInput && result.payment?.id && result.nextAction) {
        setCardStep({ paymentId: result.payment.id, card: cardInput, action: result.nextAction });
        return;
      }
      setCardForm(emptyCard);
      if (result.funded || result.payment?.status === "successful") {
        // A combined delivery is paid once (quote.bundle); only an older part-paid one still chains to the next pickup.
        const nextUnpaidPickup = quote?.bundle ? undefined : detail?.bundleStops?.find((stop) => stop.id !== id && stop.stage === "Match");
        router.replace(nextUnpaidPickup ? `/orders/${nextUnpaidPickup.id}/pay` : afterPay(id, ticketId.current));
      }
      else await load();
    } catch (err) { setError(errorMessage(err)); await load(); }
    finally { paying.current = false; setBusy(false); }
  }

  // The final pay step is the bottom nav's gold right capsule (both themes),
  // wired to the same pay() with the same disabled rules.
  // Pay step: nav Back returns to the order.
  const isGoodsParcel = detail?.order.type === "parcel" && !isRide && !ticketId.current;
  const parcelDescription = isGoodsParcel ? detail?.items.find(item => item.name === "Parcel")?.note : null;
  const openRideSearch = isRide && waitingForRider;
  useRegisterNavBack(true, () => (moving || vipBooking || isGoodsParcel) ? router.replace(`/orders/${id}`) : goBackOr(router, afterPay(id, ticketId.current)));
  const carpoolClosed=carpoolHold!=null&&carpoolHold.status!=="awaiting_payment";
  useRegisterNavPrimaryAction(carpoolClosed?{
    tone:"step",
    label:carpoolHold.status==="payment_pending"?"Check payment":"View booking",
    onClick:carpoolHold.status==="payment_pending"?()=>void load():()=>router.replace(`/orders/${id}`),
    disabled:busy,
  }:{
    tone: "gold",
    confirmation: !waitingForRider,
    label: waitingForRider ? "Finding rider…" : method === "cash" ? "Confirm cash" : "Pay",
    detail: !waitingForRider && amount != null ? formatUgx(amount) : undefined,
    sublabel: openRideSearch ? "View ride search" : waitingForRider ? "Pay once matched" : !busy && !pending && method === "mobile_money" && network ? mobileMoneyNetworkLabel(network) : method === "wallet" && !busy && !pending ? "Wallet" : undefined,
    disabled: openRideSearch ? false : disabled,
    busy: openRideSearch ? false : busy || pending,
    onClick: openRideSearch ? () => router.push(`/orders/${id}`) : pay,
  });

  if(carpoolClosed)return <PaymentScreen>
    {carpoolHold&&<CarpoolSeatSummary hold={carpoolHold}/>}
    <p className="rounded-xl bg-gold/10 p-3 text-sm leading-6 text-ink">{carpoolHold.status==="paid"?"Your seats are booked. You don't need to pay again.":carpoolHold.status==="payment_pending"?"Please wait for your payment result before trying again.":"This reservation is closed. Return to the booking for details."}</p>
  </PaymentScreen>;
  return (
    <PaymentScreen>
      {carpoolHold && <CarpoolSeatSummary hold={carpoolHold} />}
      {detail && moving && <MoveBookingSummary order={detail.order} car={booking} />}
      {detail && vipBooking && <VipBookingSummary order={detail.order} car={vipBooking} />}
      {detail && isGoodsParcel && (
        <section className="rounded-xl border border-[var(--border-faint)] p-3 text-sm text-ink" aria-label="Parcel delivery details">
          <p className="font-bold">{detail.relay ? "Relay parcel" : "Direct parcel"}</p>
          {parcelDescription && <p>{parcelDescription}</p>}
          <p>Pickup: {detail.order.pickup_address || detail.order.pickup_area || "Not specified"}</p>
          <p>Deliver to: {detail.order.destination_address || detail.order.destination_area || "Not specified"}</p>
          {detail.relay?.meetStage ? <p>Meet at: {detail.relay.meetStage.name}</p> : detail.relay?.station && detail.relay.lastMile !== "door" ? <p>Station: {detail.relay.station.name}</p> : null}
        </section>
      )}
      {detail && !detail.order.rider_id && payFirst && (
        <p className="rounded-xl bg-gold/10 p-3 text-sm leading-6 text-ink">{detail.order.is_ride ? "Pay now. Your money is held safely, and the first rider to take your ride heads to you. If nobody does, you are refunded." : "Pay now. We\u2019ll assign your riders and matatu for same-day delivery."}</p>
      )}
      <CheckoutMethodCards methods={methods} method={method} onChange={setMethod} disabled={busy || pending} cashBlocked={cashBlocked} />
      {!pending && detail && quote && quote.baseAmount >= 500 && ["Create", "Match", "Fund"].includes(detail.order.stage) && (
        <AskSomeoneToPay
          mode={
            (detail.order.is_ride
              ? "ride"
              : detail.order.restaurant_id
                ? "eat"
                : detail.order.store_id || detail.order.type === "shopping"
                  ? "buy"
                  : "list") as ClearanceMode
          }
          title={detail.order.restaurant_name || detail.order.store_name || (isRide ? "Peebee Ride" : "Peebee Order")}
          amountUgx={Math.round(quote.baseAmount)}
          orderId={id}
          listId={detail.order.list_id || undefined}
          merchantOrFacilityName={detail.order.restaurant_name || detail.order.store_name || undefined}
          deliveryAddress={detail.order.destination_address || detail.order.destination_area || undefined}
          items={(detail.items ?? []).map((it) => {
            const qty = Number(it.quantity ?? 1) || 1;
            const unit = Number(it.unit_price ?? 0) || 0;
            return {
              name: it.name,
              quantity: qty,
              unit_price_ugx: Math.round(unit),
              line_total_ugx: Math.round(qty * unit),
            };
          })}
          disabled={busy || !online}
        />
      )}
      {cashBlocked && <p id="cash-blocked" className="-mt-2 text-sm text-ink-500">{cashBlocked}</p>}
      {quote?.offer && (quote.offer.discount > 0 || quote.offer.cashback > 0) && (
        <p className="rounded-xl bg-gold/10 p-3 text-sm leading-6 text-ink">
          {quote.offer.applied.map((a) => a.name).join(", ")} — {quote.offer.discount > 0 ? `you save ${formatUgx(quote.offer.discount)}` : ""}
          {quote.offer.discount > 0 && quote.offer.cashback > 0 ? " and " : ""}
          {quote.offer.cashback > 0 ? `${formatUgx(quote.offer.cashback)} comes back to your wallet after the ride` : ""}.
        </p>
      )}
      {!pending && !quote?.bundle && (
        <div className="space-y-2">
          {appliedCode ? (
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-semibold text-ink">Code {appliedCode.toUpperCase()}</span>
              <button type="button" onClick={removeCode} className="font-semibold text-ink-500">Remove</button>
            </div>
          ) : isRide && !promoOpen ? (
            <button type="button" onClick={() => setPromoOpen(true)} className="min-h-10 text-sm font-semibold text-ink-500">Have a promo code?</button>
          ) : (
            <div className="flex items-center gap-2">
              <input aria-label="Promo code" value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase())} placeholder="Promo code" maxLength={30} autoCapitalize="characters" className="min-w-0 flex-1 rounded-xl border border-[var(--border-faint)] px-3 py-3 text-[15px]" />
              <button type="button" onClick={() => void applyCode()} disabled={!codeInput.trim()} className="rounded-xl bg-gold px-4 py-3 text-sm font-bold text-ink disabled:opacity-50">Apply</button>
            </div>
          )}
          {codeMessage && <p className="text-sm text-ink-500" role="status">{codeMessage}</p>}
        </div>
      )}
      <section className="home-card space-y-4">

        <fieldset disabled={busy || pending} hidden={method !== "mobile_money"} className="min-w-0">
          <MobileNumberPicker purpose="payment" value={phone} onChange={setPhone} prominent autoSave />
          <p className="mt-3 text-sm text-ink-500">Enter your MTN MoMo or Airtel Money number. We detect the network automatically.</p>
        </fieldset>
        {method === "card" && (cardStep ? (
          <CardPaymentSteps
            paymentId={cardStep.paymentId}
            card={cardStep.card}
            initial={cardStep.action}
            onCancel={() => { setCardStep(null); setCardForm(emptyCard); void load(); }}
            onPending={() => { setCardStep(null); setCardForm(emptyCard); void load(); }}
          />
        ) : (
          <div className="space-y-3">
            <h2 className="text-lg font-bold text-ink">Pay by card</h2>
            {cardDirect ? <CardFields value={cardForm} onChange={setCardForm} disabled={busy || pending} /> : <CardHostedNote />}
          </div>
        ))}
        {method === "wallet" && (
          <div className="space-y-3">
            <h2 className="text-lg font-bold text-ink">Pay from your wallet</h2>
            {walletError ? <p role="alert" className="text-sm text-red-700">{walletError}</p> : wallets === null ? <p>Loading your wallets…</p> : (
              <>
                {choices.length > 1 && (
                  <div className="space-y-2">
                    <label htmlFor="payment-wallet" className="block text-sm font-semibold">Select wallet</label>
                    <Select id="payment-wallet" value={walletKey} onValueChange={(value) => setWalletKey(value)} disabled={busy || pending} className="min-h-14 w-full rounded-xl border border-[var(--border-faint)] glass-panel px-3 text-base">
                      {choices.map((w) => <option key={w.key} value={w.key}>{w.name}</option>)}
                    </Select>
                  </div>
                )}
                <p className="text-sm text-ink-500">{selectedWallet?.name}</p>
                <p className="text-2xl font-bold text-ink">{selectedWallet?.balance == null ? "Balance unavailable" : formatUgx(selectedWallet.balance)}</p>
                <p className="text-sm text-ink-500">Available balance</p>
                {insufficient && <p role="alert" className="text-sm text-red-700">This wallet has insufficient funds. <Link href="/wallet" className="underline">Top up your wallet</Link> or choose another payment option.</p>}
              </>
            )}
          </div>
        )}
        {method === "cash" && (
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-ink">Pay cash to your rider</h2>
            <p className="text-sm leading-6 text-ink-500">Please set aside {amount == null ? "the order amount" : formatUgx(amount)}. Pay your rider when your delivery or ride is completed.</p>
          </div>
        )}
        {method !== "cash" && <p className="rounded-xl bg-gold/10 p-3 text-sm leading-6 text-ink">Your money is held safely in the app. Your rider receives it only after your delivery or ride is completed.</p>}
      </section>
      <PaperReceipt
        eyebrow="Payment summary"
        title={detail?.order.restaurant_name || detail?.order.store_name || (isRide ? "Peebee Ride" : "Peebee Order")}
        meta={`#${id.slice(-6).toUpperCase()}`}
        stamp={{ label: "PENDING", tone: "pending" }}
        aria-live="polite"
      >
        {(() => {
          const activeFeeLines = quote?.feeBreakdown?.byMethod?.[method] ?? quote?.feeBreakdown?.lines ?? [
            { key: "service_fee", label: "Service fee", amount: null, active: false },
            { key: "vat", label: "VAT", amount: null, active: false },
          ];
          if (!isRide && quote?.delivery && quote.items && quote.itemsSubtotal != null) {
            return (
              <OrderBreakdown
                items={quote.items}
                itemsSubtotal={quote.itemsSubtotal}
                delivery={quote.delivery}
                fees={amount != null ? amount - quote.baseAmount : 0}
                feeLines={activeFeeLines}
                total={amount}
                deliveryLabel={quote.feeBreakdown?.baseLabel}
              />
            );
          }
          const baseLabel = quote?.feeBreakdown?.baseLabel ?? (isRide ? (booking ? "Ride fee" : "Boda fee") : "Order amount");
          const baseDisplay = quote ? (quote.offer?.discount ? quote.fullAmount ?? quote.baseAmount : quote.baseAmount) : null;
          return (
            <div className="space-y-2.5">
              {quote && baseDisplay != null && (
                <>
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-1 text-xs text-ink">
                      <span className="font-bold">{baseLabel}</span>
                      <span className="receipt-leader" aria-hidden />
                      <span className="shrink-0 font-mono font-bold tabular-nums">{formatUgx(baseDisplay)}</span>
                    </div>
                    {quote.offer && quote.offer.discount > 0 && (
                      <div className="flex items-baseline justify-between gap-1 text-xs text-green">
                        <span>Discount</span>
                        <span className="receipt-leader" aria-hidden />
                        <span className="shrink-0 font-mono font-bold tabular-nums">−{formatUgx(quote.offer.discount)}</span>
                      </div>
                    )}
                    <FeeBreakdownLines lines={activeFeeLines} />
                  </div>
                  <div className="receipt-rule" aria-hidden />
                </>
              )}
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs font-extrabold uppercase tracking-wider text-ink">
                  {isRide ? "Total fare" : "Total"}
                </span>
                <span className="font-mono text-xl font-black tabular-nums text-ink">
                  {amount == null ? "Loading…" : formatUgx(amount)}
                </span>
              </div>
            </div>
          );
        })()}
      </PaperReceipt>
      {detail && !detail.order.rider_id && !payFirst && (
        <section className="home-card">
          {detail.order.matching_mode === "customer_selects" ? <ApplicantPicker orderId={id} onSelected={() => void load()} /> :
            <p className="text-sm text-ink-500">Finding your rider. Choose your payment option now; confirmation opens automatically once a rider accepts.</p>}
        </section>
      )}
      {pending && <p role="status" className="rounded-xl bg-gold/10 p-4 text-sm">{method === "card" ? "We’re waiting for your bank to confirm the card payment. You will not be charged again." : "Approve the payment request on your phone. We’re waiting for confirmation. You will not be charged again."}</p>}
      {!pending && ready && detail?.payments.some((p) => p.type === "collection" && p.status === "failed") && <p role="status" className="text-sm text-ink-500">Your previous payment did not complete. You can try again or choose another payment option.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!online && <p role="alert" className="text-sm text-ink-500">Connect to the internet to continue.</p>}
    </PaymentScreen>
  );
}
