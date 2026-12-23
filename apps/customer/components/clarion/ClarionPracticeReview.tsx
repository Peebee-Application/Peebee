"use client";

import { FileSignature } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { formatUgx } from "../../lib/order-display";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { CHECKOUT_METHODS, CheckoutMethodCards, type CheckoutMethod } from "../CheckoutMethodCards";

type Confirmation = { name: string; description?: string; onConfirm: () => void } & (
  | { type: "payment"; purpose: string; amount: number }
  | { type: "signature" }
);
const ReviewContext = createContext<((review: Confirmation) => void) | null>(null);
const METHODS = CHECKOUT_METHODS.filter(item => item.id === "wallet" || item.id === "mobile_money");

export function useClarionPracticeReview() {
  const open = useContext(ReviewContext);
  if (!open) throw new Error("Clarion review must be inside its provider");
  return open;
}

export function ClarionPracticeReviewProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [review, setReview] = useState<{ pathname: string; confirmation: Confirmation } | null>(null);
  const active = review?.pathname === pathname ? review.confirmation : null;
  if (review && !active) setReview(null);
  const cancel = () => setReview(null);
  return (
    <ReviewContext.Provider value={confirmation => {
      if (!isCustomerUiPractice()) return;
      if (confirmation.type === "payment" && (!Number.isSafeInteger(confirmation.amount) || confirmation.amount <= 0)) return;
      setReview({ pathname, confirmation });
    }}>
      <div hidden={!!active} className="space-y-5">{children}</div>
      {active && <ReviewScreen review={active} cancel={cancel} />}
    </ReviewContext.Provider>
  );
}

function ReviewScreen({ review, cancel }: { review: Confirmation; cancel: () => void }) {
  const [method, setMethod] = useState<CheckoutMethod>("wallet");
  const [outcome, setOutcome] = useState<"succeed" | "decline">("succeed");
  const [error, setError] = useState<string | null>(null);
  const settled = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const payment = review.type === "payment";
  const total = payment ? formatUgx(review.amount) : undefined;

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);
  useRegisterNavBack(true, cancel, 10);
  useRegisterNavPrimaryAction({
    tone: "gold",
    confirmation: true,
    confirmationLabel: payment ? (error ? "Slide to retry" : "Slide to pay") : "Slide to sign",
    label: payment ? (error ? "Retry payment" : "Pay") : "Sign petition",
    detail: total,
    sublabel: payment ? method === "wallet" ? "Wallet" : "Mobile Money" : undefined,
    icon: payment ? undefined : FileSignature,
    onClick: () => {
      if (settled.current || !isCustomerUiPractice()) return;
      if (payment && outcome === "decline") {
        setError("Simulated payment declined in Practice (insufficient sandbox balance). Switch to Simulate success and retry — no real money moved.");
        return;
      }
      settled.current = true;
      try { review.onConfirm(); cancel(); }
      catch { settled.current = false; setError("Nothing was recorded. Please try again."); throw new Error("Confirmation failed"); }
    },
  }, 10);

  return (
    <section className="space-y-5" aria-label={payment ? "Checkout" : "Signing"}>
      <h1 ref={heading} tabIndex={-1} className="page-title">{payment ? "Checkout" : "Review and sign"}</h1>
      {payment && <CheckoutMethodCards methods={METHODS} method={method} onChange={setMethod} />}
      <section className="home-card space-y-2">
        <h2 className="text-base font-bold text-ink">{review.name}</h2>
        {payment ? <>
          <p className="text-sm text-ink-500">{review.purpose}</p>
          {review.description && <p className="text-sm text-ink-500">{review.description}</p>}
          <div className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-3 text-lg font-bold text-ink"><span>Total</span><span>{total}</span></div>
        </> : <p className="text-sm text-ink-500">{review.description}</p>}
      </section>
      {payment && (
        <section className="home-card space-y-2" aria-label="Practice checkout outcome">
          <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Practice simulation</p>
          <div className="filter-bar flex flex-wrap gap-2" role="group" aria-label="Simulated payment result">
            <button type="button" className="clr-btn" aria-pressed={outcome === "succeed"} onClick={() => { setOutcome("succeed"); setError(null); }}>Simulate success</button>
            <button type="button" className="clr-btn" aria-pressed={outcome === "decline"} onClick={() => setOutcome("decline")}>Simulate decline (test retry)</button>
          </div>
          <p className="text-xs text-ink-500">Practice checkout only. No real wallet debit, mobile money prompt, or charge occurs.</p>
        </section>
      )}
      {error && (
        <div role="alert" className="home-card space-y-2 border border-red-300 bg-red-50/70 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
          <p className="font-semibold">{error}</p>
          <button type="button" className="clr-btn clr-btn--gold" onClick={() => { setOutcome("succeed"); setError(null); }}>Switch to success &amp; retry</button>
        </div>
      )}
    </section>
  );
}
