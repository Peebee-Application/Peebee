"use client";

import type { EarningsSummary, RewardsSummary } from "../index.js";
import { Banknote, Coins, Gift, HandCoins, HeartHandshake, ListVideo, Lock, Megaphone, Sparkles, Users, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CsField, CsLoading, CsNotice } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, useStudioNavAction, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { timeAgo, ugx } from "./format.js";

const KIND: Record<string, string> = { membership: "Membership", pay_per_view: "Paid post", tip: "Tip", gift: "Gift", ad_share: "Ad share", reward: "Rewards cash-out", cause_release: "Cause funds" };
const KIND_PLURAL: Record<string, string> = { membership: "Memberships", pay_per_view: "Paid posts", tip: "Tips", gift: "Gifts", ad_share: "Ad share", reward: "Rewards", cause_release: "Cause funds" };
const KIND_ICON: Record<string, typeof Users> = { membership: Users, pay_per_view: Lock, tip: HandCoins, gift: Gift, ad_share: Megaphone, reward: Sparkles, cause_release: HeartHandshake };

/** Creator money: a charcoal balance card, spend-on-Peebee, the last 30 days and rewards. "Withdraw" is the bottom-nav action. */
export default function MoneyPage() {
  const { api } = useStudio();
  const router = useRouter();
  const { channel, config, loading } = useMyChannel();
  const [earn, setEarn] = useState<EarningsSummary | null>(null);
  const [rewards, setRewards] = useState<RewardsSummary | null>(null);
  const [move, setMove] = useState(0);
  const [personalWalletActive, setPersonalWalletActive] = useState(false);
  const [personalWalletActivationAvailable, setPersonalWalletActivationAvailable] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    api.creatorEarnings().then(setEarn).catch((e) => setMsg({ ok: false, text: errorMessage(e) }));
    api.creatorRewards().then(setRewards).catch(() => setRewards(null));
    api.getPersonalWalletStatus().then((status) => {
      setPersonalWalletActive(status.active);
      setPersonalWalletActivationAvailable(status.activationAvailable);
    }).catch(() => undefined);
  }, []);
  useEffect(() => { if (channel) load(); }, [channel, load]);

  const inNav = useStudioNavAction(!loading && channel ? { label: "Withdraw", icon: Banknote, onClick: () => router.push("/studio/withdraw") } : null);

  if (loading) return <CsLoading />;
  if (!channel) return <CsNotice tone="info">Open a channel to start earning.</CsNotice>;

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
      load();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  const available = earn?.availableUgx ?? 0;
  const last30 = (earn?.last30Days ?? []).reduce((n, k) => n + k.netUgx, 0);

  return (
    <div className="cs">
      <h1 className="page-title">Money</h1>
      {msg && <CsNotice tone={msg.ok ? "ok" : "error"}>{msg.text}</CsNotice>}

      <section className="cs-hero" aria-label="Your balance">
        <div className="cs-bal-top">
          <span className="cs-bal-ico"><HandCoins aria-hidden /></span>
          <div><small>Available to use</small><b>{ugx(available)}</b></div>
        </div>
        <dl className="cs-bal-stats">
          <div><dt>Earned so far</dt><dd>{ugx(earn?.lifetimeUgx ?? 0)}</dd></div>
          <div><dt>Last 30 days</dt><dd>{ugx(last30)}</dd></div>
        </dl>
      </section>
      {!inNav && <StudioLink href="/studio/withdraw" className="cs-btn cs-btn--gold cs-full"><Banknote aria-hidden />Withdraw</StudioLink>}

      {config?.monetization?.earningsToWalletEnabled && available > 0 && (
        <section className="cs-card">
          <h2 className="cs-h"><span className="cs-h-ico"><Wallet aria-hidden /></span>Spend it on Peebee</h2>
          {personalWalletActive ? <>
            <CsField id="mv-amt" label="Amount (UGX)" prefix="UGX" type="number" inputMode="numeric" value={move || ""} onChange={(v) => setMove(Number(v))} max={available} placeholder="0" />
            <div className="cs-pair">
              <button type="button" onClick={() => setMove(available)} className="cs-btn">All of it</button>
              <button type="button" disabled={busy !== null || move < 1 || move > available} onClick={() => void run("move", async () => { const r = await api.moveEarningsToWallet(move); setMove(0); return `Moved ${ugx(r.movedUgx)} to your personal wallet.`; })} className="cs-btn cs-btn--gold"><Wallet aria-hidden />{busy === "move" ? "Moving…" : "Move to wallet"}</button>
            </div>
          </> : <>
            <p className="cs-muted">Activate your personal wallet to move earnings into it.</p>
            <button type="button" disabled={busy !== null || !personalWalletActivationAvailable} onClick={() => void run("activate", async () => { await api.activatePersonalWallet(); setPersonalWalletActive(true); return "Your personal Peebee wallet is active."; })} className="cs-btn cs-btn--gold cs-full"><Wallet aria-hidden />{busy === "activate" ? "Activating…" : "Activate personal wallet"}</button>
          </>}
        </section>
      )}

      {earn && earn.last30Days.length > 0 && (
        <>
          <h2 className="cs-sec"><Coins aria-hidden />Last 30 days</h2>
          <div className="cs-grid2">
            {earn.last30Days.map((k) => {
              const Icon = KIND_ICON[k.kind] ?? Coins;
              return <div key={k.kind} className="cs-stat"><span className="cs-stat-ico"><Icon aria-hidden /></span><span className="cs-stat-copy"><small>{KIND_PLURAL[k.kind] ?? k.kind} · {k.count}</small><b>{ugx(k.netUgx)}</b></span></div>;
            })}
          </div>
        </>
      )}

      {rewards?.enabled && (
        <section className="cs-card">
          <h2 className="cs-h"><span className="cs-h-ico"><Sparkles aria-hidden /></span>Rewards<span className="cs-right">{ugx(rewards.currentRateUgxPer1000)} / 1,000 pts</span></h2>
          <div className="cs-rw"><div><small>Points</small><b>{rewards.points.toLocaleString()}</b></div><div><small>Worth about</small><b>{ugx(rewards.estimatedValueUgx)}</b></div></div>
          {rewards.nextCashoutAt && <CsNotice tone="info">You can cash out again on {new Date(rewards.nextCashoutAt).toLocaleDateString()}.</CsNotice>}
          <button type="button" disabled={busy !== null || rewards.points < rewards.minCashoutPoints || !!rewards.nextCashoutAt} onClick={() => void run("cash", async () => { const r = await api.cashOutRewards(); return `${r.points.toLocaleString()} points became ${ugx(r.paidUgx)}${r.scalePercent < 100 ? ` (${r.scalePercent}% of full value this month)` : ""}.`; })} className="cs-btn cs-btn--gold cs-full">
            <Coins aria-hidden />{busy === "cash" ? "Working…" : rewards.points < rewards.minCashoutPoints ? `Cash out at ${rewards.minCashoutPoints.toLocaleString()} points` : "Turn points into money"}
          </button>
          {rewards.history.length > 0 && <ul className="space-y-1 text-xs text-ink-500">{rewards.history.slice(0, 5).map((h) => <li key={h.id}>{new Date(h.createdAt.replace(" ", "T") + "Z").toLocaleDateString()}: {h.points.toLocaleString()} points → {ugx(h.paidUgx)}</li>)}</ul>}
        </section>
      )}

      {earn && earn.recent.length > 0 && (
        <>
          <h2 className="cs-sec"><ListVideo aria-hidden />Recent earnings</h2>
          <section className="cs-card cs-list">
            <ul>
              {earn.recent.map((r) => {
                const Icon = KIND_ICON[r.kind] ?? Coins;
                return (
                  <li key={r.id}>
                    <span className="cs-li-ico"><Icon aria-hidden /></span>
                    <span className="cs-li-copy"><b>{KIND[r.kind] ?? r.kind}</b><small>{r.note ? `${r.note} · ` : ""}{timeAgo(r.createdAt)} ago{r.feeUgx > 0 ? ` · Peebee's cut ${ugx(r.feeUgx)}` : ""}</small></span>
                    <span className="cs-li-amt">+{ugx(r.netUgx)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
