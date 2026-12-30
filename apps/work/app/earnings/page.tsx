"use client";

import { Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { ugx } from "../../lib/format";
import { providerHosted } from "@peebee/shared/provider-path";

type Earnings = Awaited<ReturnType<typeof api.workEarnings>>;

export default function EarningsPage() {
  const [data, setData] = useState<Earnings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transferAmount, setTransferAmount] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [personalWalletActivating, setPersonalWalletActivating] = useState(false);
  const [transferMessage, setTransferMessage] = useState("");

  useEffect(() => {
    api.workEarnings().then(setData).catch((e) => setError(errorMessage(e)));
  }, []);

  async function moveToPersonalWallet() {
    if (!data) return;
    const amount = Number(transferAmount);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > data.workWalletBalance) return;
    setTransferBusy(true); setError(null); setTransferMessage("");
    try {
      await api.transferProviderWallet({ providerType: "work", providerId: data.providerId, amount }, crypto.randomUUID());
      setTransferAmount("");
      setTransferMessage("Funds moved to your personal Peebee wallet.");
      setData(await api.workEarnings());
    } catch (e) { setError(errorMessage(e)); }
    finally { setTransferBusy(false); }
  }

  async function activatePersonalWallet() {
    if (!data) return;
    setPersonalWalletActivating(true); setError(null);
    try { await api.activatePersonalWallet(); setData(await api.workEarnings()); }
    catch (e) { setError(errorMessage(e)); }
    finally { setPersonalWalletActivating(false); }
  }

  const field = "min-h-14 w-full rounded-2xl px-4 text-lg";
  const big = "min-h-14 w-full rounded-full bg-gold px-4 text-lg font-bold text-ink-gold disabled:opacity-50";
  const wallet = data && (data.workWalletReady ? (
    <section className="pv-balance" aria-label="Work wallet">
      <p className="pv-balance-label">Work wallet</p>
      <p className="pv-balance-amount">{ugx(data.workWalletBalance)}</p>
      <p className="pv-balance-meta">Confirmed customer payments for your provider profile. Your personal Peebee wallet stays separate.</p>
    </section>
  ) : <p className="home-card p-5 text-sm text-ink-500">Work-wallet separation is pending migration 0175. Until it is applied, provider earnings continue to use the existing personal wallet balance.</p>);
  const move = data && data.workWalletReady && (!data.personalWalletActive && data.personalWalletActivationAvailable || data.personalWalletActive && data.providerWalletTransfersEnabled) && (
    <section className="home-card space-y-3 p-5">
      <h2 className="text-lg font-bold">Move to personal wallet</h2>
      {data.personalWalletActive
        ? <div className="space-y-2"><input aria-label="Amount to move to personal wallet in UGX" inputMode="numeric" value={transferAmount} onChange={(e) => { setTransferAmount(e.target.value.replace(/\D/g, "")); setTransferMessage(""); }} placeholder="Amount in UGX" className={field} />{transferMessage && <p role="status" className="text-sm font-semibold text-green">{transferMessage}</p>}<button type="button" disabled={transferBusy || !transferAmount || Number(transferAmount) > data.workWalletBalance} onClick={() => void moveToPersonalWallet()} className={big}>{transferBusy ? "Moving funds…" : "Move to personal wallet"}</button></div>
        : <div className="space-y-2"><p className="text-sm text-ink-500">Activate a personal wallet on this Peebee identity when you want to move work funds into your personal balance.</p><button type="button" disabled={personalWalletActivating} onClick={() => void activatePersonalWallet()} className={big}>{personalWalletActivating ? "Activating…" : "Activate personal wallet"}</button></div>}
    </section>
  );

  return (
    <div className={providerHosted ? "pz-page pz-split" : "space-y-4"}>
      {providerHosted
        ? <header className="pz-head"><div><p className="pz-kicker">Your work</p><h1 className="pz-title">Earnings</h1></div></header>
        : <h1 className="flex items-center gap-2 text-2xl font-black text-ink"><Wallet className="h-7 w-7 text-gold" aria-hidden /> Earnings</h1>}
      {error && <div className="pv-alert pz-full !m-0" role="alert">{error}</div>}
      {!data && !error && <div role="status" className="pz-full grid gap-3"><span className="sr-only">Loading earnings…</span>{[0, 1].map((n) => <div key={n} aria-hidden className="h-28 animate-pulse rounded-3xl bg-[rgb(var(--surface-muted))]" />)}</div>}
      {data && (
        <>
          <div className="pz-side pz-col">{wallet}{move}</div>
          <div className="pz-col">
            <div className="pv-kpis pv-kpis--4">
              <div className="pv-kpi pv-kpi--hero">
                <span className="pv-kpi-label">Paid · {data.paidJobs} {data.paidJobs === 1 ? "job" : "jobs"}</span>
                <strong className="pv-kpi-value">{ugx(data.paidUgx)}</strong>
                <span className="pv-kpi-sub">Confirmed by customers</span>
              </div>
              <div className="pv-kpi">
                <span className="pv-kpi-label">Coming up (estimated)</span>
                <strong className="pv-kpi-value">{ugx(data.upcomingUgx)}</strong>
                <span className="pv-kpi-sub pv-kpi-sub--gold">{data.upcomingJobs} {data.upcomingJobs === 1 ? "job" : "jobs"} booked</span>
              </div>
              <div className="pv-kpi">
                <span className="pv-kpi-label">Jobs completed</span>
                <strong className="pv-kpi-value">{data.jobsCompleted}</strong>
                <span className="pv-kpi-sub pv-kpi-sub--up">Total finished</span>
              </div>
              <div className="pv-kpi">
                <span className="pv-kpi-label">Average paid job</span>
                <strong className="pv-kpi-value">{data.paidJobs ? ugx(data.paidUgx / data.paidJobs) : "—"}</strong>
                <span className="pv-kpi-sub">Per confirmed job</span>
              </div>
            </div>
            <p className="text-base text-ink-500">Paid earnings reflect jobs the customer confirmed.</p>
          </div>
        </>
      )}
    </div>
  );
}
