"use client";

import "./bills.css";
import {
  BadgeCheck,
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  ReceiptText,
  RotateCw,
  Search,
  Share2,
  Smartphone,
  Wallet,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BILLERS,
  BILL_CATEGORIES,
  BILL_FEE,
  BILL_QUICK_AMOUNTS,
  INITIAL_BILL_HISTORY,
  INITIAL_SAVED_ACCOUNTS,
  MOCK_TOKEN,
  MOCK_WALLET_BALANCE,
  billerById,
  formatNum,
  makeBillReference,
  makeLast4,
  methodLabel,
  ugx,
  type BillFormState,
  type BillMode,
  type BillPayMethod,
  type BillPayState,
  type BillPaymentRecord,
  type BillScreen,
  type BillStatus,
  type Biller,
  type SavedBillAccount,
} from "../../lib/bills-mock";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { isCustomerUiPractice } from "../../lib/practice/mode";

function IconBadge({ biller, size = 40 }: { biller: Biller; size?: number }) {
  const Icon = biller.icon;
  return (
    <span className="b-badge" style={{ width: size, height: size }}>
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.75} />
    </span>
  );
}

function StatusPill({ status }: { status: BillStatus }) {
  const cls = status === "Paid" ? "b-status-paid" : status === "Pending" ? "b-status-pending" : "b-status-failed";
  return (
    <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-medium leading-none ${cls}`}>
      {status}
    </span>
  );
}

function SectionHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="mb-3 flex h-6 items-center justify-between">
      <h2 className="text-[16px] font-bold leading-6 text-[var(--b-ink)]">{title}</h2>
      {action && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="flex h-6 items-center gap-0.5 text-[14px] font-medium text-[var(--b-ink-500)]"
        >
          {action}
          <ChevronRight size={16} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className="relative h-7 w-12 shrink-0 rounded-full border transition-colors"
      style={{
        background: on ? "var(--b-gold)" : "var(--b-muted)",
        borderColor: on ? "transparent" : "var(--b-line)",
      }}
    >
      <span
        className="absolute top-[3px] h-5 w-5 rounded-full transition-all"
        style={{
          left: on ? 25 : 3,
          background: on ? "#ffffff" : "var(--b-card)",
          boxShadow: "var(--b-shadow-tab)",
        }}
      />
    </button>
  );
}

function PaymentRow({ p, onClick, compact }: { p: BillPaymentRecord; onClick?: () => void; compact?: boolean }) {
  const b = billerById(p.biller);
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
      <IconBadge biller={b} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium leading-5 text-[var(--b-ink)]">{p.title}</span>
        <span className="mt-0.5 block truncate text-[13px] leading-4 text-[var(--b-ink-500)] tabular-nums">
          {compact ? p.date : `${b.short} · ${p.ref}`}
        </span>
        {!compact && <span className="mt-0.5 block text-[12px] leading-4 text-[var(--b-ink-500)]">{p.date}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="whitespace-nowrap text-[14px] font-medium text-[var(--b-ink)] tabular-nums">{ugx(p.amount)}</span>
        <StatusPill status={p.status} />
      </span>
    </button>
  );
}

export function BillsPanel() {
  const params = useSearchParams();
  const initialScreenParam = params.get("screen") as BillScreen | null;
  const initialBillerParam = params.get("biller");
  const validInitialScreen: BillScreen =
    initialScreenParam && ["home", "form", "review", "processing", "receipt", "history"].includes(initialScreenParam)
      ? initialScreenParam
      : "home";

  const [screen, setScreen] = useState<BillScreen>(validInitialScreen);
  const [returnTo, setReturnTo] = useState<BillScreen>("form");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("All");
  const [historyFilter, setHistoryFilter] = useState<string>("All");
  const [savedAccounts, setSavedAccounts] = useState<SavedBillAccount[]>([]);
  const [history, setHistory] = useState<BillPaymentRecord[]>([]);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [detail, setDetail] = useState<BillPaymentRecord | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [sharedNote, setSharedNote] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<BillPaymentRecord | null>(null);

  useEffect(() => {
    if (isCustomerUiPractice()) {
      setSavedAccounts(INITIAL_SAVED_ACCOUNTS);
      setHistory(INITIAL_BILL_HISTORY);
      setWalletBalance(MOCK_WALLET_BALANCE);
    }
  }, []);

  const startBillerId = initialBillerParam && BILLERS.some((b) => b.id === initialBillerParam) ? initialBillerParam : "uedcl";
  const [form, setForm] = useState<BillFormState>(() => {
    const b = billerById(startBillerId);
    const shouldPrefill = validInitialScreen !== "home" && isCustomerUiPractice();
    return {
      billerId: b.id,
      mode: (params.get("mode") as BillMode) === "b" ? "b" : "a",
      account: shouldPrefill ? b.ref : "",
      verified: shouldPrefill && (validInitialScreen === "review" || validInitialScreen === "processing" || validInitialScreen === "receipt"),
      save: false,
      nickname: "",
    };
  });
  const [pay, setPay] = useState<BillPayState>({ amount: 50000, method: "wallet" });

  useEffect(() => {
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "auto" });
  }, [screen]);

  const biller = billerById(form.billerId);
  const isAirtimeData = biller.cat === "Airtime & Data";
  const dataMode = isAirtimeData && form.mode === "b";
  const postpaid = biller.id === "uedcl" && form.mode === "b";
  const showDue = !!biller.due && (!biller.modes || postpaid || biller.id !== "uedcl");
  const prepaidBadge = !!biller.token && !postpaid;
  const canVerify = form.account.replace(/\s/g, "").length >= 6;
  const total = pay.amount + BILL_FEE;
  const insufficient = pay.method === "wallet" && total > walletBalance;
  const selectedBundle = dataMode && form.bundle !== undefined ? biller.bundles?.[form.bundle] : undefined;

  const openBiller = useCallback((id: string, mode: BillMode = "a", prefillAccount = "") => {
    setForm({ billerId: id, mode, account: prefillAccount, verified: false, save: false, nickname: "" });
    setReturnTo("form");
    setDetail(null);
    setScreen("form");
  }, []);

  const repeatPay = useCallback((s: SavedBillAccount) => {
    setForm({ billerId: s.biller, mode: s.mode ?? "a", account: s.account, verified: true, save: false, nickname: s.nick });
    setPay((prev) => ({ ...prev, amount: 50000 }));
    setReturnTo("home");
    setDetail(null);
    setScreen("review");
  }, []);

  const toReview = useCallback(() => {
    const b = billerById(form.billerId);
    const isPostpaid = b.id === "uedcl" && form.mode === "b";
    let nextAmount = 50000;
    if (b.cat === "Airtime & Data" && form.mode === "b" && form.bundle !== undefined && b.bundles?.[form.bundle]) {
      nextAmount = b.bundles[form.bundle]!.price;
    } else if (b.due && (isPostpaid || !b.modes || b.id !== "uedcl")) {
      nextAmount = b.due;
    }
    setPay((prev) => ({ ...prev, amount: nextAmount }));
    setReturnTo("form");
    setScreen("review");
  }, [form]);

  const finishPayment = useCallback(() => {
    const b = billerById(form.billerId);
    const isPostpaid = b.id === "uedcl" && form.mode === "b";
    const hasToken = !!b.token && !isPostpaid;
    const reference = makeBillReference();
    const record: BillPaymentRecord = {
      id: `h-${Date.now()}`,
      biller: b.id,
      title: form.nickname.trim() || b.name,
      account: form.account || b.ref,
      ref: `••••${makeLast4(form.account || b.ref)}`,
      date: "Just now",
      amount: pay.amount + BILL_FEE,
      status: "Paid",
      mode: form.mode,
      method: pay.method,
      reference,
      token: hasToken ? MOCK_TOKEN : undefined,
      units: hasToken ? (b.cat === "Solar" ? "14 days" : "78.4 kWh") : undefined,
    };
    setHistory((prev) => [record, ...prev]);
    if (pay.method === "wallet") setWalletBalance((prev) => Math.max(0, prev - (pay.amount + BILL_FEE)));
    if (form.save) {
      const nick = form.nickname.trim() || b.short;
      const accountVal = form.account || b.ref;
      setSavedAccounts((prev) => [
        { id: `s-${Date.now()}`, biller: b.id, nick, account: accountVal, last4: makeLast4(accountVal), mode: form.mode },
        ...prev.filter((item) => !(item.biller === b.id && item.account === accountVal)),
      ]);
    }
    setActiveReceipt(record);
    setScreen("receipt");
  }, [form, pay]);

  useEffect(() => {
    if (screen !== "processing") return;
    const timer = setTimeout(finishPayment, 2800);
    return () => clearTimeout(timer);
  }, [screen, finishPayment]);

  const handleCopyToken = useCallback(async (token: string) => {
    try {
      await navigator.clipboard.writeText(token.replace(/ /g, ""));
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  }, []);

  const handleShareReceipt = useCallback(async () => {
    const target = activeReceipt;
    const text = target
      ? `Peebee Receipt · ${target.title} · ${ugx(target.amount)} · Ref ${target.reference}`
      : `Peebee Receipt · ${biller.name} · ${ugx(total)}`;
    try {
      if (navigator.share) await navigator.share({ title: "Peebee Bill Receipt", text });
      else await navigator.clipboard.writeText(text);
    } catch {
      // Share cancelled or unavailable.
    }
    setSharedNote(true);
    setTimeout(() => setSharedNote(false), 2000);
  }, [activeReceipt, biller.name, total]);

  const openReceiptFromHistory = useCallback((record: BillPaymentRecord) => {
    setForm({
      billerId: record.biller,
      mode: record.mode ?? "a",
      account: record.account,
      verified: true,
      save: false,
      nickname: record.title,
    });
    setPay({ amount: Math.max(0, record.amount - BILL_FEE), method: record.method ?? "wallet" });
    setActiveReceipt(record);
    setDetail(null);
    setScreen("receipt");
  }, []);

  // Reworked CTAs -> standard Peebee Bottom Navigation dock!
  const navAction = useMemo(() => {
    if (screen === "form") {
      if (!form.verified) {
        return {
          label: "Verify",
          icon: BadgeCheck,
          disabled: !canVerify,
          onClick: () => setForm((prev) => ({ ...prev, verified: true })),
        };
      }
      return {
        label: "Continue",
        detail: selectedBundle ? ugx(selectedBundle.price) : undefined,
        disabled: dataMode && form.bundle === undefined,
        onClick: toReview,
      };
    }
    if (screen === "review") {
      return {
        label: `Slide to pay ${ugx(total)}`,
        confirmation: true,
        confirmationLabel: `Slide to pay ${ugx(total)}`,
        detail: ugx(total),
        disabled: pay.amount <= 0 || insufficient,
        onClick: () => setScreen("processing"),
      };
    }
    if (screen === "processing") {
      return {
        label: "Back to Bills",
        onClick: () => setScreen("home"),
      };
    }
    if (screen === "receipt") {
      return {
        label: sharedNote ? "Shared" : "Share receipt",
        icon: Share2,
        companion: {
          label: "Pay another",
          onClick: () => setScreen("home"),
        },
        onClick: handleShareReceipt,
      };
    }
    if (screen === "history" && detail) {
      const needsRetry = detail.status === "Failed" || detail.status === "Pending";
      return {
        label: needsRetry ? "Retry" : "View receipt",
        icon: needsRetry ? RotateCw : ReceiptText,
        companion: {
          label: "Close",
          onClick: () => setDetail(null),
        },
        onClick: () => {
          if (needsRetry) openBiller(detail.biller, detail.mode ?? "a", detail.account);
          else openReceiptFromHistory(detail);
        },
      };
    }
    return null;
  }, [
    canVerify,
    dataMode,
    detail,
    form.bundle,
    form.verified,
    handleShareReceipt,
    insufficient,
    openBiller,
    openReceiptFromHistory,
    pay.amount,
    screen,
    selectedBundle,
    sharedNote,
    toReview,
    total,
  ]);

  useRegisterNavPrimaryAction(navAction, 2);

  useRegisterNavBack(
    screen !== "home",
    () => {
      if (screen === "history" && detail) {
        setDetail(null);
        return;
      }
      if (screen === "review") {
        setScreen(returnTo);
        return;
      }
      setScreen("home");
    },
    screen === "history" && detail ? 3 : 2,
  );

  // Filtered lists for Home
  const query = search.trim().toLowerCase();
  const filteredBillers = useMemo(
    () =>
      BILLERS.filter(
        (b) =>
          (category === "All" || b.cat === category) &&
          (!query || b.name.toLowerCase().includes(query) || b.cat.toLowerCase().includes(query)),
      ),
    [category, query],
  );
  const filteredSaved = useMemo(
    () =>
      savedAccounts.filter((s) => {
        const b = billerById(s.biller);
        return (
          (category === "All" || b.cat === category) &&
          (!query || s.nick.toLowerCase().includes(query) || b.name.toLowerCase().includes(query) || s.last4.includes(query))
        );
      }),
    [category, query, savedAccounts],
  );
  const oddBillers = filteredBillers.length % 2 === 1;
  const recentPreview = useMemo(() => {
    const failed = history.find((p) => p.status === "Failed");
    const pending = history.find((p) => p.status === "Pending");
    const first = history[0];
    return [first, pending, failed].filter((p, idx, arr): p is BillPaymentRecord => !!p && arr.findIndex((x) => x?.id === p.id) === idx).slice(0, 3);
  }, [history]);

  const filteredHistory = useMemo(
    () => history.filter((p) => historyFilter === "All" || p.status === historyFilter),
    [history, historyFilter],
  );

  if (screen === "form") {
    return (
      <div className="bills-root mx-auto max-w-md px-5 pt-6">
        <h1 className="page-title">{biller.name}</h1>

        {biller.modes && (
          <div className="mt-5">
            <div className="b-segmented" role="group" aria-label="Payment mode">
              {biller.modes.map((label, idx) => {
                const modeVal: BillMode = idx === 0 ? "a" : "b";
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={form.mode === modeVal}
                    onClick={() => setForm((prev) => ({ ...prev, mode: modeVal, verified: false, bundle: undefined }))}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-6">
          <label htmlFor="bill-account-input" className="mb-2 block text-[14px] font-medium text-[var(--b-ink)]">
            {isAirtimeData ? "Phone number" : biller.field}
          </label>
          <div className="field-box b-field flex h-[52px] items-center px-4">
            <input
              id="bill-account-input"
              value={form.account}
              onChange={(e) => setForm((prev) => ({ ...prev, account: e.target.value, verified: false }))}
              placeholder={biller.placeholder}
              inputMode="numeric"
              className="min-w-0 flex-1 text-[16px] text-[var(--b-ink)] placeholder:text-[var(--b-ink-500)] tabular-nums"
            />
            {form.account && (
              <button
                type="button"
                aria-label="Clear number"
                onClick={() => setForm((prev) => ({ ...prev, account: "", verified: false }))}
                className="shrink-0 text-[var(--b-ink-500)]"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        {form.verified && (
          <section className="mt-6">
            <div className="b-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] leading-4 text-[var(--b-ink-500)]">Registered name</div>
                  <div className="mt-1 truncate text-[18px] font-bold leading-6 text-[var(--b-ink)]">{biller.customer}</div>
                </div>
                <span className="b-status-paid inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium">
                  <Check size={13} strokeWidth={2.5} />
                  Verified
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t pt-4" style={{ borderColor: "var(--b-line)" }}>
                <div className="min-w-0">
                  <div className="text-[13px] leading-4 text-[var(--b-ink-500)]">{isAirtimeData ? "Phone number" : biller.field}</div>
                  <div className="mt-1 text-[15px] font-medium leading-5 text-[var(--b-ink)] tabular-nums">
                    {form.account || biller.ref}
                  </div>
                </div>
                <div className="min-w-0 text-right">
                  {showDue ? (
                    <>
                      <div className="text-[13px] leading-4 text-[var(--b-ink-500)]">Amount due</div>
                      <div className="mt-1 text-[15px] font-medium leading-5 text-[var(--b-ink)] tabular-nums">
                        {ugx(biller.due!)}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[13px] leading-4 text-[var(--b-ink-500)]">Account type</div>
                      <div className="mt-1 flex justify-end">
                        <span className="b-status-pending inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--b-ink)]">
                          {prepaidBadge ? "Prepaid" : isAirtimeData ? (dataMode ? "Data" : "Airtime") : "Active"}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {form.verified && dataMode && biller.bundles && (
          <section className="mt-6">
            <SectionHead title="Choose a bundle" />
            <div className="grid grid-cols-2 gap-3">
              {biller.bundles.map((bd, i) => (
                <button
                  key={bd.name}
                  type="button"
                  aria-pressed={form.bundle === i}
                  onClick={() => setForm((prev) => ({ ...prev, bundle: i }))}
                  className="b-choice p-4 text-left"
                >
                  <div className="text-[15px] font-medium leading-5 text-[var(--b-ink)]">{bd.name}</div>
                  <div className="mt-0.5 text-[13px] leading-4 text-[var(--b-ink-500)]">{bd.detail}</div>
                  <div className="mt-3 text-[14px] font-medium text-[var(--b-ink)] tabular-nums">{ugx(bd.price)}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="mt-6">
          <div className="b-card p-4">
            <div className="flex h-8 items-center justify-between gap-3">
              <span className="text-[15px] font-medium text-[var(--b-ink)]">Save this account</span>
              <Toggle on={form.save} onChange={(v) => setForm((prev) => ({ ...prev, save: v }))} label="Save this account" />
            </div>
            {form.save && (
              <div className="field-box b-field mt-3 flex h-[52px] items-center px-4">
                <input
                  value={form.nickname}
                  onChange={(e) => setForm((prev) => ({ ...prev, nickname: e.target.value }))}
                  placeholder="Nickname, e.g. Home Yaka"
                  className="min-w-0 flex-1 text-[15px] text-[var(--b-ink)] placeholder:text-[var(--b-ink-500)]"
                />
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  if (screen === "review") {
    const methods: { id: BillPayMethod; title: string; sub: string; icon: typeof Wallet; right?: string }[] = [
      { id: "wallet", title: "Peebee Main Wallet", sub: "Available", icon: Wallet, right: ugx(walletBalance) },
      { id: "momo", title: "Mobile Money", sub: "MTN MoMo / Airtel Money push prompt", icon: Smartphone },
      { id: "card", title: "Debit / Credit Card", sub: "Visa or Mastercard", icon: CreditCard },
    ];

    return (
      <div className="bills-root mx-auto max-w-md px-5 pt-6">
        <h1 className="page-title">Review Payment</h1>

        <div className="b-card mt-5 flex items-center gap-3 p-4">
          <IconBadge biller={biller} size={44} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-medium leading-5 text-[var(--b-ink)]">{biller.customer}</div>
            <div className="mt-0.5 truncate text-[13px] leading-4 text-[var(--b-ink-500)]">
              {biller.name}
              {biller.modes ? ` · ${biller.modes[form.mode === "a" ? 0 : 1]}` : ""}
            </div>
            <div className="mt-0.5 truncate text-[13px] leading-4 text-[var(--b-ink-500)] tabular-nums">
              {form.account || biller.ref}
            </div>
          </div>
          <span className="b-status-paid inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full">
            <Check size={14} strokeWidth={2.5} />
          </span>
        </div>

        <section className="mt-6">
          <label htmlFor="bill-amount-input" className="mb-2 block text-[14px] font-medium text-[var(--b-ink)]">
            Amount
          </label>
          <div className="field-box b-field flex h-14 items-center gap-2 px-4">
            <span className="text-[16px] font-medium text-[var(--b-ink-500)]">UGX</span>
            <input
              id="bill-amount-input"
              value={pay.amount ? formatNum(pay.amount) : ""}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 9);
                setPay((prev) => ({ ...prev, amount: digits ? parseInt(digits, 10) : 0 }));
              }}
              inputMode="numeric"
              placeholder="0"
              className="min-w-0 flex-1 text-[22px] font-medium text-[var(--b-ink)] placeholder:text-[var(--b-ink-500)] tabular-nums"
            />
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {BILL_QUICK_AMOUNTS.map((q) => (
              <button
                key={q}
                type="button"
                aria-pressed={pay.amount === q}
                onClick={() => setPay((prev) => ({ ...prev, amount: q }))}
                className="b-quick"
              >
                {formatNum(q)}
              </button>
            ))}
          </div>
        </section>

        <section className="mt-6">
          <SectionHead title="Pay with" />
          <div className="flex flex-col gap-3">
            {methods.map((m) => {
              const sel = pay.method === m.id;
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => setPay((prev) => ({ ...prev, method: m.id }))}
                  className="b-choice flex w-full items-center gap-3 p-4 text-left"
                >
                  <span
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                    style={{ background: sel ? "var(--b-card)" : "var(--b-muted)" }}
                  >
                    <Icon size={20} strokeWidth={1.75} className="text-[var(--b-ink)]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-5 text-[var(--b-ink)]">{m.title}</span>
                    <span className="mt-0.5 block truncate text-[13px] leading-4 text-[var(--b-ink-500)]">{m.sub}</span>
                  </span>
                  {m.right && <span className="whitespace-nowrap text-[14px] font-medium text-[var(--b-ink)] tabular-nums">{m.right}</span>}
                </button>
              );
            })}
          </div>
          {insufficient && <p className="mt-2 text-[13px] text-[var(--b-ink)]">Wallet balance is too low for this total.</p>}
        </section>

        <section className="mt-6">
          <div className="b-card px-4 py-2">
            <div className="flex h-10 items-center justify-between text-[14px]">
              <span className="text-[var(--b-ink-500)]">Bill amount</span>
              <span className="text-[var(--b-ink)] tabular-nums">{ugx(pay.amount)}</span>
            </div>
            <div className="flex h-10 items-center justify-between text-[14px]">
              <span className="text-[var(--b-ink-500)]">Convenience fee</span>
              <span className="text-[var(--b-ink)] tabular-nums">{ugx(BILL_FEE)}</span>
            </div>
            <div className="flex h-11 items-center justify-between border-t text-[15px]" style={{ borderColor: "var(--b-line)" }}>
              <span className="font-bold text-[var(--b-ink)]">Total</span>
              <span className="font-bold text-[var(--b-ink)] tabular-nums">{ugx(total)}</span>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (screen === "processing") {
    return (
      <div className="bills-root mx-auto max-w-md px-5 pt-6">
        <h1 className="page-title">Processing</h1>

        <div className="mt-8 flex justify-center">
          <div className="relative h-20 w-20">
            <span className="absolute inset-0 rounded-full border-[3px]" style={{ borderColor: "var(--b-muted)" }} />
            <span
              className="absolute inset-0 animate-spin rounded-full border-[3px] border-transparent"
              style={{ borderTopColor: "var(--b-gold)", animationDuration: "1.4s" }}
            />
            <span className="absolute inset-0 flex items-center justify-center">
              <IconBadge biller={biller} size={48} />
            </span>
          </div>
        </div>

        <div className="b-card mt-8 p-5">
          <ol className="relative">
            <li className="relative flex items-start gap-3 pb-6">
              <span className="absolute bottom-0 left-[13px] top-7 w-[2px]" style={{ background: "var(--b-gold)" }} />
              <span
                className="relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#0a0a0a]"
                style={{ background: "var(--b-gold)" }}
              >
                <Check size={15} strokeWidth={2.75} />
              </span>
              <span className="flex h-7 flex-1 items-center justify-between gap-3">
                <span className="text-[15px] font-medium text-[var(--b-ink)]">Payment collected</span>
                <span className="text-[13px] font-medium text-[var(--b-ink)]">Done</span>
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span
                className="relative z-10 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                style={{ background: "var(--b-muted)" }}
              >
                <span
                  className="h-3 w-3 animate-spin rounded-full border-2 border-t-transparent"
                  style={{ borderColor: "var(--b-gold)", borderTopColor: "transparent" }}
                />
              </span>
              <span className="flex h-7 flex-1 items-center justify-between gap-3">
                <span className="truncate text-[15px] font-medium text-[var(--b-ink)]">Confirming with {biller.name}</span>
                <span className="whitespace-nowrap text-[13px] text-[var(--b-ink-500)]">In progress…</span>
              </span>
            </li>
          </ol>
        </div>

        <p className="mt-5 px-1 text-center text-[14px] leading-5 text-[var(--b-ink-500)]">
          This may take a few seconds. You can safely leave this screen and check your Wallet history later.
        </p>
      </div>
    );
  }

  if (screen === "receipt") {
    const rec = activeReceipt;
    const recBiller = billerById(rec?.biller ?? form.billerId);
    const recMode = rec?.mode ?? form.mode;
    const recPostpaid = recBiller.id === "uedcl" && recMode === "b";
    const tokenValue = rec?.token ?? (recBiller.token && !recPostpaid ? MOCK_TOKEN : undefined);
    const tokenUnits = rec?.units ?? (recBiller.cat === "Solar" ? "14 days" : "78.4 kWh");
    const recTotal = rec?.amount ?? total;
    const rows: [string, string][] = [
      ["Biller", `${recBiller.name}${recBiller.modes ? ` · ${recBiller.modes[recMode === "a" ? 0 : 1]}` : ""}`],
      ["Registered name", recBiller.customer],
      [recBiller.cat === "Airtime & Data" ? "Phone number" : recBiller.field, rec?.account ?? (form.account || recBiller.ref)],
      ["Date & time", rec?.date ?? "Just now"],
      ["Reference", rec?.reference ?? "PB-BIL-7K2M9Q"],
      ["Paid with", methodLabel(rec?.method ?? pay.method)],
    ];

    return (
      <div className="bills-root mx-auto max-w-md px-5 pt-6">
        <h1 className="page-title">Receipt</h1>

        <div className="mt-6 flex flex-col items-center">
          <span
            className="inline-flex h-16 w-16 items-center justify-center rounded-full text-[#0a0a0a]"
            style={{ background: "var(--b-gold)" }}
          >
            <Check size={32} strokeWidth={2.75} />
          </span>
          <div className="mt-4 text-[14px] text-[var(--b-ink-500)]">Amount paid</div>
          <div className="mt-1 text-[32px] font-bold leading-10 text-[var(--b-ink)] tabular-nums">{ugx(recTotal)}</div>
          <span className="b-status-paid mt-2 inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-medium">Paid</span>
        </div>

        {tokenValue && (
          <div className="b-token-card mt-6">
            <div className="flex items-center justify-between text-[13px] opacity-75">
              <span>{recBiller.cat === "Solar" ? "Solar token" : "Yaka token"}</span>
              <span className="tabular-nums">{tokenUnits}</span>
            </div>
            <div className="mt-3 whitespace-nowrap text-center font-mono text-[22px] font-medium leading-8 tabular-nums">
              {tokenValue}
            </div>
            <button
              type="button"
              onClick={() => handleCopyToken(tokenValue)}
              className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-full text-[15px] font-bold text-[#0a0a0a]"
              style={{ background: "var(--b-gold)" }}
            >
              {copiedToken ? <Check size={18} strokeWidth={2.5} /> : <Copy size={18} strokeWidth={2} />}
              {copiedToken ? "Copied" : "Copy token"}
            </button>
          </div>
        )}

        <div className="b-card b-divider mt-4 px-4 py-1">
          {rows.map(([k, v]) => (
            <div key={k} className="flex min-h-[44px] items-center justify-between gap-4 py-2">
              <span className="shrink-0 text-[14px] text-[var(--b-ink-500)]">{k}</span>
              <span
                className={`truncate text-right text-[14px] font-medium text-[var(--b-ink)] ${
                  k === "Reference" || k.includes("number") ? "tabular-nums" : ""
                }`}
              >
                {v}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (screen === "history") {
    return (
      <div className="bills-root relative mx-auto max-w-md px-5 pt-6">
        <h1 className="page-title">Bill History</h1>

        <div className="mt-5">
          <div className="filter-bar no-scrollbar flex gap-1 overflow-x-auto" role="tablist" aria-label="Filter bill status">
            {["All", "Paid", "Pending", "Failed"].map((status) => (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={historyFilter === status}
                data-active={historyFilter === status}
                onClick={() => setHistoryFilter(status)}
                className="shrink-0 whitespace-nowrap"
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <div className="b-card b-divider mt-5 overflow-hidden">
          {filteredHistory.length === 0 ? (
            <div className="p-5 text-[14px] text-[var(--b-ink-500)]">No payments here yet.</div>
          ) : (
            filteredHistory.map((p) => <PaymentRow key={p.id} p={p} onClick={() => setDetail(p)} />)
          )}
        </div>

        {detail && (
          <div className="fixed inset-0 z-40">
            <button
              type="button"
              aria-label="Close"
              onClick={() => setDetail(null)}
              className="b-sheet-scrim absolute inset-0 h-full w-full"
            />
            <div className="b-sheet absolute bottom-0 left-0 right-0 mx-auto max-w-md px-5 pt-3">
              <div className="mx-auto h-1 w-10 rounded-full" style={{ background: "var(--b-muted)" }} />
              {(() => {
                const db = billerById(detail.biller);
                const failed = detail.status === "Failed";
                return (
                  <>
                    <div className="mt-5 flex items-center gap-3">
                      <IconBadge biller={db} size={44} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[16px] font-bold leading-5 text-[var(--b-ink)]">{detail.title}</div>
                        <div className="mt-0.5 text-[13px] leading-4 text-[var(--b-ink-500)] tabular-nums">
                          {db.short} · {detail.ref}
                        </div>
                      </div>
                      <StatusPill status={detail.status} />
                    </div>

                    {failed ? (
                      <div className="mt-4 rounded-2xl p-4" style={{ background: "var(--b-muted)" }}>
                        <div className="text-[14px] font-bold text-[var(--b-ink)]">Refund pending</div>
                        <p className="mt-1 text-[14px] leading-5 text-[var(--b-ink-500)]">
                          Payment collected, but {db.id === "uedcl" ? "UEDCL" : db.short} did not confirm. Refund is queued automatically.
                        </p>
                      </div>
                    ) : (
                      <div className="mt-4 rounded-2xl p-4 text-[14px] leading-5 text-[var(--b-ink-500)]" style={{ background: "var(--b-muted)" }}>
                        {detail.status === "Paid"
                          ? `This payment was confirmed by ${db.short}.`
                          : `Waiting for ${db.short} to confirm this payment.`}
                      </div>
                    )}

                    <div className="b-divider mt-4 px-1">
                      {[
                        ["Amount", ugx(Math.max(0, detail.amount - BILL_FEE))],
                        ["Convenience fee", ugx(BILL_FEE)],
                        ["Total", ugx(detail.amount)],
                        ["Date & time", detail.date],
                        ["Reference", detail.reference],
                      ].map(([k, v]) => (
                        <div key={k} className="flex h-10 items-center justify-between">
                          <span className="text-[14px] text-[var(--b-ink-500)]">{k}</span>
                          <span
                            className={`text-[14px] text-[var(--b-ink)] tabular-nums ${k === "Total" ? "font-bold" : "font-medium"}`}
                          >
                            {v}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bills-root mx-auto max-w-md px-5 pt-6">
      <h1 className="page-title">Bills</h1>

      <label className="field-box b-field mt-5 flex h-[52px] items-center gap-3 px-4">
        <Search size={20} strokeWidth={1.75} className="shrink-0 text-[var(--b-ink-500)]" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search billers or saved accounts"
          className="min-w-0 flex-1 text-[15px] text-[var(--b-ink)] placeholder:text-[var(--b-ink-500)]"
        />
        {search && (
          <button type="button" aria-label="Clear search" onClick={() => setSearch("")} className="shrink-0 text-[var(--b-ink-500)]">
            <X size={18} />
          </button>
        )}
      </label>

      <div className="-mx-5 mt-4 overflow-hidden px-5">
        <div className="filter-bar no-scrollbar flex gap-1 overflow-x-auto" role="tablist" aria-label="Bill categories">
          {BILL_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat}
              data-active={category === cat}
              onClick={() => setCategory(cat)}
              className="shrink-0 whitespace-nowrap"
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {filteredSaved.length > 0 && (
        <section className="mt-7">
          <SectionHead title="Saved accounts" />
          <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 pb-1">
            {filteredSaved.map((s) => {
              const b = billerById(s.biller);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => repeatPay(s)}
                  className="b-card w-[168px] shrink-0 p-4 text-left"
                >
                  <div className="flex items-center justify-between">
                    <IconBadge biller={b} size={36} />
                    <span
                      className="inline-flex h-7 items-center rounded-full px-3 text-[12px] font-bold text-[#0a0a0a]"
                      style={{ background: "var(--b-gold)" }}
                    >
                      Pay
                    </span>
                  </div>
                  <div className="mt-3 truncate text-[15px] font-medium text-[var(--b-ink)]">{s.nick}</div>
                  <div className="mt-0.5 text-[13px] text-[var(--b-ink-500)] tabular-nums">
                    {b.short} · ••••{s.last4}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="mt-7">
        <SectionHead title={category === "All" ? "Billers" : category} />
        {filteredBillers.length === 0 ? (
          <div className="b-card p-5 text-[14px] text-[var(--b-ink-500)]">No billers match “{search}”.</div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filteredBillers.map((b, i) => {
              const wide = oddBillers && i === filteredBillers.length - 1;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => openBiller(b.id)}
                  className={`b-card flex p-4 text-left ${wide ? "col-span-2 items-center gap-3" : "flex-col gap-3"}`}
                >
                  <IconBadge biller={b} />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium leading-5 text-[var(--b-ink)]">{b.name}</span>
                    <span className="mt-0.5 block text-[13px] leading-4 text-[var(--b-ink-500)]">{b.cat}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {recentPreview.length > 0 && (
        <section className="mt-7">
          <SectionHead title="Recent payments" action="See all" onAction={() => setScreen("history")} />
          <div className="b-card b-divider overflow-hidden">
            {recentPreview.map((p) => (
              <PaymentRow key={p.id} p={p} compact onClick={() => setScreen("history")} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
