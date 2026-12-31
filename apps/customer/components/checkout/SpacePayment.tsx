"use client";

import { Wallet } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CHECKOUT_METHODS, CheckoutMethodCards, type CheckoutMethod } from "../CheckoutMethodCards";
import { api, errorMessage } from "../../lib/api";
import { formatUgx } from "../../lib/order-display";
import { AskSomeoneToPay } from "./AskSomeoneToPay";
import { PaymentScreen } from "./PaymentScreen";
import "../spaces/spaces.css";

type SpaceCheckoutQuote = {
  title: string;
  cluster: string;
  item?: string;
  amount: number;
  deposit: number;
  fee: number;
  currency?: string;
};

export function SpacePayment({ id, children }: { id: string; children?: ReactNode }) {
  const router = useRouter();
  const search = useSearchParams();
  const item = (search.get("item") || "initial").trim() || "initial";

  const [quote, setQuote] = useState<SpaceCheckoutQuote | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [cardAvailable, setCardAvailable] = useState(false);
  const [method, setMethod] = useState<CheckoutMethod>("mobile_money");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const path = `/checkout/${encodeURIComponent(id)}${item === "initial" ? "" : `?item=${encodeURIComponent(item)}`}`;
      const [q, wallet, options] = await Promise.all([
        api.spaces<SpaceCheckoutQuote>(path),
        api.getWallet(),
        api.getPaymentOptions().catch(() => ({ card: { available: false } })),
      ]);
      setQuote(q);
      setBalance(Number(wallet.balance ?? 0));
      setCardAvailable(Boolean(options?.card?.available));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id, item]);

  useEffect(() => {
    void load();
  }, [load]);

  const shortfall = quote && balance !== null ? Math.max(0, quote.amount - balance) : 0;
  const topupMethods = CHECKOUT_METHODS.filter(
    (m) => m.id === "mobile_money" || (m.id === "card" && cardAvailable),
  );

  async function pay() {
    if (!quote || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.spaces(`/checkout/${encodeURIComponent(id)}`, {
        item,
        amount: quote.amount,
      });
      router.replace(`/spaces/${encodeURIComponent(quote.cluster)}?bookings=1`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  function continueToWallet() {
    if (!quote || shortfall <= 0) return;
    const params = new URLSearchParams({
      tab: "topup",
      amount: String(shortfall),
      method: method === "card" && cardAvailable ? "card" : "mobile_money",
      space: id,
      item,
    });
    router.push(`/wallet?${params.toString()}`);
  }

  return (
    <PaymentScreen>
      {children}
      {loading && (
        <div role="status" className="sp-stack-sm">
          <div className="ph-skeleton h-40" />
          <span className="sr-only">Loading payment…</span>
        </div>
      )}
      {error && (
        <div role="alert" className="sp-banner sp-banner--danger">
          {error}
        </div>
      )}
      {!loading && quote && balance !== null && (
        <div className="sp-stack">
          <section className="sp-card sp-card--pad sp-stack-sm" aria-label="Spaces payment summary">
            <h2 className="text-lg font-bold">{quote.title}</h2>
            <div className="space-y-2 text-sm">
              <p className="flex justify-between gap-3">
                <span className="text-ink-500">Total due</span>
                <span className="text-base font-bold">{formatUgx(quote.amount)}</span>
              </p>
              {quote.deposit > 0 && (
                <p className="flex justify-between gap-3 text-ink-500">
                  <span>Refundable security deposit</span>
                  <span>{formatUgx(quote.deposit)}</span>
                </p>
              )}
              {quote.fee > 0 && (
                <p className="flex justify-between gap-3 text-ink-500">
                  <span>Included platform fee</span>
                  <span>{formatUgx(quote.fee)}</span>
                </p>
              )}
              <p className="sp-divider flex items-center justify-between gap-3 pt-2.5">
                <span className="inline-flex items-center gap-1.5 text-ink-500">
                  <Wallet size={15} aria-hidden /> Wallet balance
                </span>
                <span className="font-semibold">{formatUgx(balance)}</span>
              </p>
            </div>
          </section>

          {shortfall > 0 ? (
            <div className="sp-stack-sm">
              <p className="text-sm text-ink-500">
                Add <strong>{formatUgx(shortfall)}</strong> to your wallet, then return here to confirm this booking.
              </p>
              <CheckoutMethodCards
                methods={topupMethods}
                method={method}
                onChange={setMethod}
                disabled={busy}
              />
              <button
                type="button"
                disabled={busy}
                onClick={continueToWallet}
                className="ph-primary"
              >
                Continue to wallet
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void pay()}
              className="ph-primary"
            >
              {busy ? "Confirming payment…" : `Pay ${formatUgx(quote.amount)}`}
            </button>
          )}
          {quote.amount >= 500 && (
            <AskSomeoneToPay
              mode="spaces"
              title={quote.title}
              amountUgx={Math.round(quote.amount)}
              entityType="space_booking"
              entityId={id}
              merchantOrFacilityName={quote.title}
              disabled={busy}
            />
          )}
        </div>
      )}
    </PaymentScreen>
  );
}
