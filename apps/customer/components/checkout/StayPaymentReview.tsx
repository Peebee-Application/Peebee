"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { StayCheckoutTarget } from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { formatUgx } from "../../lib/order-display";
import { SpacePayment } from "./SpacePayment";
import { PaymentScreen } from "./PaymentScreen";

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
        <p>Held until {time.format(target.holdUntil)} EAT</p>
        <p>
          {time.format(target.quote.startsAt)} to {time.format(target.quote.endsAt)} EAT
        </p>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} onClick={() => void leave()}>
          Release hold and return to Stay
        </button>
      </SpacePayment>
    );
  if (target?.paymentAvailable && target.status === "confirmed")
    return (
      <PaymentScreen>
        <p>Stay confirmed.</p>
        <button onClick={() => router.replace("/spaces/stay?bookings=1")}>Open booking</button>
      </PaymentScreen>
    );
  return (
    <PaymentScreen>
      {!target && !error && <p role="status">Loading Stay checkout…</p>}
      {target && (
        <>
          <section className="home-card space-y-3" aria-label="Stay booking summary">
            <h2 className="font-bold">{target.title}</h2>
            <p className="text-sm text-ink-500">
              {time.format(target.quote.startsAt)} to {time.format(target.quote.endsAt)} EAT
            </p>
            {target.quote.lines.map((line, index) => (
              <p key={index} className="flex justify-between gap-3 text-sm">
                <span>{line.label}</span>
                <span>{formatUgx(line.amountUgx)}</span>
              </p>
            ))}
            <p className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-2 font-bold">
              <span>Total</span>
              <span>{formatUgx(target.quote.totalUgx)}</span>
            </p>
          </section>
          <p role="status" className="rounded-xl bg-gold/10 p-3 text-sm">
            {held
              ? `Sandbox only. Held until ${time.format(target.holdUntil)} EAT. Payment is not enabled and the booking is not confirmed.`
              : "This hold is no longer active. Check Bookings for confirmed stays."}
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void leave()}
        disabled={busy}
        className="min-h-11 rounded-full border border-[var(--border-faint)] px-4 text-sm font-semibold"
      >
        {held ? "Release hold and return to Stay" : "Return to Stay"}
      </button>
    </PaymentScreen>
  );
}
