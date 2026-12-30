"use client";

import type { OrderRow, SavedMobileNumber, Wallet } from "@peebee/shared";
import { Banknote, Fuel, History, Receipt, Wallet as WalletIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { formatUgx } from "../../lib/order-display";
import { useTranslate, type TranslationKey } from "../../lib/i18n";
import { StageSavingsCard } from "../../components/StageSavingsCard";
import { RiderEarningsExtras } from "../../components/RiderEarningsExtras";
import { Accordion } from "../../components/Accordion";
import { TabBar } from "../../components/TabBar";

const WITHDRAWAL_STATUS_KEYS: Record<Wallet["withdrawals"][number]["status"], TranslationKey> = {
  pending: "wallet_withdrawal_processing",
  successful: "wallet_withdrawal_paid",
  failed: "wallet_withdrawal_failed",
};

export default function WalletPage() {
  const t = useTranslate();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [reserve, setReserve] = useState<{ enabled: boolean; amount: number }>({ enabled: false, amount: 0 });
  const [amountInput, setAmountInput] = useState("");
  const [personalTransferAmount, setPersonalTransferAmount] = useState("");
  const [personalTransferBusy, setPersonalTransferBusy] = useState(false);
  const [personalWalletActivating, setPersonalWalletActivating] = useState(false);
  const [personalTransferError, setPersonalTransferError] = useState<string | null>(null);
  const [personalTransferComplete, setPersonalTransferComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [withdrawalNumbers, setWithdrawalNumbers] = useState<SavedMobileNumber[]>([]);
  const [selectedNumberId, setSelectedNumberId] = useState<string | null>(null);
  const polling = useRef(false);
  const [tab, setTab] = useState<"cash" | "history">("cash");

  const [topupMsisdn, setTopupMsisdn] = useState("");
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupError, setTopupError] = useState<string | null>(null);
  const [pendingTopupId, setPendingTopupId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [walletRes, ordersRes, settingsRes, numbersRes] = await Promise.all([
      api.myWallet(),
      api.myRiderOrders().catch(() => ({ orders: [] as OrderRow[] })),
      api.getSettings().catch(() => null),
      api.getMobileNumbers("withdrawal").catch(() => ({ numbers: [] as SavedMobileNumber[] })),
    ]);
    setWallet(walletRes);
    setOrders(ordersRes.orders.filter((o) => o.stage === "Settle"));
    if (settingsRes) {
      setReserve({
        enabled: settingsRes.settings.riderMinimumBalanceEnabled,
        amount: settingsRes.settings.riderMinimumBalanceAmount,
      });
    }
    setWithdrawalNumbers(numbersRes.numbers);
    setSelectedNumberId((prev) => prev ?? numbersRes.numbers.find((n) => n.is_primary)?.id ?? numbersRes.numbers[0]?.id ?? null);
    return walletRes;
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  // Poll while a withdrawal is still pending — mirrors the customer app's
  // payment-refresh pattern, since sandbox mobile money has no webhook.
  useEffect(() => {
    const pending = wallet?.withdrawals.find((w) => w.status === "pending");
    if (!pending || polling.current) return;
    polling.current = true;
    const interval = setInterval(async () => {
      try {
        await api.refreshWithdrawal(pending.id);
        await load();
      } catch {
        // keep polling — a transient error shouldn't stop it
      }
    }, 4000);
    return () => {
      clearInterval(interval);
      polling.current = false;
    };
  }, [wallet, load]);

  const reserveAmount = reserve.enabled ? reserve.amount : 0;
  const maxWithdrawable = wallet ? Math.max(0, wallet.balance - reserveAmount) : 0;

  useEffect(() => {
    if (!pendingTopupId) return;
    const interval = setInterval(() => {
      api
        .refreshRiderTopup(pendingTopupId)
        .then((res) => {
          if (res.topup.status !== "pending") {
            setPendingTopupId(null);
            load();
          }
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(interval);
  }, [pendingTopupId, load]);

  async function submitTopup(e: React.FormEvent) {
    e.preventDefault();
    if (!topupMsisdn.trim() || !wallet) return;
    setTopupBusy(true);
    setTopupError(null);
    try {
      const res = await api.topUpRiderWallet({ amount: wallet.depositShortfall, msisdn: topupMsisdn.trim() });
      setPendingTopupId(res.topupId);
    } catch (err) {
      setTopupError(errorMessage(err));
    } finally {
      setTopupBusy(false);
    }
  }

  async function withdraw(amount?: number) {
    setBusy(true);
    setError(null);
    try {
      await api.withdrawWallet(amount, selectedNumberId ?? undefined);
      setAmountInput("");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function moveToPersonalWallet(e: React.FormEvent) {
    e.preventDefault();
    if (!wallet || !wallet.personalWalletActive) return;
    const amount = Number(personalTransferAmount);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > (wallet.transferableBalance ?? 0)) return;
    setPersonalTransferBusy(true);
    setPersonalTransferError(null);
    setPersonalTransferComplete(false);
    try {
      await api.transferProviderWallet({ providerType: "rider", amount }, crypto.randomUUID());
      setPersonalTransferAmount("");
      setPersonalTransferComplete(true);
      await load();
    } catch (err) {
      setPersonalTransferError(errorMessage(err));
    } finally {
      setPersonalTransferBusy(false);
    }
  }

  async function activatePersonalWallet() {
    setPersonalWalletActivating(true);
    setPersonalTransferError(null);
    try {
      await api.activatePersonalWallet();
      await load();
    } catch (err) {
      setPersonalTransferError(errorMessage(err));
    } finally {
      setPersonalWalletActivating(false);
    }
  }

  const settledTotal = orders.reduce((sum, o) => sum + (o.final_total ?? o.estimated_total ?? 0), 0);
  const hasPendingWithdrawal = !!wallet?.withdrawals.some((w) => w.status === "pending");
  const parsedAmount = Number(amountInput);
  // With 2 saved numbers there's no reasonable default — a choice is
  // mandatory before any withdrawal can go out (see the API's own check in
  // apps/api/src/riders/routes.ts).
  const needsNumberChoice = withdrawalNumbers.length >= 2 && !selectedNumberId;
  const canWithdrawCustom =
    amountInput.trim().length > 0 && parsedAmount > 0 && parsedAmount <= maxWithdrawable && !needsNumberChoice;

  return (
    <div className="space-y-4 px-4 pb-6 pt-4">
      <header className="flex items-center gap-3">
        <h1 className="min-w-0 flex-1 truncate text-2xl font-extrabold tracking-tight text-ink">{t("wallet_title")}</h1>
        <Link href="/fuel" aria-label="Peebee Gas" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold">
          <Fuel className="h-6 w-6" aria-hidden />
        </Link>
      </header>

      <section className="pv-kpi pv-kpi--hero" aria-label={t("wallet_balance")}>
        <div className="flex items-center justify-between gap-3">
          <span className="pv-well"><WalletIcon size={20} aria-hidden /></span>
          <span className="pv-chip pv-chip--gold">Rider wallet</span>
        </div>
        <span className="pv-kpi-label">{t("wallet_balance")}</span>
        <strong className="pv-kpi-value" style={{ fontSize: "clamp(26px, 4vw, 34px)" }}>
          {wallet ? formatUgx(wallet.balance) : "—"}
        </strong>
        <span className="pv-kpi-sub">{t("wallet_balance_note")}</span>
        {wallet && wallet.balance < 0 && <span className="pv-kpi-sub">{t("wallet_balance_negative_note")}</span>}
        {reserve.enabled && (
          <span className="pv-kpi-sub">
            {t("wallet_reserve_note", { reserve: formatUgx(reserveAmount), available: formatUgx(maxWithdrawable) })}
          </span>
        )}
      </section>

      {wallet?.personalWalletActivationAvailable && (!wallet.personalWalletActive || wallet.providerWalletTransfersEnabled) && (
        <section className="home-card space-y-3" aria-labelledby="move-personal-title">
          <div>
            <h2 id="move-personal-title" className="text-lg font-bold text-ink">{t("wallet_move_to_personal_title")}</h2>
            <p className="mt-1 text-sm text-ink-500">{t("wallet_move_to_personal_note")}</p>
          </div>
          {!wallet.personalWalletActive ? (
            <div className="space-y-2"><p className="rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink-500">{t("wallet_personal_wallet_needed")}</p>{personalTransferError && <p role="alert" className="text-sm text-red-700">{personalTransferError}</p>}<button type="button" disabled={personalWalletActivating} onClick={() => void activatePersonalWallet()} className="min-h-12 w-full rounded-full bg-gold px-4 font-bold text-ink-gold disabled:opacity-50">{personalWalletActivating ? t("wallet_personal_activating") : t("wallet_personal_activate_button")}</button></div>
          ) : (
            <form onSubmit={moveToPersonalWallet} className="space-y-2">
              <input
                aria-label={t("wallet_move_to_personal_amount")}
                inputMode="numeric"
                value={personalTransferAmount}
                onChange={(e) => { setPersonalTransferAmount(e.target.value.replace(/[^\d]/g, "")); setPersonalTransferComplete(false); }}
                placeholder={String(wallet.transferableBalance ?? 0)}
                disabled={personalTransferBusy || (wallet.transferableBalance ?? 0) <= 0}
                className="min-h-14 w-full rounded-xl border border-[var(--border-faint)] px-3 text-lg outline-none focus:border-gold disabled:opacity-50"
              />
              {personalTransferError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{personalTransferError}</p>}
              {personalTransferComplete && <p role="status" className="text-sm font-semibold text-green">{t("wallet_personal_transfer_complete")}</p>}
              <button
                type="submit"
                disabled={personalTransferBusy || !personalTransferAmount || Number(personalTransferAmount) > (wallet.transferableBalance ?? 0)}
                className="min-h-14 w-full rounded-full bg-gold px-4 text-base font-bold text-ink-gold disabled:opacity-50"
              >
                {personalTransferBusy ? t("wallet_sending") : t("wallet_move_to_personal_button")}
              </button>
            </form>
          )}
        </section>
      )}

      {wallet && wallet.depositRequired && wallet.depositShortfall > 0 && (
        <section className="home-card space-y-3 !border-l-4 !border-l-red-500">
          <div>
            <p className="text-lg font-bold text-red-600">{t("wallet_topup_title")}</p>
            <p className="mt-1 text-base text-ink-500">
              {t("wallet_topup_note", {
                shortfall: formatUgx(wallet.depositShortfall),
                required: formatUgx(wallet.requiredDeposit),
              })}
            </p>
          </div>
          {pendingTopupId ? (
            <div className="flex items-center gap-3 py-1">
              <span className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-gold border-t-transparent" />
              <p className="text-base text-ink-500">{t("wallet_topup_confirming")}</p>
            </div>
          ) : (
            <form onSubmit={submitTopup} className="space-y-2">
              {topupError && <p className="rounded-lg bg-red-50 px-3 py-2 text-base text-red-700">{topupError}</p>}
              <input
                required
                value={topupMsisdn}
                onChange={(e) => setTopupMsisdn(e.target.value)}
                placeholder={t("wallet_topup_placeholder")}
                className="min-h-14 w-full rounded-xl border border-[var(--border-faint)] px-3 text-lg outline-none focus:border-gold"
              />
              <button
                type="submit"
                disabled={topupBusy}
                className="min-h-14 w-full rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-60"
              >
                {topupBusy ? t("wallet_topup_starting") : t("wallet_topup_button", { amount: formatUgx(wallet.depositShortfall) })}
              </button>
            </form>
          )}
        </section>
      )}

      <StageSavingsCard context="wallet" />

      <TabBar
        label={t("wallet_title")}
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "cash", label: "Cash out", icon: Banknote },
          { id: "history", label: "History", icon: History },
        ]}
      />

      {tab === "cash" && (
        <section className="home-card space-y-4" role="tabpanel" aria-label="Cash out">
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-base text-red-700">{error}</p>}

          {withdrawalNumbers.length >= 2 && (
            <div className="space-y-2">
              <p className="text-base font-bold text-ink-500">{t("wallet_withdraw_to")}</p>
              <div className="flex gap-2">
                {withdrawalNumbers.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setSelectedNumberId(n.id)}
                    disabled={busy || hasPendingWithdrawal}
                    aria-pressed={selectedNumberId === n.id}
                    className="select-card min-h-14 flex-1 items-center justify-center text-center"
                  >
                    <span className="select-card__title text-base text-ink">{n.phone}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <input
            id="withdrawAmount"
            aria-label={t("wallet_amount_label")}
            inputMode="numeric"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value.replace(/[^\d]/g, ""))}
            placeholder={maxWithdrawable > 0 ? String(maxWithdrawable) : "0"}
            disabled={busy || hasPendingWithdrawal || maxWithdrawable <= 0}
            className="min-h-16 w-full rounded-xl border border-[var(--border-faint)] px-4 text-2xl font-bold tabular-nums outline-none focus:border-gold disabled:opacity-50"
          />

          <div className="grid gap-2">
            <button
              onClick={() => withdraw(undefined)}
              disabled={busy || hasPendingWithdrawal || maxWithdrawable <= 0 || needsNumberChoice}
              className="flex min-h-16 w-full items-center justify-center gap-2 rounded-full bg-gold px-4 text-xl font-extrabold text-ink-gold shadow-[0_4px_12px_rgba(201,162,39,0.35)] disabled:opacity-50"
            >
              <Banknote className="h-6 w-6" aria-hidden /> {busy ? t("wallet_sending") : t("wallet_withdraw_all")}
            </button>
            <button
              onClick={() => withdraw(parsedAmount)}
              disabled={busy || hasPendingWithdrawal || !canWithdrawCustom}
              className="min-h-14 w-full rounded-full border border-gold px-4 text-lg font-bold text-gold disabled:opacity-50"
            >
              {busy ? t("wallet_sending") : t("wallet_withdraw_amount")}
            </button>
          </div>
          {needsNumberChoice && <p className="text-base text-red-600">{t("wallet_choose_number")}</p>}
          {hasPendingWithdrawal && <p className="text-base text-ink-500">{t("wallet_withdrawal_processing")}…</p>}
        </section>
      )}

      {tab === "history" && (
        <div className="space-y-3" role="tabpanel" aria-label="History">
          <RiderEarningsExtras />

          <Accordion title={t("wallet_withdrawals_header")} icon={Banknote} summary={wallet?.withdrawals.length ?? 0} defaultOpen>
            {(!wallet || wallet.withdrawals.length === 0) && <p className="py-3 text-center text-base text-ink-500">—</p>}
            <ul className="space-y-2">
              {(wallet?.withdrawals ?? []).slice(0, 8).map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-3">
                  <span>
                    <span className="block text-lg font-bold tabular-nums text-red-600">-{formatUgx(w.amount)}</span>
                    <span className="block text-sm text-ink-500">{new Date(w.created_at).toLocaleDateString()}</span>
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold ${
                      w.status === "successful"
                        ? "bg-green/15 text-green"
                        : w.status === "failed"
                          ? "bg-red-100 text-red-700"
                          : "bg-[rgb(var(--surface-muted))] text-ink-500"
                    }`}
                  >
                    {t(WITHDRAWAL_STATUS_KEYS[w.status])}
                  </span>
                </li>
              ))}
            </ul>
          </Accordion>

          <Accordion title="Completed jobs" icon={Receipt} summary={formatUgx(settledTotal)}>
            {orders.length === 0 && <p className="py-3 text-center text-base text-ink-500">{t("wallet_no_completed_jobs")}</p>}
            <ul className="space-y-2">
              {orders.slice(0, 8).map((order) => (
                <li key={order.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-base text-ink">{order.destination_area ?? t("wallet_job_fallback", { id: order.id.slice(-6) })}</span>
                  <span className="shrink-0 text-lg font-bold tabular-nums text-green">{formatUgx(order.final_total ?? order.estimated_total)}</span>
                </li>
              ))}
            </ul>
          </Accordion>
        </div>
      )}
    </div>
  );
}
