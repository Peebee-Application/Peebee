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
  if (!open) throw new Error("Clarion Practice review must be inside its provider");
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
  const [error, setError] = useState(false);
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
    confirmationLabel: payment ? "Slide to confirm practice payment" : "Slide to confirm practice signature",
    label: payment ? "Pay in Practice" : "Sign petition",
    detail: total,
    sublabel: payment ? method === "wallet" ? "Practice Wallet" : "Practice Mobile Money" : "Practice signature",
    icon: payment ? undefined : FileSignature,
    onClick: () => {
      if (settled.current || !isCustomerUiPractice()) return;
      settled.current = true;
      try { review.onConfirm(); cancel(); }
      catch { settled.current = false; setError(true); throw new Error("Practice confirmation failed"); }
    },
  }, 10);

  return (
    <section className="space-y-5" aria-label={payment ? "Practice checkout" : "Practice signing"}>
      <h1 ref={heading} tabIndex={-1} className="page-title">{payment ? "Checkout" : "Review and sign"}</h1>
      <p className="rounded-xl bg-gold/10 p-3 text-sm text-ink">
        {payment ? "Practice only. No charge is made and no payment details are collected." : "Practice only. This records a fictional signature. No name or personal details are sent."}
      </p>
      {payment && <CheckoutMethodCards methods={METHODS} method={method} onChange={setMethod} />}
      <section className="home-card space-y-2">
        <h2 className="text-base font-bold text-ink">{review.name}</h2>
        {payment ? <>
          <p className="text-sm text-ink-500">{review.purpose}</p>
          {review.description && <p className="text-sm text-ink-500">{review.description}</p>}
          <div className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-3 text-lg font-bold text-ink"><span>Total</span><span>{total}</span></div>
        </> : <p className="text-sm text-ink-500">{review.description}</p>}
      </section>
      {error && <p role="alert" className="text-sm text-ink">Nothing was recorded. Please try again.</p>}
    </section>
  );
}
