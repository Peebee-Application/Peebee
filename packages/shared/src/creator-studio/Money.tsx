"use client";

import type { EarningsSummary, RewardsSummary } from "../index.js";
import { Banknote, Coins, Gift, HandCoins, HeartHandshake, History, Lock, Megaphone, Sparkles, Users, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CsLoading, CsNotice, CsSheet } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, useStudioNavAction, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { timeAgo, ugx } from "./format.js";

const KIND: Record<string, string> = { membership: "Membership", pay_per_view: "Paid post", tip: "Tip", gift: "Gift", ad_share: "Ad share", reward: "Rewards", cause_release: "Cause funds" };
const KIND_PLURAL: Record<string, string> = { membership: "Memberships", pay_per_view: "Paid posts", tip: "Tips", gift: "Gifts", ad_share: "Ad share", reward: "Rewards", cause_release: "Cause funds" };
const KIND_ICON: Record<string, typeof Users> = { membership: Users, pay_per_view: Lock, tip: HandCoins, gift: Gift, ad_share: Megaphone, reward: Sparkles, cause_release: HeartHandshake };

/** Creator money (Screens 33–34): charcoal balance card, stat pair, action rows, Move to wallet sheet, breakdown & recent list. */
export default function MoneyPage() {
  const { api } = useStudio();
  const router = useRouter();
  const { channel, config, loading } = useMyChannel();
  const [earn, setEarn] = useState<EarningsSummary | null>(null);
  const [rewards, setRewards] = useState<RewardsSummary | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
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
  }, [api]);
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
  const presets = [100_000, 200_000].filter((n) => n < available);

  return (
    <div className="cs">
      <h1 className="page-title">Money</h1>
      {msg && <CsNotice tone={msg.ok ? "ok" : "error"}>{msg.text}</CsNotice>}

      <section className="cs-hero" aria-label="Your balance">
        <div className="cs-bal-top cs-bal-top--stack">
          <small>Available to use</small>
          <b>{ugx(available)}</b>
        </div>
      </section>

      <div className="cs-wstats">
        <div className="cs-wstat"><small>Earned so far</small><b>{ugx(earn?.lifetimeUgx ?? 0)}</b></div>
        <div className="cs-wstat"><small>Last 30 days</small><b>{ugx(last30)}</b></div>
      </div>

      {rewards?.enabled && (
        <div className="cs-wstat">
          <small>Rewards points</small>
          <b>{rewards.points.toLocaleString()}</b>
          <p className="mt-0.5 text-xs font-semibold text-ink-500">≈ {ugx(rewards.estimatedValueUgx)}</p>
        </div>
      )}

      {!inNav && <StudioLink href="/studio/withdraw" className="cs-btn cs-btn--gold cs-full"><Banknote aria-hidden />Withdraw</StudioLink>}

      {config?.monetization?.earningsToWalletEnabled && available > 0 && (
        <div className="cs-action-row">
          <span className="cs-action-row-ico" aria-hidden><Wallet /></span>
          <div className="cs-action-row-copy">
            <b>Spend it on Peebee</b>
            <small>{personalWalletActive ? "Move to your wallet" : "Activate your wallet"}</small>
          </div>
          {personalWalletActive ? (
            <button type="button" onClick={() => { setMove(Math.min(200_000, available)); setMoveOpen(true); }} className="cs-btn cs-btn--gold cs-btn--sm">Move</button>
          ) : (
            <button type="button" disabled={busy !== null || !personalWalletActivationAvailable} onClick={() => void run("activate", async () => { await api.activatePersonalWallet(); setPersonalWalletActive(true); return "Your personal Peebee wallet is active."; })} className="cs-btn cs-btn--gold cs-btn--sm">
              {busy === "activate" ? "…" : "Activate"}
            </button>
          )}
        </div>
      )}

      {rewards?.enabled && (
        <div className="cs-action-row">
          <span className="cs-action-row-ico" aria-hidden><Sparkles /></span>
          <div className="cs-action-row-copy">
            <b>Cash out points</b>
            <small>{rewards.nextCashoutAt ? `Next: ${new Date(rewards.nextCashoutAt).toLocaleDateString()}` : `At ${rewards.minCashoutPoints.toLocaleString()} points`}</small>
          </div>
          <button
            type="button"
            disabled={busy !== null || rewards.points < rewards.minCashoutPoints || !!rewards.nextCashoutAt}
            onClick={() => void run("cash", async () => { const r = await api.cashOutRewards(); return `${r.points.toLocaleString()} points became ${ugx(r.paidUgx)}${r.scalePercent < 100 ? ` (${r.scalePercent}% of full value this month)` : ""}.`; })}
            className="cs-btn cs-btn--outline cs-btn--sm"
          >
            {busy === "cash" ? "…" : rewards.points < rewards.minCashoutPoints ? "Soon" : "Cash out"}
          </button>
        </div>
      )}

      {earn && earn.last30Days.length > 0 && (
        <>
          <h2 className="cs-sec"><Coins aria-hidden />Last 30 days</h2>
          <section className="cs-card cs-list py-2">
            <ul>
              {earn.last30Days.map((k) => {
                const Icon = KIND_ICON[k.kind] ?? Coins;
                return (
                  <li key={k.kind}>
                    <span className="cs-li-ico"><Icon aria-hidden /></span>
                    <span className="cs-li-copy"><b>{KIND_PLURAL[k.kind] ?? k.kind}</b><small>{k.count.toLocaleString()}</small></span>
                    <span className="cs-li-amt">{ugx(k.netUgx)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      {earn && earn.recent.length > 0 && (
        <>
          <h2 className="cs-sec"><History aria-hidden />Recent earnings</h2>
          <section className="cs-card cs-list py-2">
            <ul>
              {earn.recent.map((r) => {
                const Icon = KIND_ICON[r.kind] ?? Coins;
                return (
                  <li key={r.id}>
                    <span className="cs-li-ico"><Icon aria-hidden /></span>
                    <span className="cs-li-copy"><b>{KIND[r.kind] ?? r.kind}</b><small>{r.note ? `${r.note} · ` : ""}{timeAgo(r.createdAt)} ago{r.feeUgx > 0 ? ` · cut ${ugx(r.feeUgx)}` : ""}</small></span>
                    <span className="cs-li-amt cs-li-amt--green">+{ugx(r.netUgx)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <CsSheet
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
        title="Move to wallet"
        footer={
          <button
            type="button"
            disabled={busy !== null || move < 1 || move > available}
            onClick={async () => {
              await run("move", async () => {
                const r = await api.moveEarningsToWallet(move);
                setMoveOpen(false);
                setMove(0);
                return `Moved ${ugx(r.movedUgx)} to your personal wallet.`;
              });
            }}
            className="cs-btn cs-btn--gold cs-full"
          >
            <Wallet aria-hidden />{busy === "move" ? "Moving…" : "Move to wallet"}
          </button>
        }
      >
        <p className="cs-big-amt">{ugx(move)}</p>
        <div className="cs-opts cs-opts--3">
          {presets.map((amt) => (
            <button key={amt} type="button" onClick={() => setMove(amt)} className={move === amt ? "cs-opt cs-opt--stack is-on" : "cs-opt cs-opt--stack"}>
              <span className="cs-opt-ico" aria-hidden><Banknote /></span>
              <span>{amt.toLocaleString()}</span>
            </button>
          ))}
          <button type="button" onClick={() => setMove(available)} className={move === available ? "cs-opt cs-opt--stack is-on" : "cs-opt cs-opt--stack"}>
            <span className="cs-opt-ico" aria-hidden><Wallet /></span>
            <span>All</span>
          </button>
        </div>
        <div className="cs-sum-box">
          <div className="cs-sum-row"><span>Available</span><strong>{ugx(available)}</strong></div>
          <div className="cs-sum-row"><span>Moves to</span><strong>Personal wallet</strong></div>
          <div className="cs-sum-row"><span>Left in Studio</span><strong>{ugx(Math.max(0, available - move))}</strong></div>
        </div>
      </CsSheet>
    </div>
  );
}
