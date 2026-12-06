"use client";

import { Select } from "@peebee/shared/select";
import type {
  CardInput,
  CustomerWalletSummary,
  PaymentNextAction,
  PaymentOptions,
  WalletShareReceived,
} from "@peebee/shared";
import { detectMobileMoneyNetwork, mobileMoneyNetworkLabel } from "@peebee/shared";
import { CheckCircle2, CreditCard, Smartphone, Sparkles, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CardFields, CardHostedNote, CardPaymentSteps, cardFromForm, emptyCard, type CardForm } from "../../../components/CardPayment";
import { MobileNumberPicker } from "../../../components/MobileNumberPicker";
import { api, errorMessage } from "../../../lib/api";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../../lib/nav-primary-action";
import { formatUgx } from "../../../lib/order-display";
import { useLivePolling } from "../../../lib/use-live-polling";
import { useNetworkStatus } from "../../../lib/use-network-status";

type Method = "mobile_money" | "card" | "wallet";
type CheckoutKind = "course" | "bundle" | "plan";

type CheckoutItem = {
  kind: CheckoutKind;
  targetId: string;
  courseId: string;
  title: string;
  subtitle: string;
  schoolId?: string;
  schoolName: string;
  baseAmount: number;
  days?: number;
  courseCount?: number;
};

const METHODS = [
  { id: "mobile_money", label: "Mobile Money", icon: Smartphone },
  { id: "card", label: "Card", icon: CreditCard },
  { id: "wallet", label: "Wallet", icon: Wallet },
] as const;

function LearnCheckoutInner() {
  const router = useRouter();
  const params = useSearchParams();
  const online = useNetworkStatus();

  const kind = (params.get("kind") === "bundle" || params.get("kind") === "plan" ? params.get("kind") : "course") as CheckoutKind;
  const targetId = params.get("id") ?? params.get("course") ?? "";
  const courseId = params.get("course") ?? targetId;
  const initialCoupon = (params.get("coupon") ?? "").trim().toUpperCase();
  const cohortId = params.get("cohort") ?? "";
  const returnTopupId = params.get("topup_return");

  const [item, setItem] = useState<CheckoutItem | null>(null);
  const [loadingItem, setLoadingItem] = useState(true);
  const [method, setMethod] = useState<Method>("mobile_money");
  const [phone, setPhone] = useState("");
  const [wallets, setWallets] = useState<CustomerWalletSummary[] | null>(null);
  const [shares, setShares] = useState<WalletShareReceived[]>([]);
  const [walletKey, setWalletKey] = useState("primary");
  const [walletError, setWalletError] = useState<string | null>(null);
  const [payOptions, setPayOptions] = useState<PaymentOptions | null>(null);
  const [cardForm, setCardForm] = useState<CardForm>(emptyCard);
  const [cardStep, setCardStep] = useState<{ paymentId: string; card: CardInput; action: PaymentNextAction } | null>(null);
  const [pendingTopupId, setPendingTopupId] = useState<string | null>(returnTopupId);
  const [codeInput, setCodeInput] = useState(initialCoupon);
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [discountUgx, setDiscountUgx] = useState(0);
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState<{
    headline: string;
    detail: string;
    paidUgx: number;
    expiresAt?: string | null;
  } | null>(null);

  const paying = useRef(false);
  const finalizing = useRef(false);

  const loadWallets = useCallback(async () => {
    try {
      const [own, shared] = await Promise.all([api.getWallets(), api.getWalletShares()]);
      setWallets(own.wallets);
      setShares(shared.received.filter((w) => w.status === "active"));
      setWalletError(null);
    } catch (err) {
      setWalletError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void loadWallets();
    api.getPaymentOptions().then(setPayOptions).catch(() => setPayOptions(null));
  }, [loadWallets]);

  useEffect(() => {
    if (!courseId) {
      setError("Choose a course or pass to continue to payment.");
      setLoadingItem(false);
      return;
    }
    let active = true;
    setLoadingItem(true);
    api
      .getCatalogCourse(courseId)
      .then((res) => {
        if (!active) return;
        const c = res.course;
        if (kind === "bundle") {
          const bundle = (c.bundles ?? []).find((b) => b.id === targetId);
          if (!bundle) {
            setError("That bundle is no longer available.");
            return;
          }
          setItem({
            kind: "bundle",
            targetId: bundle.id,
            courseId: c.id,
            title: bundle.title,
            subtitle: `${bundle.courseCount} courses included · ${c.schoolName}`,
            schoolId: c.schoolId,
            schoolName: c.schoolName,
            baseAmount: bundle.priceUgx,
            courseCount: bundle.courseCount,
          });
        } else if (kind === "plan") {
          const plan = (c.plans ?? []).find((p) => p.id === targetId);
          if (!plan) {
            setError("That school pass is no longer available.");
            return;
          }
          setItem({
            kind: "plan",
            targetId: plan.id,
            courseId: c.id,
            title: plan.title,
            subtitle: `All courses at ${c.schoolName} for ${plan.days} days`,
            schoolId: c.schoolId,
            schoolName: c.schoolName,
            baseAmount: plan.priceUgx,
            days: plan.days,
          });
        } else {
          setItem({
            kind: "course",
            targetId: c.id,
            courseId: c.id,
            title: c.title,
            subtitle: `${c.schoolName} · Full course access`,
            schoolId: c.schoolId,
            schoolName: c.schoolName,
            baseAmount: c.priceUgx,
          });
        }
        setError(null);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoadingItem(false);
      });
    return () => {
      active = false;
    };
  }, [courseId, kind, targetId]);

  const applyCode = useCallback(
    async (explicitCode?: string) => {
      const code = (explicitCode ?? codeInput).trim().toUpperCase();
      if (!code || !courseId || kind !== "course") return;
      setCodeMessage(null);
      try {
        const res = await api.learnQuote(courseId, code);
        if (res.valid) {
          setAppliedCode(code);
          setDiscountUgx(res.discountUgx);
          setCodeMessage(`${code} applied — you save ${formatUgx(res.discountUgx)}`);
        } else {
          setAppliedCode(null);
          setDiscountUgx(0);
          setCodeMessage(res.message ?? "That code isn't valid for this course.");
        }
      } catch (err) {
        setCodeMessage(errorMessage(err));
      }
    },
    [codeInput, courseId, kind],
  );

  useEffect(() => {
    if (initialCoupon && kind === "course" && item) {
      void applyCode(initialCoupon);
    }
  }, [initialCoupon, kind, item, applyCode]);

  function removeCode() {
    setAppliedCode(null);
    setDiscountUgx(0);
    setCodeInput("");
    setCodeMessage(null);
  }

  const completeLearnPurchase = useCallback(async () => {
    if (!item || finalizing.current) return;
    finalizing.current = true;
    try {
      if (item.kind === "bundle") {
        const res = await api.learnBuyBundle(item.targetId);
        setCompleted({
          headline: "Bundle unlocked!",
          detail: `You now have access to ${res.enrolledIn} course${res.enrolledIn === 1 ? "" : "s"} from ${item.schoolName}.`,
          paidUgx: res.paidUgx,
        });
      } else if (item.kind === "plan") {
        const res = await api.learnSubscribe(item.targetId);
        // Enrol in the originating course right away using the new active pass so Start learning opens lessons directly.
        await api.learnEnroll(item.courseId, cohortId ? { cohortId } : {}).catch(() => undefined);
        setCompleted({
          headline: "Subscription active!",
          detail: `All published courses at ${item.schoolName} are now unlocked.`,
          paidUgx: res.paidUgx,
          expiresAt: res.expiresAt,
        });
      } else {
        const res = await api.learnEnroll(item.targetId, {
          ...(appliedCode ? { coupon: appliedCode } : {}),
          ...(cohortId ? { cohortId } : {}),
        });
        setCompleted({
          headline: "You're enrolled!",
          detail: `${item.title} is ready. Every lesson and activity is unlocked.`,
          paidUgx: res.paidUgx,
        });
      }
      setPendingTopupId(null);
      setCardStep(null);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
      setPendingTopupId(null);
    } finally {
      finalizing.current = false;
      setBusy(false);
      paying.current = false;
    }
  }, [item, appliedCode, cohortId]);

  // Poll pending Mobile Money / Card collection until confirmed, then unlock the course/pass immediately.
  useLivePolling(
    () => {
      if (!pendingTopupId || completed || !item) return;
      api
        .refreshTopup(pendingTopupId)
        .then((res) => {
          if (res.topup.status === "successful") {
            void completeLearnPurchase();
          } else if (res.topup.status === "failed") {
            setPendingTopupId(null);
            setBusy(false);
            paying.current = false;
            setError("Your payment did not complete. You can try again or choose another payment option.");
          }
        })
        .catch(() => undefined);
    },
    3000,
    [pendingTopupId, completed, item, completeLearnPurchase],
  );

  const cardAvailable = !!payOptions?.card.available;
  const cardDirect = cardAvailable && !!payOptions?.card.direct;
  const cardInput = cardFromForm(cardForm);

  const choices = useMemo(
    () => [
      ...(wallets ?? []).map((w) => ({
        key: w.id,
        name: w.isPrimary ? `${w.name} (main wallet)` : w.name,
        balance: w.balance,
        walletId: w.id,
        ownerId: undefined as string | undefined,
      })),
      ...shares.map((w) => ({
        key: `shared:${w.id}`,
        name: `${w.wallet_name} — ${w.owner_name}`,
        balance: w.owner_balance,
        walletId: w.wallet_id ?? "primary",
        ownerId: w.owner_id,
      })),
    ],
    [wallets, shares],
  );

  const selectedWallet = choices.find((w) => w.key === walletKey) ?? choices[0];
  const amount = item ? Math.max(0, item.baseAmount - discountUgx) : null;
  const network = detectMobileMoneyNetwork(phone);
  const pending = !!pendingTopupId;
  const methods = METHODS.filter((m) => m.id !== "card" || cardAvailable);
  const insufficient = method === "wallet" && selectedWallet?.balance != null && amount != null && selectedWallet.balance < amount;

  const disabled =
    busy ||
    pending ||
    !!cardStep ||
    !online ||
    !item ||
    amount == null ||
    (amount > 0 && method === "mobile_money" && !network) ||
    (amount > 0 && method === "card" && cardDirect && !cardInput) ||
    (amount > 0 && method === "wallet" && (!selectedWallet || selectedWallet.balance == null || insufficient));

  const pay = useCallback(async () => {
    if (disabled || paying.current || !item || amount == null) return;
    paying.current = true;
    setBusy(true);
    setError(null);
    try {
      if (amount === 0 || method === "wallet") {
        await completeLearnPurchase();
        return;
      }

      const returnQuery = new URLSearchParams({
        kind: item.kind,
        id: item.targetId,
        course: item.courseId,
        ...(appliedCode ? { coupon: appliedCode } : {}),
        ...(cohortId ? { cohort: cohortId } : {}),
      });
      const res = await api.topUpWallet({
        amount,
        method,
        ...(method === "mobile_money" ? { msisdn: phone } : {}),
        ...(method === "card" && cardDirect && cardInput ? { card: cardInput } : {}),
        returnPath: `/learn/checkout?${returnQuery.toString()}`,
      });

      if (res.redirectUrl) {
        window.location.href = res.redirectUrl;
        return;
      }
      if (method === "card" && cardInput && res.nextAction) {
        setCardStep({ paymentId: res.topupId, card: cardInput, action: res.nextAction });
        setBusy(false);
        paying.current = false;
        return;
      }
      setCardForm(emptyCard);
      setPendingTopupId(res.topupId);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
      paying.current = false;
    }
  }, [disabled, item, amount, method, completeLearnPurchase, appliedCode, cohortId, phone, cardDirect, cardInput]);

  const backHref = courseId ? `/learn/course/${encodeURIComponent(courseId)}` : "/learn";

  useRegisterNavBack(true, () => router.push(completed ? backHref : backHref));
  useRegisterNavPrimaryAction(
    completed
      ? {
          tone: "gold",
          label: "Start learning",
          sublabel: item?.title,
          onClick: () => router.replace(backHref),
        }
      : {
          tone: "gold",
          confirmation: true,
          label: amount === 0 ? "Enrol free" : kind === "plan" ? "Subscribe" : "Pay",
          detail: amount != null ? formatUgx(amount) : undefined,
          sublabel:
            !busy && !pending && method === "mobile_money" && network
              ? mobileMoneyNetworkLabel(network)
              : method === "wallet" && !busy && !pending
                ? "Wallet"
                : method === "card" && !busy && !pending
                  ? "Card"
                  : undefined,
          disabled,
          busy: busy || pending,
          onClick: () => void pay(),
        },
  );

  if (completed && item) {
    return (
      <div className="mx-auto max-w-lg space-y-5 px-5 pt-6 pb-28">
        <h1 className="page-title">Payment</h1>
        <section className="home-card space-y-4 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green/15 text-green">
            <CheckCircle2 className="h-7 w-7" aria-hidden />
          </span>
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-ink">{completed.headline}</h2>
            <p className="text-sm leading-6 text-ink-500">{completed.detail}</p>
          </div>
          <div className="space-y-2 border-t border-[var(--border-faint)] pt-4 text-left text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-ink-500">Item</span>
              <span className="font-semibold text-ink text-right">{item.title}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink-500">School</span>
              <span className="font-semibold text-ink text-right">{item.schoolName}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink-500">Paid</span>
              <span className="font-bold text-ink">{formatUgx(completed.paidUgx)}</span>
            </div>
            {completed.expiresAt && (
              <div className="flex justify-between gap-3">
                <span className="text-ink-500">Valid until</span>
                <span className="font-semibold text-ink">
                  {new Date(completed.expiresAt.replace(" ", "T") + (completed.expiresAt.includes("Z") ? "" : "Z")).toLocaleDateString("en-UG", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-5 px-5 pt-6 pb-28">
      <h1 className="page-title">Payment</h1>

      {loadingItem ? (
        <div className="space-y-4">
          <div className="h-24 animate-pulse rounded-2xl bg-[rgb(var(--surface-muted))]" />
          <div className="h-44 animate-pulse rounded-2xl bg-[rgb(var(--surface-muted))]" />
        </div>
      ) : (
        <>
          {/* Exact same payment method selector as /orders/[id]/pay */}
          <fieldset disabled={busy || pending} className={`grid gap-2 ${methods.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
            <legend className="sr-only">Payment method</legend>
            {methods.map(({ id: value, label, icon: Icon }) => (
              <label key={value} className={`select-card relative min-h-24 cursor-pointer items-center justify-center gap-2 !px-1.5 text-center ${method === value ? "is-on" : ""}`}>
                <input
                  type="radio"
                  name="payment-method"
                  value={value}
                  checked={method === value}
                  onChange={() => setMethod(value)}
                  className="sr-only peer"
                />
                <Icon className="select-card__icon h-6 w-6" aria-hidden />
                <span className="select-card__title text-sm text-ink">{label}</span>
              </label>
            ))}
          </fieldset>

          {appliedCode && discountUgx > 0 && (
            <p className="rounded-xl bg-gold/10 p-3 text-sm leading-6 text-ink">
              Code {appliedCode} applied — you save {formatUgx(discountUgx)}.
            </p>
          )}

          {/* Exact same promo/coupon code row as /orders/[id]/pay */}
          {!pending && kind === "course" && item && item.baseAmount > 0 && (
            <div className="space-y-2">
              {appliedCode ? (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-semibold text-ink">Code {appliedCode}</span>
                  <button type="button" onClick={removeCode} className="font-semibold text-ink-500">
                    Remove
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Promo code"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                    placeholder="Promo or coupon code"
                    maxLength={40}
                    autoCapitalize="characters"
                    className="min-w-0 flex-1 rounded-xl border border-[var(--border-faint)] px-3 py-3 text-[15px]"
                  />
                  <button
                    type="button"
                    onClick={() => void applyCode()}
                    disabled={!codeInput.trim()}
                    className="rounded-xl bg-gold px-4 py-3 text-sm font-bold text-ink disabled:opacity-50"
                  >
                    Apply
                  </button>
                </div>
              )}
              {codeMessage && (
                <p className="text-sm text-ink-500" role="status">
                  {codeMessage}
                </p>
              )}
            </div>
          )}

          {/* Exact same .home-card payment method details block as /orders/[id]/pay */}
          <section className="home-card space-y-4">
            <fieldset disabled={busy || pending} hidden={method !== "mobile_money"} className="min-w-0">
              <MobileNumberPicker purpose="payment" value={phone} onChange={setPhone} prominent autoSave />
              <p className="mt-3 text-sm text-ink-500">Enter your MTN MoMo or Airtel Money number. We detect the network automatically.</p>
            </fieldset>

            {method === "card" &&
              (cardStep ? (
                <CardPaymentSteps
                  paymentId={cardStep.paymentId}
                  card={cardStep.card}
                  initial={cardStep.action}
                  onCancel={() => {
                    setCardStep(null);
                    setCardForm(emptyCard);
                  }}
                  onPending={() => {
                    setPendingTopupId(cardStep.paymentId);
                    setCardStep(null);
                    setCardForm(emptyCard);
                  }}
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
                {walletError ? (
                  <p role="alert" className="text-sm text-red-700">
                    {walletError}
                  </p>
                ) : wallets === null ? (
                  <p>Loading your wallets…</p>
                ) : (
                  <>
                    {choices.length > 1 && (
                      <div className="space-y-2">
                        <label htmlFor="payment-wallet" className="block text-sm font-semibold">
                          Select wallet
                        </label>
                        <Select
                          id="payment-wallet"
                          value={walletKey}
                          onValueChange={(value) => setWalletKey(value)}
                          disabled={busy || pending}
                          className="glass-panel min-h-14 w-full rounded-xl border border-[var(--border-faint)] px-3 text-base"
                        >
                          {choices.map((w) => (
                            <option key={w.key} value={w.key}>
                              {w.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )}
                    <p className="text-sm text-ink-500">{selectedWallet?.name}</p>
                    <p className="text-2xl font-bold text-ink">{selectedWallet?.balance == null ? "Balance unavailable" : formatUgx(selectedWallet.balance)}</p>
                    <p className="text-sm text-ink-500">Available balance</p>
                    {insufficient && (
                      <p role="alert" className="text-sm text-red-700">
                        This wallet has insufficient funds.{" "}
                        <Link href="/wallet" className="underline">
                          Top up your wallet
                        </Link>{" "}
                        or choose Mobile Money or Card.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            <p className="rounded-xl bg-gold/10 p-3 text-sm leading-6 text-ink">
              {item?.kind === "plan"
                ? `Your ${item.days}-day school pass unlocks every published course from ${item.schoolName} right away.`
                : item?.kind === "bundle"
                  ? `Your payment unlocks all ${item.courseCount} courses in this bundle immediately.`
                  : "Your payment unlocks immediate access to this course, its lessons, and certificate."}
            </p>
          </section>

          {/* Exact same .home-card order summary card as /orders/[id]/pay */}
          {item && (
            <section className="home-card space-y-2" aria-live="polite">
              <div className="flex items-start justify-between gap-3 pb-1">
                <div className="min-w-0">
                  <p className="text-base font-bold text-ink">{item.title}</p>
                  <p className="text-xs text-ink-500">{item.subtitle}</p>
                </div>
                {item.kind !== "course" && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gold/15 px-2.5 py-1 text-xs font-bold text-ink">
                    <Sparkles className="h-3 w-3 text-gold" aria-hidden />
                    {item.kind === "plan" ? `${item.days}d pass` : "Bundle"}
                  </span>
                )}
              </div>
              {discountUgx > 0 && (
                <>
                  <div className="flex justify-between text-sm text-ink-500">
                    <span>{item.kind === "plan" ? "Subscription" : "Course price"}</span>
                    <span>{formatUgx(item.baseAmount)}</span>
                  </div>
                  <div className="flex justify-between text-sm text-green">
                    <span>Coupon discount</span>
                    <span>−{formatUgx(discountUgx)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-2 text-lg font-bold text-ink">
                <span>Total</span>
                <span>{amount == null ? "Loading…" : formatUgx(amount)}</span>
              </div>
            </section>
          )}

          {pending && (
            <p role="status" className="rounded-xl bg-gold/10 p-4 text-sm">
              {method === "card"
                ? "We’re waiting for your bank to confirm the card payment. You will not be charged again."
                : "Approve the payment request on your phone. We’re waiting for confirmation. You will not be charged again."}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          {!online && (
            <p role="alert" className="text-sm text-ink-500">
              Connect to the internet to continue.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default function LearnCheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-lg space-y-4 px-5 pt-6">
          <h1 className="page-title">Payment</h1>
          <div className="h-44 animate-pulse rounded-2xl bg-[rgb(var(--surface-muted))]" />
        </div>
      }
    >
      <LearnCheckoutInner />
    </Suspense>
  );
}
