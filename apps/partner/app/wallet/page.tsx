"use client";

import { Select } from "@peebee/shared/select";
import { providerHosted } from "@peebee/shared/provider-path";

import type { CarWallet, SavedMobileNumber } from "@peebee/shared";
import { Clock, Fuel, Wallet } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { TabBar } from "../../components/TabBar";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

const ugx = (n: number) => `UGX ${Number(n).toLocaleString("en-UG")}`;
const field = "min-h-14 w-full rounded-xl border border-[var(--border-faint)] px-3 text-lg";

const pendingAttempts = new Map<string, string>();

function getWithdrawalAttempt(scope: string) {
  let value = pendingAttempts.get(scope);
  try { value = localStorage.getItem(scope) || value; } catch { /* storage blocked */ }
  value ||= crypto.randomUUID();
  pendingAttempts.set(scope, value);
  try { localStorage.setItem(scope, value); } catch { /* an in-page retry still uses the same reference */ }
  return {
    key: value,
    complete() {
      if (pendingAttempts.get(scope) === value) pendingAttempts.delete(scope);
      try { if (localStorage.getItem(scope) === value) localStorage.removeItem(scope); } catch { /* storage blocked */ }
    },
  };
}

export default function WalletPage() {
  const { user } = useAuth();
  const [wallet, setWallet] = useState<CarWallet | null>(null);
  const [numbers, setNumbers] = useState<SavedMobileNumber[]>([]);
  const [numberId, setNumberId] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [transferAmount, setTransferAmount] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [personalWalletActivating, setPersonalWalletActivating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"cash" | "history">("cash");

  const load = useCallback(async () => {
    const w = await api.carWallet();
    setWallet(w);
    setPendingId(w.history.find((entry) => entry.status === "pending")?.id ?? null);
    const n = await api.getMobileNumbers("withdrawal");
    setNumbers(n.numbers);
    setNumberId((cur) => cur || n.numbers[0]?.id || "");
  }, []);
  useEffect(() => {
    load().catch((err: unknown) => setError(errorMessage(err)));
  }, [load]);

  // Resume a pending receipt from server history, even if the first request lost its response.
  useEffect(() => {
    if (!pendingId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await api.carWithdrawalStatus(pendingId!);
        if (stopped) return;
        if (result.withdrawal.status !== "pending") {
          setPendingId(null);
          setNotice(result.withdrawal.status === "successful" ? "Withdrawal sent." : "The withdrawal failed and the money is back in your wallet.");
          await load();
          return;
        }
      } catch { /* the original receipt remains pending; never submit a second payout to refresh */ }
      if (!stopped) timer = setTimeout(refresh, 4000);
    }
    void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [load, pendingId]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const saveNumber = (e: React.FormEvent) => {
    e.preventDefault();
    return run(async () => {
      await api.addMobileNumber({ purpose: "withdrawal", phone });
      setPhone("");
      await load();
    });
  };
  const withdraw = (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingId || !user) return;
    return run(async () => {
      const mobile = numbers.length > 1 ? numberId : undefined;
      const attempt = getWithdrawalAttempt(`pb:car-withdraw:${JSON.stringify([user.id, Number(amount), mobile])}`);
      try {
        const res = await api.carWithdraw(Number(amount), mobile, attempt.key);
        attempt.complete();
        setAmount("");
        setPendingId(res.status === "pending" ? res.withdrawalId : null);
        setNotice(res.status === "pending" ? "Withdrawal in progress. We’ll confirm it here before you start another."
          : res.status === "successful" ? "Withdrawal sent." : "The withdrawal failed and the money is back in your wallet.");
      } finally {
        await load().catch(() => undefined);
      }
    });
  };

  async function activatePersonalWallet() {
    setPersonalWalletActivating(true);
    setError("");
    try {
      await api.activatePersonalWallet();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPersonalWalletActivating(false);
    }
  }

  async function moveToPersonalWallet(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(transferAmount);
    if (!wallet || !Number.isSafeInteger(value) || value <= 0 || value > wallet.balance) return;
    setTransferBusy(true);
    setError("");
    setNotice("");
    try {
      await api.transferProviderWallet({ providerType: "car", amount: value }, crypto.randomUUID());
      setTransferAmount("");
      setNotice("Funds moved to your personal Peebee wallet.");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setTransferBusy(false);
    }
  }

  return (
    <div className={providerHosted ? "pz-page pc-wallet" : "space-y-4 px-4 py-5"}>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {notice && <p className="text-lg font-medium text-green">{notice}</p>}
      <section className="rounded-[24px] border border-white/10 bg-black-900 p-5 text-white dark:bg-black-900">
        <p className="text-base text-white/70">Wallet</p>
        <p className="mt-1 text-4xl font-black tabular-nums">{ugx(wallet?.balance ?? 0)}</p>
        <p className="mt-2 text-lg text-white/80">
          Cash out: <strong>{ugx(wallet?.withdrawable ?? 0)}</strong>
        </p>
      </section>

      {wallet?.personalWalletActivationAvailable && (!wallet.personalWalletActive || wallet.providerWalletTransfersEnabled) && <section className="home-card space-y-3">
        <div><h2 className="text-xl font-bold">Move to personal wallet</h2><p className="mt-1 text-base text-ink-500">Your Car work earnings stay separate from your personal wallet. Activate that wallet only when you want to move funds into it.</p></div>
        {!wallet.personalWalletActive
          ? <button type="button" disabled={personalWalletActivating} onClick={() => void activatePersonalWallet()} className="min-h-14 w-full rounded-full bg-gold text-lg font-bold text-ink-gold disabled:opacity-50">{personalWalletActivating ? "Activating…" : "Activate personal wallet"}</button>
          : <form onSubmit={moveToPersonalWallet} className="space-y-2"><input required inputMode="numeric" value={transferAmount} onChange={(e) => setTransferAmount(e.target.value.replace(/\D/g, ""))} placeholder={`Available: ${ugx(wallet.balance)}`} aria-label="Amount to move to personal wallet" className={field} /><button disabled={transferBusy || !transferAmount || Number(transferAmount) > wallet.balance} className="min-h-14 w-full rounded-full bg-gold text-lg font-bold text-ink-gold disabled:opacity-50">{transferBusy ? "Moving funds…" : "Move to personal wallet"}</button></form>}
      </section>}

      <TabBar label="Earnings" active={tab} onChange={setTab} tabs={[{ id: "cash", label: "Cash out", icon: Wallet }, { id: "history", label: "History", icon: Clock, count: wallet?.history.length }]} />

      {tab === "cash" && (
        <>
          {wallet && !wallet.withdrawalsEnabled && (
            <p className="home-card text-lg text-ink-500">Cash-out isn&apos;t open yet. Your money is safe in your wallet.</p>
          )}

          {wallet?.withdrawalsEnabled && numbers.length === 0 && (
            <form onSubmit={saveNumber} className="home-card space-y-3">
              <h2 className="text-xl font-bold">Mobile money number</h2>
              <input required value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Number to receive money" className={field} />
              <button disabled={busy || phone.trim().length < 6} className="min-h-16 w-full rounded-full bg-gold text-xl font-extrabold text-ink-gold disabled:opacity-50">Save number</button>
            </form>
          )}

          {wallet?.withdrawalsEnabled && numbers.length > 0 && (
            <form onSubmit={withdraw} className="home-card space-y-3">
              {numbers.length > 1 && (
                <Select value={numberId} onValueChange={(value) => setNumberId(value)} className={field} aria-label="Mobile money number">
                  {numbers.map((n) => <option key={n.id} value={n.id}>{n.phone}</option>)}
                </Select>
              )}
              {numbers.length === 1 && <p className="text-lg text-ink-500">To {numbers[0].phone}</p>}
              <input
                required
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
                placeholder={wallet.minAmount > 0 ? `Amount (min ${ugx(wallet.minAmount)})` : "Amount in UGX"}
                aria-label="Amount"
                className={field}
              />
              <button disabled={busy || !amount || !!pendingId} className="min-h-16 w-full rounded-full bg-gold text-xl font-extrabold text-ink-gold disabled:opacity-50">{busy ? "Please wait…" : pendingId ? "Withdrawal pending" : "Withdraw"}</button>
            </form>
          )}

          <Link href="/fuel" className="home-card flex min-h-16 items-center gap-3 text-xl font-bold text-ink">
            <Fuel className="h-7 w-7 text-gold" aria-hidden /> Fuel voucher
          </Link>
        </>
      )}

      {tab === "history" && (
        wallet && wallet.history.length > 0 ? (
          <section className="home-card divide-y divide-[var(--border-faint)]">
            {wallet.history.slice(0, 10).map((w) => (
              <div key={w.id} className="flex items-center justify-between gap-3 py-3">
                <span><span className="block text-lg font-bold capitalize text-ink">{w.status}</span><span className="text-base text-ink-500">{w.created_at}</span></span>
                <strong className="text-xl tabular-nums text-red-600">-{ugx(w.amount)}</strong>
              </div>
            ))}
          </section>
        ) : (
          <p className="home-card py-8 text-center text-lg text-ink-500">None yet</p>
        )
      )}
    </div>
  );
}
