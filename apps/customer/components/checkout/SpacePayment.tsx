"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CHECKOUT_METHODS, CheckoutMethodCards, type CheckoutMethod } from "../CheckoutMethodCards";
import { api, errorMessage } from "../../lib/api";
import { formatUgx } from "../../lib/order-display";
import { PaymentScreen } from "./PaymentScreen";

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
      {loading && <p role="status">Loading payment…</p>}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {!loading && quote && balance !== null && (
        <>
          <section className="home-card space-y-2" aria-label="Spaces payment summary">
            <h2 className="font-bold">{quote.title}</h2>
            <p className="flex justify-between gap-3 text-sm">
              <span>Total due</span>
              <span className="font-semibold">{formatUgx(quote.amount)}</span>
            </p>
            {quote.deposit > 0 && (
              <p className="flex justify-between gap-3 text-sm text-ink-500">
                <span>Refundable security deposit</span>
                <span>{formatUgx(quote.deposit)}</span>
              </p>
            )}
            {quote.fee > 0 && (
              <p className="flex justify-between gap-3 text-sm text-ink-500">
                <span>Included platform fee</span>
                <span>{formatUgx(quote.fee)}</span>
              </p>
            )}
            <p className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-2 text-sm">
              <span>Wallet balance</span>
              <span>{formatUgx(balance)}</span>
            </p>
          </section>

          {shortfall > 0 ? (
            <div className="space-y-4">
              <p className="text-sm text-ink-500">
                Add {formatUgx(shortfall)} to your wallet, then return here to confirm this booking.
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
                className="min-h-11 w-full rounded-full bg-gold px-4 text-sm font-semibold text-ink-gold"
              >
                Continue to wallet
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void pay()}
              className="min-h-11 w-full rounded-full bg-gold px-4 text-sm font-semibold text-ink-gold"
            >
              {busy ? "Confirming payment…" : `Pay ${formatUgx(quote.amount)}`}
            </button>
          )}
        </>
      )}
    </PaymentScreen>
  );
}
