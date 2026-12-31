"use client";

import { CLEARANCE_MODE_LABELS, type ClearanceRequest, type PurposeAccount } from "@peebee/shared";
import { CheckCircle2, MapPin, ShieldCheck, Smartphone, Store, Wallet, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Select } from "@peebee/shared/select";
import { PaperReceipt } from "../../../../components/PaperReceipt";
import { MobileNumberPicker } from "../../../../components/MobileNumberPicker";
import { api, errorMessage } from "../../../../lib/api";
import { formatUgx } from "../../../../lib/order-display";

type PaySource = "wallet" | "purpose_account" | "mtn_momo" | "airtel_money";

export default function PayForOrderPage() {
  const { id } = useParams<{ id: string }>();
  const [req, setReq] = useState<ClearanceRequest | null>(null);
  const [viewerRole, setViewerRole] = useState<"payer" | "requester" | null>(null);
  const [purposeAccounts, setPurposeAccounts] = useState<PurposeAccount[]>([]);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [source, setSource] = useState<PaySource>("wallet");
  const [purposeAccountId, setPurposeAccountId] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [paidReceipt, setPaidReceipt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rRes, wRes, pRes] = await Promise.all([
        api.getClearanceRequest(id),
        api.getWallet().catch(() => null),
        api.listPurposeAccounts().catch(() => ({ enabled: false, accounts: [] as PurposeAccount[] })),
      ]);
      setReq(rRes.request);
      setViewerRole(rRes.viewer_role);
      setWalletBalance(wRes?.balance != null ? Number(wRes.balance) : null);
      const accounts = pRes.accounts ?? [];
      setPurposeAccounts(accounts);
      if (accounts[0]?.id && !purposeAccountId) setPurposeAccountId(accounts[0].id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id, purposeAccountId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handlePay() {
    if (!req || busy || viewerRole !== "payer" || req.status !== "pending") return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.payClearanceRequest(req.id, {
        payment_source: source,
        purpose_account_id: source === "purpose_account" ? purposeAccountId || undefined : undefined,
        phone_number: source === "mtn_momo" || source === "airtel_money" ? phone.trim() || undefined : undefined,
      });
      if (res.pending) {
        setNotice(res.message ?? "Approve the payment prompt on your phone to finish paying.");
      } else {
        setPaidReceipt(res.receipt_ref ?? "PAID");
        setNotice(
          res.order_dispatched
            ? `Paid! ${req.requester_name ?? "The requester"}'s order is now on the way to them.`
            : `Paid! Receipt reference: ${res.receipt_ref ?? "Confirmed"}.`,
        );
      }
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDecline() {
    if (!req || busy || viewerRole !== "payer" || req.status !== "pending") return;
    setBusy(true);
    setError(null);
    try {
      await api.declineClearanceRequest(req.id);
      setNotice("You declined this payment request.");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!req || busy || viewerRole !== "requester" || req.status !== "pending") return;
    setBusy(true);
    setError(null);
    try {
      await api.cancelClearanceRequest(req.id);
      setNotice("Payment request cancelled.");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const insufficientWallet = source === "wallet" && walletBalance !== null && req != null && walletBalance < req.amount_ugx;

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-5 pb-28 pt-6">
      <h1 className="page-title">Review &amp; pay</h1>

      {loading && <div className="home-card h-44 animate-pulse !rounded-2xl" aria-busy="true" aria-label="Loading" />}

      {notice && (
        <div role="status" className="home-card flex items-start gap-3 !rounded-2xl border border-gold/40">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-gold" aria-hidden />
          <p className="text-sm text-ink">{notice}</p>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-ink/15 bg-surface-2 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </p>
      )}

      {!loading && req && (
        <>
          <PaperReceipt
            eyebrow={CLEARANCE_MODE_LABELS[req.mode] ?? req.mode}
            title={req.title}
            meta={req.status === "paid" || paidReceipt ? `REF ${req.receipt_ref ?? paidReceipt}` : `#${req.id.slice(-6).toUpperCase()}`}
            stamp={
              req.status === "paid"
                ? { label: "PAID", tone: "paid" }
                : req.status === "pending"
                  ? { label: "PENDING", tone: "pending" }
                  : { label: req.status.toUpperCase(), tone: "cancelled" }
            }
          >
            <div className="space-y-3 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-ink-500">{viewerRole === "payer" ? "Requested by" : "Sent to"}</span>
                <span className="font-bold text-ink">{viewerRole === "payer" ? req.requester_name ?? "Peebee user" : req.payer_name ?? "Peebee user"}</span>
              </div>
              {req.merchant_or_facility_name && (
                <div className="flex items-center gap-2 text-ink-500">
                  <Store className="h-4 w-4 shrink-0" aria-hidden />
                  <span>{req.merchant_or_facility_name}</span>
                </div>
              )}
              {req.delivery_address && (
                <div className="flex items-center gap-2 text-ink-500">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                  <span>Delivered directly to: {req.delivery_address}</span>
                </div>
              )}
              {req.note && (
                <p className="rounded-xl bg-gold/10 px-3 py-2 text-xs leading-5 text-ink">{req.note}</p>
              )}
              {req.is_medical_private && viewerRole === "payer" && (
                <p className="flex items-center gap-2 text-xs text-ink-500">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-gold" aria-hidden />
                  Medical item details are kept private.
                </p>
              )}
              {req.items.length > 0 && (
                <div className="space-y-1.5 border-t border-[var(--border-faint)] pt-2.5">
                  {req.items.map((item, idx) => (
                    <div key={`${item.name}-${idx}`} className="flex items-baseline justify-between gap-2 text-xs text-ink">
                      <span className="min-w-0 truncate">
                        {item.quantity > 1 ? `${item.quantity} × ` : ""}
                        {item.name}
                      </span>
                      <span className="shrink-0 font-mono tabular-nums">
                        {item.line_total_ugx > 0 ? formatUgx(item.line_total_ugx) : "Included"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="receipt-rule" aria-hidden />
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs font-extrabold uppercase tracking-wider text-ink">Total to pay</span>
                <span className="font-mono text-xl font-black tabular-nums text-ink">{formatUgx(req.amount_ugx)}</span>
              </div>
            </div>
          </PaperReceipt>

          {viewerRole === "payer" && req.status === "pending" && (
            <section className="home-card space-y-4 !rounded-2xl">
              <div className="filter-bar" role="tablist" aria-label="Payment source">
                <button type="button" role="tab" aria-selected={source === "wallet"} onClick={() => setSource("wallet")}>
                  Wallet
                </button>
                {purposeAccounts.length > 0 && (
                  <button type="button" role="tab" aria-selected={source === "purpose_account"} onClick={() => setSource("purpose_account")}>
                    Purpose Account
                  </button>
                )}
                <button type="button" role="tab" aria-selected={source === "mtn_momo"} onClick={() => setSource("mtn_momo")}>
                  MTN MoMo
                </button>
                <button type="button" role="tab" aria-selected={source === "airtel_money"} onClick={() => setSource("airtel_money")}>
                  Airtel Money
                </button>
              </div>

              {source === "wallet" && (
                <div className="space-y-1 text-sm">
                  <div className="flex items-center gap-2 text-ink-500">
                    <Wallet className="h-4 w-4" aria-hidden />
                    <span>Peebee Wallet balance</span>
                  </div>
                  <p className="text-xl font-bold text-ink">
                    {walletBalance == null ? "Unavailable" : formatUgx(walletBalance)}
                  </p>
                  {insufficientWallet && (
                    <p role="alert" className="text-xs text-red-700">
                      Insufficient balance. <Link href="/wallet" className="underline">Top up your wallet</Link> or pick Mobile Money.
                    </p>
                  )}
                </div>
              )}

              {source === "purpose_account" && purposeAccounts.length > 0 && (
                <div className="space-y-2">
                  <label htmlFor="pay-purpose-account" className="block text-xs font-semibold text-ink-500">
                    Select Purpose Account
                  </label>
                  <Select
                    id="pay-purpose-account"
                    value={purposeAccountId}
                    onValueChange={setPurposeAccountId}
                    className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm"
                  >
                    {purposeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatUgx(acc.balance_ugx)})
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              {(source === "mtn_momo" || source === "airtel_money") && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-ink-500">
                    <Smartphone className="h-4 w-4" aria-hidden />
                    <span>Enter your {source === "mtn_momo" ? "MTN MoMo" : "Airtel Money"} number</span>
                  </div>
                  <MobileNumberPicker purpose="payment" value={phone} onChange={setPhone} prominent autoSave />
                </div>
              )}

              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy || insufficientWallet || ((source === "mtn_momo" || source === "airtel_money") && phone.trim().length < 9)}
                  onClick={() => void handlePay()}
                  className="min-h-12 w-full rounded-xl bg-gold px-4 py-3 text-sm font-bold text-ink disabled:opacity-50"
                >
                  {busy ? "Processing…" : `Pay ${formatUgx(req.amount_ugx)}`}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDecline()}
                  className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-faint)] px-4 py-2.5 text-sm font-semibold text-ink-500 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" aria-hidden />
                  Decline request
                </button>
              </div>
            </section>
          )}

          {viewerRole === "requester" && req.status === "pending" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCancel()}
              className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] px-4 py-2.5 text-sm font-semibold text-ink-500 disabled:opacity-50"
            >
              {busy ? "Cancelling…" : "Cancel request"}
            </button>
          )}

          <div className="flex items-center justify-between text-sm">
            <Link href="/notifications" className="font-semibold text-ink-500 underline">
              Back to inbox
            </Link>
            <Link href="/wallet/clearance" className="font-semibold text-ink-500 underline">
              All payment requests
            </Link>
          </div>
        </>
      )}
    </main>
  );
}
