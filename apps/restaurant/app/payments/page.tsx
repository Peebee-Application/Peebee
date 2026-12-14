"use client";

import { isPracticeMode, practicePaymentCode, type MerchantPayment } from "@peebee/shared";
import { CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";

const money = (amount: number) => `UGX ${Number(amount).toLocaleString("en-UG")}`;

export default function MerchantPaymentConfirmationPage() {
  const [paymentId, setPaymentId] = useState("");
  const [payment, setPayment] = useState<MerchantPayment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (isPracticeMode()) setPaymentId(practicePaymentCode()); }, []);

  async function lookUp(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setPayment(null);
    try {
      const result = await api.merchantPayment(paymentId.trim());
      setPayment(result.payment);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!payment) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.confirmMerchantPayment(payment.id, payment.amount);
      setPayment(result.payment);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const complete = payment && ["available", "held", "settlement_pending", "paid"].includes(payment.status);

  return (
    <div className="pz-page pz-split">
      <header className="pz-head">
        <div><p className="pz-kicker">Cash on pickup</p><h1 className="pz-title">Rider payment</h1></div>
      </header>

      {error && <p role="alert" className="pv-alert pz-full !m-0">{error}</p>}

      <div className="pz-side pz-col">
        <form onSubmit={lookUp} className="home-card space-y-3 p-5">
          <label htmlFor="payment-id" className="block text-base font-bold">Payment code from the rider</label>
          <input
            id="payment-id"
            required
            value={paymentId}
            onChange={(event) => setPaymentId(event.target.value)}
            placeholder="Payment code"
            autoCapitalize="none"
            className="min-h-14 w-full rounded-2xl px-4 text-lg"
          />
          <button disabled={busy || !paymentId.trim()} className="min-h-14 w-full rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-60">
            {busy ? "Checking…" : "Check payment"}
          </button>
        </form>
        <p className="px-1 text-sm text-ink-500">Check the goods and amount together first. Never confirm a different amount.</p>
      </div>

      <div className="pz-col">
        {payment ? (
          <section className="home-card space-y-4 p-5" aria-live="polite">
            <div>
              <p className="text-base text-ink-500">Rider asks for</p>
              <p className="mt-1 text-4xl font-black tabular-nums text-ink">{money(payment.amount)}</p>
              <p className="mt-1 text-base text-ink-500">{payment.outlet_name ?? "Your outlet"}</p>
            </div>
            {complete ? (
              <div className="flex items-center gap-2 rounded-2xl bg-green/10 p-4 text-lg font-bold text-green">
                <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden />
                <span>{payment.status === "held" ? "Confirmed (held for review)" : "Confirmed"}</span>
              </div>
            ) : payment.status === "awaiting_confirmation" ? (
              <button type="button" disabled={busy} onClick={confirm} className="min-h-16 w-full rounded-full bg-gold px-4 text-xl font-extrabold text-ink-gold disabled:opacity-60">
                {busy ? "Confirming…" : "Confirm"}
              </button>
            ) : (
              <p className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-base text-ink-500">Cannot confirm: {payment.status.replaceAll("_", " ")}.</p>
            )}
          </section>
        ) : (
          <section className="home-card hidden p-6 text-base text-ink-500 min-[768px]:block">
            Enter the code the rider shows you. The amount and outlet appear here before you confirm.
          </section>
        )}
      </div>
    </div>
  );
}
