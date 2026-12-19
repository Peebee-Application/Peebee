"use client";
import { Select } from "@peebee/shared/select";
import { providerHosted } from "@peebee/shared/provider-path";

import { isPracticeMode, isProSubscriptionCurrent, type MerchantPayment, type OrderDetail } from "@peebee/shared";
import { codeFromScan } from "@peebee/shared/qr";
import { Crown, Ellipsis, HandCoins, Image as ImageIcon, MessageCircle, Pencil, QrCode as QrIcon, ShoppingCart, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrivedAttention } from "../../../components/ArrivedAttention";
import { Accordion } from "../../../components/Accordion";
import { CodeQr } from "../../../components/CodeQr";
import { GoodsOverview } from "../../../components/GoodsOverview";
import { ListMerchantPurchases } from "../../../components/ListMerchantPurchases";
import { JobAction } from "../../../components/JobAction";
import { CustomerPhotos, useOrderPhotos } from "../../../components/CustomerPhotos";
import { DeliveryNavigation } from "../../../components/DeliveryNavigation";
import { FeeProposalVoicePlayer } from "../../../components/FeeProposalVoicePlayer";
import { LugandaListPlayer } from "../../../components/LugandaListPlayer";
import { RideMode } from "../../../components/RideMode";
import { RelayCollectFromMatatu, RelayHandToMatatu } from "../../../components/RelayHandoff";
import { QrScanner } from "../../../components/QrScanner";
import { VoiceNotePlayer } from "../../../components/VoiceNotePlayer";
import { VoiceReasonRecorder } from "../../../components/VoiceReasonRecorder";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";
import { useTranslate } from "../../../lib/i18n";
import { formatUgx } from "../../../lib/order-display";
import { useLivePolling } from "../../../lib/use-live-polling";

type PendingEdit = { originalName: string; substituteName: string; priceDelta: number };

export default function JobDetailPage() {
  const t = useTranslate();
  const { rider } = useAuth();
  const params = useParams<{ id: string }>();
  const orderId = params.id;
  const customerPhotos = useOrderPhotos(orderId);
  const router = useRouter();
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [purchasing, setPurchasing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [etaMinutes, setEtaMinutes] = useState("15");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [draftSubstitute, setDraftSubstitute] = useState("");
  const [draftPriceDelta, setDraftPriceDelta] = useState("0");
  const [pendingEdits, setPendingEdits] = useState<Record<string, PendingEdit>>({});
  const [bundleIssueKind, setBundleIssueKind] = useState<"delay" | "unavailable">("delay");
  const [bundleIssueDetail, setBundleIssueDetail] = useState("");
  const [bundleIssueItem, setBundleIssueItem] = useState("");
  const [bundleIssueQuantity, setBundleIssueQuantity] = useState("1");
  const [bundleReturnCode, setBundleReturnCode] = useState<string | null>(null);
  const [showFeeForm, setShowFeeForm] = useState(false);
  const [feeDraft, setFeeDraft] = useState("");
  const [feeReason, setFeeReason] = useState("");
  const [feeVoiceNote, setFeeVoiceNote] = useState<Blob | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [showMerchantPayment, setShowMerchantPayment] = useState(false);
  const [outletCode, setOutletCode] = useState("");
  const [scanningOutlet, setScanningOutlet] = useState(false);
  const [merchantAmount, setMerchantAmount] = useState("");
  const [receiptReference, setReceiptReference] = useState("");
  const [merchantPayment, setMerchantPayment] = useState<MerchantPayment | null>(null);
  const [lugandaAudioEnabled, setLugandaAudioEnabled] = useState(false);
  const [lugandaAudioRequiresPro, setLugandaAudioRequiresPro] = useState(false);

  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => {
        setLugandaAudioEnabled(settings.lugandaAudioEnabled);
        setLugandaAudioRequiresPro(settings.lugandaAudioRequiresPro);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isPracticeMode()) return;
    setOutletCode("PEEBEE-DEMO");
    setMerchantAmount("28000");
    setReceiptReference("PRACTICE-001");
  }, []);

  // A relay's first rider loses access to the order once the matatu takes the parcel.
  const [handedOff, setHandedOff] = useState(false);
  const wasRelayFirstRider = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getOrder(orderId);
      wasRelayFirstRider.current = !!res.relay?.legs.find((leg) => leg.leg === 1)?.handoffCode;
      setDetail(res);
      return res;
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (wasRelayFirstRider.current && (status === 403 || status === 404)) setHandedOff(true);
      setError(errorMessage(err));
      throw err;
    }
  }, [orderId]);

  useLivePolling(() => void load().catch(() => {}), 4000, [load]);

  useEffect(() => {
    if (detail?.order.stage !== "Settle") return;
    api
      .myWallet()
      .then((w) => setWalletBalance(w.balance))
      .catch(() => {});
  }, [detail?.order.stage]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (handedOff) {
    return (
      <div className="space-y-4 px-4 pb-24 pt-4">
        <section className="home-card space-y-3 text-center">
          <p className="text-lg font-bold text-ink">Handed to the matatu</p>
          <p className="text-sm text-ink-500">Your share goes to your wallet.</p>
          <Link href="/" className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-gold px-6 text-sm font-bold text-ink-gold">
            {t("job_back_to_jobs")}
          </Link>
        </section>
      </div>
    );
  }

  if (!detail) {
    return <div className="job-screen">{error ? <div className="job-status"><h1 className="text-2xl font-bold">Could not load job</h1><p role="alert">{error}</p><button type="button" className="job-secondary" onClick={() => { setError(null); void load().catch(() => {}); }}>Try again</button></div> : <div aria-label="Loading job" role="status" className="space-y-8 motion-safe:animate-pulse"><div className="h-10 w-3/4 rounded-xl bg-[rgb(var(--surface-muted))]" /><div className="h-44 rounded-[28px] bg-[rgb(var(--surface-muted))]" /><div className="h-16 rounded-xl bg-[rgb(var(--surface-muted))]" /></div>}</div>;
  }

  const { order, items, substitutions, feeProposals } = detail;
  // Passenger rides never pass through shopping or delivery presentation.
  if (order.is_ride) {
    return <RideMode key={order.id} detail={detail} busy={busy} error={error} run={run} onCancel={cancelJob} onDone={() => router.push("/")} />;
  }
  const canDeliver = ["Shop", "Substitute", "Approve"].includes(order.stage);
  const canPropose = order.type === "shopping" && (order.stage === "Shop" || order.stage === "Substitute");
  const canProposeFee = !["Create", "Settle"].includes(order.stage);
  const canCancel = ["Match", "Fund", "Shop", "Substitute", "Approve", "Deliver"].includes(order.stage);
  const latestFeeProposal = feeProposals[feeProposals.length - 1];
  const currentItemsTotal = (order.final_total ?? order.estimated_total ?? 0) - (order.delivery_fee ?? 0);
  const pendingCount = Object.keys(pendingEdits).length;
  const pendingNetDelta = Object.values(pendingEdits).reduce((sum, e) => sum + e.priceDelta, 0);
  const relayLeg1 = detail.relay?.legs.find((leg) => leg.leg === 1);
  const relayMatatu = detail.relay?.legs.find((leg) => leg.leg === 2);
  const relayLeg3 = detail.relay?.legs.find((leg) => leg.leg === 3);
  const relayFirstRider = !!relayLeg1?.handoffCode;
  const relayAwaitingCollect = !relayFirstRider && relayLeg3?.status === "assigned";

  function markUnavailable(item: OrderDetail["items"][number]) {
    setPendingEdits((prev) => ({
      ...prev,
      [item.id]: {
        originalName: item.name,
        substituteName: "Not available",
        priceDelta: item.unit_price != null ? -(item.unit_price * item.quantity) : 0,
      },
    }));
    setEditingItemId(null);
  }

  function saveDraft(item: OrderDetail["items"][number]) {
    setPendingEdits((prev) => ({
      ...prev,
      [item.id]: {
        originalName: item.name,
        substituteName: draftSubstitute.trim() || "Not available",
        priceDelta: Number(draftPriceDelta) || 0,
      },
    }));
    setEditingItemId(null);
  }

  function removeEdit(itemId: string) {
    setPendingEdits((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  }

  async function sendBatch() {
    setBusy(true);
    setError(null);
    try {
      await api.proposeSubstitutionBatch(orderId, Object.values(pendingEdits));
      setPendingEdits({});
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendFeeProposal() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      // feeDraft is the new DELIVERY FEE only — not the grand total. The
      // items cost is fixed by what's on the list; a rider proposing a fee
      // change (typically for an out-of-range match) is adjusting their own
      // delivery pay, not re-quoting groceries they haven't bought yet.
      const currentTotal = detail.order.final_total ?? detail.order.estimated_total ?? 0;
      const itemsTotal = currentTotal - (detail.order.delivery_fee ?? 0);
      const proposedTotal = itemsTotal + (Number(feeDraft) || 0);
      const res = await api.proposeFee(orderId, {
        proposedTotal,
        reason: feeReason.trim() || undefined,
      });
      if (feeVoiceNote) {
        await api.uploadFeeProposalVoiceNote(orderId, res.proposalId, feeVoiceNote);
      }
      setShowFeeForm(false);
      setFeeDraft("");
      setFeeReason("");
      setFeeVoiceNote(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancelJob() {
    setBusy(true);
    setError(null);
    try {
      await api.cancelOrder(orderId);
      router.push("/");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function closeUnpaid() {
    setBusy(true);
    setError(null);
    try {
      await api.closeUnpaidOrder(orderId);
      router.push("/");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function requestMerchantPayment() {
    const amount = Number(merchantAmount);
    if (!Number.isInteger(amount) || amount <= 0) {
      setError("Enter the exact whole-UGX amount on the merchant's receipt.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let location: GeolocationPosition | null = null;
      if (typeof navigator !== "undefined" && navigator.geolocation) {
        location = await new Promise<GeolocationPosition | null>((resolve) => {
          navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
            enableHighAccuracy: true,
            timeout: 12_000,
            maximumAge: 15_000,
          });
        });
      }
      if (!location && !receiptReference.trim()) {
        throw new Error("Location was unavailable. Add the receipt number so the merchant can complete the fallback check.");
      }
      const result = await api.createMerchantPayment({
        orderId,
        ...(order.restaurant_id ? {} : { outletCode: outletCode.trim() }),
        amount,
        riderLat: location?.coords.latitude,
        riderLng: location?.coords.longitude,
        accuracyM: location?.coords.accuracy,
        capturedAt: location ? new Date(location.timestamp).toISOString() : undefined,
        evidenceMode: location ? "gps" : "merchant_reauth_receipt",
        receiptReference: receiptReference.trim() || undefined,
      }, `merchant-purchase:${orderId}:${crypto.randomUUID()}`);
      setMerchantPayment(result.payment);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function refreshMerchantPayment() {
    if (!merchantPayment) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.merchantPayment(merchantPayment.id);
      setMerchantPayment(result.payment);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // On a shopping job the rider shops first, so the list leads; otherwise the next step leads and the list follows.
  const listBlock = (
    <>
      {order.type === "shopping" ? (
        <Accordion title={t("job_shopping_list")} icon={ShoppingCart} summary={formatUgx((order.final_total ?? order.estimated_total ?? 0) - (order.delivery_fee ?? 0))} defaultOpen={canPropose || pendingCount > 0}>
          <ul className="space-y-1.5">
            {items.map((item) => {
              const edit = pendingEdits[item.id];
              const isEditing = editingItemId === item.id;
              return (
                <li key={item.id} className="rounded-xl border border-transparent py-0.5">
                  <div className="flex items-center justify-between text-sm text-ink">
                    <span className="min-w-0 flex-1">
                      <span className={`block ${edit ? "text-ink-500 line-through" : ""}`}>
                        {item.quantity}× {item.name}
                        {customerPhotos.some((p) => p.list_item_id === item.id) && (
                          <ImageIcon className="ml-1 inline h-3.5 w-3.5 align-[-2px] text-gold" strokeWidth={2} aria-label="Has a photo" />
                        )}
                        {item.unit_price != null && (
                          <span className="text-ink-500"> · {t("job_est_each", { amount: formatUgx(item.unit_price) })}</span>
                        )}
                      </span>
                      {item.note && <span className="block text-xs text-ink-500">{item.note}</span>}
                      {edit && (
                        <span className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-gold">
                          → {edit.substituteName}
                          {edit.priceDelta !== 0 &&
                            ` (${edit.priceDelta > 0 ? "+" : ""}${formatUgx(edit.priceDelta)})`}
                          <button
                            type="button"
                            onClick={() => removeEdit(item.id)}
                            className="text-ink-500 underline"
                          >
                            {t("job_undo")}
                          </button>
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {item.unit_price != null && !edit && (
                        <span className="font-semibold">{formatUgx(item.unit_price * item.quantity)}</span>
                      )}
                      {canPropose && !edit && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItemId(isEditing ? null : item.id);
                            setDraftSubstitute("");
                            setDraftPriceDelta("0");
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-ink-500/60 hover:text-ink"
                          aria-label={`Edit ${item.name}`}
                        >
                          {isEditing ? <X className="h-3.5 w-3.5" strokeWidth={2} /> : <Pencil className="h-3.5 w-3.5" strokeWidth={2} />}
                        </button>
                      )}
                    </span>
                  </div>
                  {isEditing && (
                    <div className="mt-1.5 space-y-1.5 rounded-xl bg-[rgb(var(--surface-muted))] p-2.5">
                      <button
                        type="button"
                        onClick={() => markUnavailable(item)}
                        className="w-full rounded-lg bg-[rgb(var(--surface-card))] py-1.5 text-xs font-bold text-ink"
                      >
                        {t("job_not_available_remove")}
                      </button>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          value={draftSubstitute}
                          onChange={(e) => setDraftSubstitute(e.target.value)}
                          placeholder={t("job_replace_with")}
                          className="w-full rounded-lg border border-[var(--border-faint)] px-2 py-1.5 text-xs outline-none focus:border-gold"
                        />
                        <input
                          value={draftPriceDelta}
                          onChange={(e) => setDraftPriceDelta(e.target.value.replace(/[^-\d]/g, ""))}
                          inputMode="numeric"
                          placeholder={t("job_price_change")}
                          className="w-full rounded-lg border border-[var(--border-faint)] px-2 py-1.5 text-xs outline-none focus:border-gold"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!draftSubstitute.trim()}
                        onClick={() => saveDraft(item)}
                        className="w-full rounded-lg bg-gold py-1.5 text-xs font-bold text-ink-gold disabled:opacity-50"
                      >
                        {t("job_save_change")}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="space-y-1 border-t border-[var(--border-faint)] pt-2 text-sm font-semibold">
            <div className="flex justify-between">
              <span>{t("job_items_total")}</span>
              <span>{formatUgx((order.final_total ?? order.estimated_total ?? 0) - (order.delivery_fee ?? 0))}</span>
            </div>

          </div>
          {pendingCount > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-gold bg-gold/10 p-3">
              <p className="text-xs font-semibold text-ink">
                {t("job_changes_count", {
                  count: pendingCount,
                  plural: pendingCount > 1 ? "s" : "",
                  sign: pendingNetDelta >= 0 ? "+" : "",
                  amount: formatUgx(pendingNetDelta),
                })}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={sendBatch}
                className="shrink-0 rounded-full bg-gold px-4 py-2 text-xs font-bold text-ink-gold disabled:opacity-60"
              >
                {t("job_send_for_approval")}
              </button>
            </div>
          )}
        </Accordion>
      ) : null}

      <CustomerPhotos photos={customerPhotos} itemName={(id) => items.find((it) => it.id === id)?.name} customerName={order.customer_name?.split(" ")[0]} />

      {canProposeFee && (
        <Accordion title="Adjust delivery fee" icon={HandCoins}>
          {latestFeeProposal && (
            <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink">
                  {t("job_you_suggested_fee", { amount: formatUgx(latestFeeProposal.proposed_total - currentItemsTotal) })}
                  {latestFeeProposal.reason ? ` — ${latestFeeProposal.reason}` : ""}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${
                    latestFeeProposal.status === "approved"
                      ? "bg-green/15 text-green"
                      : latestFeeProposal.status === "rejected"
                        ? "bg-red-100 text-red-700"
                        : "bg-white text-ink-500"
                  }`}
                >
                  {latestFeeProposal.status === "pending" ? t("job_waiting") : latestFeeProposal.status}
                </span>
              </div>
              {latestFeeProposal.reason_voice_key && (
                <FeeProposalVoicePlayer orderId={orderId} proposalId={latestFeeProposal.id} />
              )}
            </div>
          )}
          {!showFeeForm ? (
            (!latestFeeProposal || latestFeeProposal.status !== "pending") && (
              <button
                type="button"
                onClick={() => {
                  setShowFeeForm(true);
                  setFeeDraft(String(order.delivery_fee ?? ""));
                }}
                className="text-sm font-bold text-gold"
              >
                {t("job_suggest_different_fee")}
              </button>
            )
          ) : (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor="new-delivery-fee">
                  {t("job_new_delivery_fee_label")}
                </label>
                <input
                  id="new-delivery-fee"
                  value={feeDraft}
                  onChange={(e) => setFeeDraft(e.target.value.replace(/[^\d]/g, ""))}
                  inputMode="numeric"
                  placeholder="e.g. 8000"
                  className="w-full rounded-lg border-2 border-gold/40 px-2.5 py-2.5 text-base font-bold text-ink outline-none focus:border-gold"
                />
                <p className="text-xs text-ink-500">{t("job_currently", { amount: formatUgx(order.delivery_fee ?? 0) })}</p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-500" htmlFor="fee-reason">
                  {t("job_reason_optional")}
                </label>
                <input
                  id="fee-reason"
                  value={feeReason}
                  onChange={(e) => setFeeReason(e.target.value)}
                  placeholder={t("job_type_reason_placeholder")}
                  className="w-full rounded-lg border border-[var(--border-faint)] px-2.5 py-2 text-sm outline-none focus:border-gold"
                />
              </div>

              <div className="space-y-1 rounded-lg border border-dashed border-[var(--border-faint)] p-2.5">
                <p className="text-xs font-semibold text-ink-500">{t("job_or_record_voice_reason")}</p>
                <VoiceReasonRecorder blob={feeVoiceNote} onChange={setFeeVoiceNote} />
              </div>

              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowFeeForm(false);
                    setFeeVoiceNote(null);
                  }}
                  className="flex-1 rounded-lg border border-[var(--border-faint)] py-1.5 text-xs font-bold text-ink"
                >
                  {t("job_cancel")}
                </button>
                <button
                  type="button"
                  disabled={busy || !feeDraft}
                  onClick={sendFeeProposal}
                  className="flex-[2] rounded-lg bg-gold py-1.5 text-xs font-bold text-ink-gold disabled:opacity-50"
                >
                  {t("job_send_to_customer")}
                </button>
              </div>
            </div>
          )}
        </Accordion>
      )}


    </>
  );

  if (order.stage === "Arrived" && !order.is_ride) return <ArrivedAttention order={order} itemCount={items.length} />;

  return (
    <div className="job-screen">
      {scanningOutlet && <QrScanner title="Scan the merchant's QR" onScan={(raw) => { setScanningOutlet(false); setOutletCode(codeFromScan(raw)); }} onClose={() => setScanningOutlet(false)} />}
      <GoodsOverview detail={detail} />
      {detail.order.laundry_leg === "pickup" && detail.order.pin_code ? (
        <section className="home-card space-y-2 !p-4" aria-label="Laundry receive code">
          <h2 className="text-lg font-bold text-ink">Give this code to the laundry</h2>
          <p className="text-4xl font-black tracking-[0.3em] text-ink">{detail.order.pin_code}</p>
          <p className="text-base text-ink-500">They enter it in the Work app to confirm the bags arrived.</p>
        </section>
      ) : null}

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-base text-red-700">{error}</p>}


      {canDeliver && order.type === "shopping" && !order.restaurant_id && !order.store_id && <ListMerchantPurchases key={order.id} detail={detail} onActive={setPurchasing} />}
      {canPropose && listBlock}

      <section className="job-workflow space-y-6">
        {["Create", "Match", "Fund"].includes(order.stage) && (
          <p className="text-base text-ink-500">{t("job_waiting_on_customer_fund")}</p>
        )}

        {canPropose && pendingCount === 0 && (
          <p className="text-base text-ink-500">{t("job_tap_pencil_hint")}</p>
        )}

        {substitutions.length > 0 && (
          <ul className="space-y-1.5">
            {substitutions.map((sub) => (
              <li key={sub.id} className="flex items-center justify-between text-sm">
                <span className="text-ink">
                  {sub.original_name} → {sub.substitute_name}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${
                    sub.status === "approved"
                      ? "bg-green/15 text-green"
                      : sub.status === "rejected"
                        ? "bg-red-100 text-red-700"
                        : "bg-[rgb(var(--surface-muted))] text-ink-500"
                  }`}
                >
                  {sub.status}
                </span>
              </li>
            ))}
          </ul>
        )}

        {order.type === "shopping" && order.funds_model === "merchant_allocations_v1" && (!!order.restaurant_id || !!order.store_id) && canDeliver && (
          <div className="space-y-3 border-t border-[var(--border-faint)] pt-3">
            <div>
              <p className="text-sm font-semibold text-ink">Pay a Peebee merchant</p>
              <p className="text-xs text-ink-500">The merchant must check and confirm the exact amount before you leave with the goods.</p>
            </div>
            {!showMerchantPayment && !merchantPayment && (
              <button type="button" onClick={() => setShowMerchantPayment(true)} className="min-h-11 w-full rounded-full border border-gold px-4 text-sm font-bold text-gold">
                Record merchant purchase
              </button>
            )}
            {showMerchantPayment && !merchantPayment && (
              <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
                {order.restaurant_id ? (
                  <div className="rounded-xl border border-gold/30 bg-gold/5 px-3 py-2.5">
                    <p className="text-xs text-ink-500">Pay this restaurant</p>
                    <p className="mt-0.5 font-semibold text-ink">{order.restaurant_outlet_name ?? order.restaurant_name}</p>
                    <p className="mt-1 font-mono text-sm font-bold text-gold">{order.restaurant_outlet_code ?? "Outlet code unavailable"}</p>
                  </div>
                ) : (
                  <div className="field-box flex gap-2 rounded-2xl border border-[var(--border-faint)]">
                    <input value={outletCode} onChange={(e) => setOutletCode(e.target.value)} placeholder="Merchant outlet code" autoCapitalize="characters" className="min-h-14 min-w-0 flex-1 rounded-2xl border-0 px-3 text-base" />
                    <button type="button" onClick={() => setScanningOutlet(true)} aria-label="Scan the merchant's QR" className="flex min-h-14 w-14 items-center justify-center rounded-2xl text-ink"><QrIcon className="h-5 w-5" aria-hidden /></button>
                  </div>
                )}
                <input value={merchantAmount} onChange={(e) => setMerchantAmount(e.target.value.replace(/[^\d]/g, ""))} placeholder="Exact receipt amount (UGX)" inputMode="numeric" className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] bg-transparent px-3 text-sm" />
                <input value={receiptReference} onChange={(e) => setReceiptReference(e.target.value)} placeholder="Receipt number (recommended)" className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] bg-transparent px-3 text-sm" />
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowMerchantPayment(false)} className="min-h-11 flex-1 rounded-full border border-[var(--border-faint)] px-3 text-sm font-bold text-ink">Cancel</button>
                  <button type="button" disabled={busy || (!order.restaurant_id && !outletCode.trim()) || !merchantAmount || (!!order.restaurant_id && !order.restaurant_outlet_code)} onClick={requestMerchantPayment} className="min-h-11 flex-[2] rounded-full bg-gold px-3 text-sm font-bold text-ink-gold disabled:opacity-60">{busy ? "Checking location…" : "Request confirmation"}</button>
                </div>
              </div>
            )}
            {merchantPayment && (
              <div className="rounded-xl border border-gold/40 bg-gold/5 p-3">
                <p className="text-xs text-ink-500">Show this payment code to the merchant</p>
                {merchantPayment.status === "awaiting_confirmation" && <div className="mt-2 flex justify-center"><CodeQr value={merchantPayment.id} size={160} /></div>}
                <p className="mt-1 break-all font-mono text-sm font-bold text-ink">{merchantPayment.id}</p>
                <p className="mt-1 text-sm font-semibold text-ink">{formatUgx(merchantPayment.amount)}</p>
                <p className="mt-1 text-xs text-ink-500">Status: {merchantPayment.status.replaceAll("_", " ")}</p>
                <div className="mt-3 flex gap-2">
                  {merchantPayment.status === "awaiting_confirmation" && (
                    <button type="button" disabled={busy} onClick={refreshMerchantPayment} className="min-h-10 flex-1 rounded-full border border-gold px-3 text-xs font-bold text-gold">{busy ? "Checking…" : "Check confirmation"}</button>
                  )}
                  {merchantPayment.status !== "awaiting_confirmation" && (
                    <button type="button" onClick={() => { setMerchantPayment(null); setShowMerchantPayment(true); setOutletCode(""); setMerchantAmount(""); setReceiptReference(""); }} className="min-h-10 flex-1 rounded-full border border-gold px-3 text-xs font-bold text-gold">Add another merchant</button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {canDeliver && (
          <>
            <label className="block space-y-3 text-base font-semibold" htmlFor="job-eta">Delivery ETA (minutes)
              <input id="job-eta" value={etaMinutes} onChange={(e) => setEtaMinutes(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" className="block min-h-14 w-full rounded-2xl border border-[var(--border-faint)] text-xl" />
            </label>
            {!purchasing && <JobAction><button type="button" disabled={busy || pendingCount > 0 || substitutions.some((sub) => sub.status === "pending")} onClick={() => void run(() => api.deliverOrder(orderId, Number(etaMinutes) || undefined))} className="job-primary">
              {busy ? "Processing…" : order.restaurant_id ? "Confirm food pickup" : order.store_id ? "Confirm item pickup" : order.type === "parcel" ? "Confirm parcel pickup" : "Start delivery"}
            </button></JobAction>}
          </>
        )}

        {order.stage === "Deliver" && relayFirstRider && relayLeg1 && (
          <RelayHandToMatatu leg={relayLeg1} matatu={relayMatatu} />
        )}

        {order.stage === "Deliver" && relayAwaitingCollect && relayLeg3 && (
          <RelayCollectFromMatatu
            leg={relayLeg3}
            matatu={relayMatatu}
            station={
              detail.relay?.dropMode === "station"
                ? (detail.relay.station ?? { name: relayLeg3.fromName ?? "the station", address: null, lat: null, lng: null, phone: null })
                : undefined
            }
            busy={busy}
            onCollect={(code) => run(() => api.collectRelayLeg(relayLeg3.id, code))}
          />
        )}

        {order.stage === "Deliver" && !relayFirstRider && !relayAwaitingCollect && (
          <>
            <p className="text-base text-ink-500">
              {t("job_on_the_way", { eta: order.eta_minutes ? ` — ~${order.eta_minutes} min` : "" })}
            </p>
            <DeliveryNavigation
              orderId={orderId}
              destinationLat={order.destination_lat}
              destinationLng={order.destination_lng}
              busy={busy}
              onConfirmDelivery={() =>
                run(async () => {
                  await api.arrivedOrder(orderId);
                  // Remain on the job: arrival reveals the customer attention control.
                })
              }
              arrivalOnClose
              confirmButtonLabel={t("job_confirm_delivery")}
              confirmModalDescription={t("job_confirm_delivery_desc")}
            />
          </>
        )}

        {order.stage === "Handover" && (
          <>
            <p className="text-base text-ink-500">{t("job_handover_confirmed")}</p>
            <JobAction><button
              disabled={busy}
              onClick={() => run(() => api.settleOrder(orderId))}
              className="min-h-14 w-full rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-60"
            >
              {t("job_settle_get_paid")}
            </button></JobAction>
          </>
        )}

        {order.stage === "Settle" && (
          <div className="space-y-3 text-center">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{t("job_you_earned")}</p>
              <p className="text-3xl font-extrabold text-green">
                {formatUgx((order.delivery_fee ?? order.final_total ?? order.estimated_total ?? 0) + (detail.protectedFare ?? 0))}
              </p>
              {order.type === "shopping" && order.payment_rail === "escrow" && order.delivery_fee != null && (
                <p className="mt-1 text-xs text-ink-500">
                  {t("job_plus_reimbursed", {
                    reimbursed: formatUgx((order.final_total ?? order.estimated_total ?? 0) - order.delivery_fee),
                    total: formatUgx(order.final_total ?? order.estimated_total ?? 0),
                  })}
                </p>
              )}
            </div>
            {walletBalance != null && (
              <p className="text-base text-ink-500">
                {t("job_wallet_balance_label")}
                <span className="text-base font-bold text-ink">{formatUgx(walletBalance)}</span>
              </p>
            )}
            <Link
              href="/"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-gold px-6 text-sm font-bold text-ink-gold"
            >
              {t("job_back_to_jobs")}
            </Link>
          </div>
        )}
      </section>


      {!canPropose && listBlock}


      {(detail.bundleStops?.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-gold/25 bg-gold/10 p-4" aria-label="Combined delivery pickups">
          <h2 className="font-bold text-ink">{detail.bundleStops!.length===1 ? "Confirm collection" : "Combined delivery · "+detail.bundleStops!.length+" locations"}</h2>
          <p className="mt-1 text-sm text-ink-500">Pick up every order below before delivering. They are paid and delivered together.</p>
          <ol className="mt-3 space-y-2">
            {detail.bundleStops!.map((stop, index) => (
              <li key={stop.id} className="flex items-center justify-between gap-3 text-sm">
                <span><span className="font-bold">{index + 1}. {stop.restaurant_name ?? stop.outlet_name ?? "Shopping pickup"}</span>{stop.pickup_address && <span className="block text-xs text-ink-500">{stop.pickup_address}</span>}</span>
                {stop.collected ? (stop.id===order.id ? <span className="text-xs font-semibold text-gold">Collected</span> : <Link href={`/jobs/${stop.id}`} className="text-xs font-bold text-gold underline">Collected · Open</Link>) : stop.id === order.id && stop.collected !== undefined ? <button type="button" disabled={busy} onClick={() => void run(() => api.confirmBundlePickup(stop.id))} className="shrink-0 font-bold text-gold underline">Confirm pickup</button> : stop.id === order.id ? <span className="text-xs font-semibold text-gold">This order</span> : <Link className="shrink-0 font-bold text-gold underline" href={`/jobs/${stop.id}`}>Open stop</Link>}
              </li>
            ))}
          </ol>
          {!!(detail.bundleIssues?.length) && detail.bundleStops!.some((stop) => stop.id === order.id && !!stop.collected) && <div className="mt-3 space-y-2">
            <p className="text-sm">Return this pickup to the original store when directed. Recover any money you advanced for the goods before sharing the code. Keep custody until receipt is confirmed.</p>
            {bundleReturnCode ? <p className="font-bold">Store handoff code {bundleReturnCode}</p> : <button type="button" disabled={busy} onClick={() => void run(async () => { const result = await api.requestBundleReturn(order.id); setBundleReturnCode(result.code); })} className="font-bold text-gold underline">Prepare store return</button>}
          </div>}
          {detail.bundleStops!.some((stop) => stop.id === order.id && stop.collected !== undefined) && ["Shop", "Approve", "Substitute"].includes(order.stage) && (
            <div className="mt-4 space-y-2">
              {(detail.bundleIssues ?? []).filter((issue) => issue.order_id === order.id).map((issue) => (
                <div key={issue.id} className="space-y-2 text-sm">
                  <p>{issue.detail} · {issue.status === "waiting" ? "Customer chose to wait" : issue.no_response_action ? "Customer response window ended" : "Waiting for customer"}</p>
                  {issue.no_response_action === "return_store" && <p>Arrange returns to the original stores. Keep each item until the store confirms receipt.</p>}
                  {issue.no_response_action === "approved_holding" && <p>Contact support to arrange an approved holding location. Keep each item until receipt is confirmed.</p>}
                  {issue.no_response_action === "support" && <p>Contact support. Keep custody of collected items until a handoff is confirmed.</p>}
                  {issue.kind === "delay" && issue.status === "waiting" && <button type="button" disabled={busy} onClick={() => void run(() => api.resolveBundleDelay(order.id, issue.id))} className="font-bold text-gold underline">The store is ready</button>}
                </div>
              ))}
              {order.store_id && order.payment_rail==="escrow" && !detail.bundleIssues?.length && !detail.bundleStops?.some(stop=>stop.id===order.id && stop.collected) && <>
                <label className="block text-sm font-semibold" htmlFor="bundle-issue-kind">Report a pickup problem</label>
                <Select sizing="stretch" id="bundle-issue-kind" value={bundleIssueKind} onValueChange={(__val) => setBundleIssueKind(__val as typeof bundleIssueKind)} className="w-full rounded-xl px-3 py-2">
                  <option value="delay">Store delayed</option><option value="unavailable">Item unavailable</option>
                </Select>
                {bundleIssueKind === "unavailable" && <>
                  <label className="block text-sm font-semibold" htmlFor="bundle-issue-item">Unavailable item</label>
                  <Select sizing="stretch" id="bundle-issue-item" value={bundleIssueItem} onValueChange={(__val) => setBundleIssueItem(__val)} className="w-full rounded-xl px-3 py-2">
                    <option value="">Choose an item</option>
                    {items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.quantity}</option>)}
                  </Select>
                  <label className="block text-sm font-semibold" htmlFor="bundle-issue-quantity">Unavailable quantity</label>
                  <input id="bundle-issue-quantity" type="number" min={1} max={items.find((item) => item.id === bundleIssueItem)?.quantity ?? 1} value={bundleIssueQuantity} onChange={e => setBundleIssueQuantity(e.target.value)} className="w-full rounded-xl px-3 py-2" />
                </>}
                <textarea value={bundleIssueDetail} onChange={e => setBundleIssueDetail(e.target.value)} maxLength={300} aria-label="Pickup problem details" placeholder="Explain what happened" className="w-full rounded-xl px-3 py-2" />
                <button type="button" disabled={busy || !bundleIssueDetail.trim() || (bundleIssueKind === "unavailable" && !bundleIssueItem)} onClick={() => void run(async () => { await api.reportBundleIssue(order.id, bundleIssueKind, bundleIssueDetail, bundleIssueKind === "unavailable" ? bundleIssueItem : undefined, bundleIssueKind === "unavailable" ? Number(bundleIssueQuantity) : undefined); setBundleIssueDetail(""); })} className="font-bold text-gold underline">Tell the customer</button>
              </>}
            </div>
          )}
        </section>
      )}

      {order.voice_note_key && <VoiceNotePlayer orderId={orderId} />}

      {lugandaAudioEnabled && items.length > 0 && (
        lugandaAudioRequiresPro && !isProSubscriptionCurrent(rider) ? (
          <Link
            href={providerHosted ? "/business#rider-pro" : "/account#rider-pro"}
            className="flex items-center gap-2 rounded-full border border-gold bg-gold/10 px-4 py-2 text-sm font-bold text-ink"
          >
            <Crown className="h-4 w-4 text-gold" strokeWidth={2} aria-hidden />
            Upgrade to Pro to listen in Luganda
          </Link>
        ) : (
          <LugandaListPlayer orderId={orderId} />
        )
      )}

      {(canCancel || (order.is_ride && order.stage === "Match" && order.payment_rail === "escrow")) && (
        <Accordion title="More" icon={Ellipsis}>
      {order.is_ride && order.stage === "Match" && order.payment_rail === "escrow" && (
        <div className="space-y-2">
          <p className="text-sm text-ink-500">Waiting for the customer to pay? If they haven&apos;t paid, you can close this ride and take another job.</p>
          <button type="button" disabled={busy} onClick={closeUnpaid} className="w-full rounded-full border border-[var(--border-faint)] py-2 text-sm font-bold text-ink disabled:opacity-60">
            Customer hasn&apos;t paid — close ride
          </button>
        </div>
      )}
      {canCancel && (
        <div className="space-y-2">
          {!confirmCancel ? (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="w-full text-center text-sm font-bold text-red-600"
            >
              {t("job_cancel_this_job")}
            </button>
          ) : (
            <div className="space-y-2 text-center">
              <p className="text-sm text-ink-500">{t("job_cancel_note")}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  className="flex-1 rounded-full border border-[var(--border-faint)] py-2 text-sm font-bold text-ink"
                >
                  {t("job_keep_job")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={cancelJob}
                  className="flex-1 rounded-full bg-red-600 py-2 text-sm font-bold text-white disabled:opacity-60"
                >
                  {t("job_yes_cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
        </Accordion>
      )}

      {order.customer_id && (
        <Link
          href={`/chat/${order.customer_id}`}
          className="home-card flex min-h-16 items-center gap-3 !rounded-2xl text-lg font-bold text-ink"
        >
          <MessageCircle className="h-6 w-6 text-gold" strokeWidth={2} aria-hidden />
          {t("job_open_fullscreen_chat")}
        </Link>
      )}
    </div>
  );
}
