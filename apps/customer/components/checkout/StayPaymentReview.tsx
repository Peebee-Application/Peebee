"use client";

import { CheckCircle2, Clock3 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { StayCheckoutTarget } from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { formatUgx } from "../../lib/order-display";
import { SpacePayment } from "./SpacePayment";
import { PaymentScreen } from "./PaymentScreen";
import "../spaces/spaces.css";

const time = new Intl.DateTimeFormat("en-UG", {
  timeZone: "Africa/Kampala",
  dateStyle: "medium",
  timeStyle: "short",
});

export function StayPaymentReview({ id }: { id: string }) {
  const router = useRouter();
  const [target, setTarget] = useState<StayCheckoutTarget | null>(null);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getStayCheckout(id)
      .then((result) => {
        if (active) setTarget(result.checkout);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (target?.status !== "held") return;
    const timeout = window.setTimeout(() => setExpired(true), Math.max(0, target.holdUntil - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [target]);

  async function leave() {
    if (busy) return;
    if (target?.status === "held" && !expired) {
      setBusy(true);
      setError("");
      try {
        await api.releaseStayCheckout(id);
      } catch (err) {
        setError(errorMessage(err));
        setBusy(false);
        return;
      }
    }
    router.replace("/spaces/stay");
  }
  useRegisterNavBack(true, () => void leave());

  const held = target?.status === "held" && !expired;

  if (target?.paymentAvailable && held)
    return (
      <SpacePayment id={id}>
        <div className="sp-stack-sm">
          <div className="sp-banner sp-banner--gold">
            <Clock3 size={18} className="mt-0.5 shrink-0 text-gold" aria-hidden />
            <div>
              <p className="font-bold">Held until {time.format(target.holdUntil)} EAT</p>
              <p className="text-xs text-ink-500">
                {time.format(target.quote.startsAt)} to {time.format(target.quote.endsAt)} EAT
              </p>
            </div>
          </div>
          {error && (
            <div role="alert" className="sp-banner sp-banner--danger">
              {error}
            </div>
          )}
          <button type="button" className="ph-secondary" disabled={busy} onClick={() => void leave()}>
            Release hold and return to Stay
          </button>
        </div>
      </SpacePayment>
    );

  if (target?.paymentAvailable && target.status === "confirmed")
    return (
      <PaymentScreen>
        <div className="ph-empty">
          <span className="ph-icon-chip">
            <CheckCircle2 size={24} className="text-green" aria-hidden />
          </span>
          <h2 className="text-xl font-bold">Stay confirmed.</h2>
          <button
            type="button"
            className="ph-primary"
            onClick={() => router.replace("/spaces/stay?bookings=1")}
          >
            Open booking
          </button>
        </div>
      </PaymentScreen>
    );

  return (
    <PaymentScreen>
      {!target && !error && (
        <div role="status" className="sp-stack-sm">
          <div className="ph-skeleton h-40" />
          <span className="sr-only">Loading Stay checkout…</span>
        </div>
      )}
      {target && (
        <div className="sp-stack">
          <section className="sp-card sp-card--pad sp-stack-sm" aria-label="Stay booking summary">
            <h2 className="text-lg font-bold">{target.title}</h2>
            <p className="text-sm text-ink-500">
              {time.format(target.quote.startsAt)} to {time.format(target.quote.endsAt)} EAT
            </p>
            <div className="space-y-2 pt-1 text-sm">
              {target.quote.lines.map((line, index) => (
                <p key={index} className="flex justify-between gap-3">
                  <span className="text-ink-500">{line.label}</span>
                  <span>{formatUgx(line.amountUgx)}</span>
                </p>
              ))}
              <p className="sp-divider flex justify-between gap-3 pt-2.5 text-base font-bold">
                <span>Total</span>
                <span>{formatUgx(target.quote.totalUgx)}</span>
              </p>
            </div>
          </section>
          <div role="status" className="sp-banner sp-banner--gold">
            <Clock3 size={18} className="mt-0.5 shrink-0 text-gold" aria-hidden />
            <p>
              {held
                ? `Sandbox only. Held until ${time.format(target.holdUntil)} EAT. Payment is not enabled and the booking is not confirmed.`
                : "This hold is no longer active. Check Bookings for confirmed stays."}
            </p>
          </div>
        </div>
      )}
      {error && (
        <div role="alert" className="sp-banner sp-banner--danger">
          {error}
        </div>
      )}
      <button type="button" onClick={() => void leave()} disabled={busy} className="ph-secondary">
        {held ? "Release hold and return to Stay" : "Return to Stay"}
      </button>
    </PaymentScreen>
  );
}
