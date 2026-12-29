"use client";
import { Check, ChevronRight, Crown, Users, Receipt as ReceiptIcon, RefreshCw, Star, Wallet } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { CHECKOUT_METHODS, CheckoutMethodCards, type CheckoutMethod } from "../CheckoutMethodCards";
import { PbCheckbox, PbChips, PbChoiceCard, PbSlider, PbToggleRow } from "../ui/PeebeeControls";
import { Sheet, Status } from "./groups/GroupBits";
import { groupTermLabel as period, commonGroupTerm, setGroupTerm, groupReceiptHistoryLabel, groupRefundLabel } from "../../lib/group-membership-disclosure";

type Tier = "standard" | "vip";
type Plan = { tier: Tier; enabled: number; price_ugx: number; period_days: number; benefits: string };
type Receipt = { id: string; tier: Tier; price_ugx: number; period_days: number; starts_at: string; current_period_end: string; cancelled_at: string | null; refund_status?: string; is_active: number };
type Billing = { ready: boolean; recipientName: string | null; owner: boolean; plans: Plan[]; receipts: Receipt[]; limits: { maxPriceUgx: number; minPeriodDays: number; maxPeriodDays: number } };
type Review = { tier: Tier; amount: number; periodDays: number; reference: string; attempted: boolean; receipt?: { membershipId: string; amountUgx: number; currentPeriodEnd: string } };
const fmt = (n: number) => "UGX " + n.toLocaleString("en-UG");
const title = (t: Tier) => t === "vip" ? "VIP" : "Standard";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" });

function useBilling(groupId: string) {
  const path = "/" + encodeURIComponent(groupId) + "/billing";
  const [billing, setBilling] = useState<Billing | null>(null), [error, setError] = useState("");
  const load = useCallback(async () => setBilling(await api.clarionGroups<Billing>(path)), [path]);
  useEffect(() => { let active = true; void api.clarionGroups<Billing>(path).then(r => { if (active) setBilling(r); }).catch(e => { if (active) setError(errorMessage(e)); }); return () => { active = false; }; }, [path]);
  return { path, billing, load, error, setError };
}

/** Member view: choose a tier, pick how to pay and slide to pay. */
export function GroupMembershipScreen({ groupId, userId, refresh }: { groupId: string; userId: string; refresh: () => Promise<void> }) {
  const { path, billing, load, error, setError } = useBilling(groupId);
  const storageKey = "peebee-group-checkout:" + userId + ":" + groupId;
  const [review, setReview] = useState<Review | null>(null), [method, setMethod] = useState<CheckoutMethod>("wallet"), [card, setCard] = useState(false), [balance, setBalance] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const wallet = useCallback(async () => { const [w, opts] = await Promise.all([api.getWallet(), api.getPaymentOptions().catch(() => ({ card: { available: false } }))]); setBalance(w.balance); setCard(!!opts.card?.available); }, []);
  useEffect(() => { let active = true; void Promise.resolve().then(() => { try { const raw = sessionStorage.getItem(storageKey); if (raw) { const r = JSON.parse(raw) as Review; if (active && /^gmem_[a-zA-Z0-9_-]{12,64}$/.test(r.reference) && Number.isSafeInteger(r.amount) && r.amount > 0) setReview(r); } } catch { if (active) setError("The last checkout could not be restored. Check Wallet activity before paying again."); } }); return () => { active = false; }; }, [storageKey, setError]);
  useEffect(() => { void Promise.resolve().then(wallet).catch(() => undefined); }, [wallet]);
  function store(next: Review | null) { if (next) sessionStorage.setItem(storageKey, JSON.stringify(next)); else sessionStorage.removeItem(storageKey); setReview(next); }
  async function run(fn: () => Promise<void>) { setBusy(true); setError(""); try { await fn(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } }
  function begin(p: Plan) { if (review?.attempted && !review.receipt) return; try { store({ tier: p.tier, amount: p.price_ugx, periodDays: p.period_days, reference: "gmem_" + crypto.randomUUID().replace(/-/g, ""), attempted: false }); } catch { setError("Checkout could not be saved securely."); } }
  async function pay() {
    if (!review || review.receipt || busy) return;
    await run(async () => {
      const submitted = { ...review, attempted: true }; store(submitted);
      let result;
      try { result = await api.payClarionGroupMembership({ amount: submitted.amount, idempotencyKey: submitted.reference, groupMembership: { groupId, tier: submitted.tier, periodDays: submitted.periodDays } }); }
      catch (e) { if (e instanceof ApiError && e.code === "membership_price_changed") { store(null); await load(); } throw e; }
      store({ ...submitted, receipt: result }); await load(); await refresh(); void wallet().catch(() => undefined);
    });
  }
  const activeReceipt = billing?.receipts.find(x => !!x.is_active);
  const short = !!review && !review.receipt && balance !== null && balance < review.amount;
  const canPay = !!review && !review.receipt && (review.attempted || (!!billing?.ready && balance !== null && balance >= review.amount));
  useRegisterNavPrimaryAction(review?.receipt ? { label: "Done", icon: Check, onClick: () => store(null) } : review ? { label: review.attempted ? "Retry payment" : "Pay " + fmt(review.amount), confirmation: true, confirmationLabel: review.attempted ? "Slide to retry" : "Slide to pay", detail: fmt(review.amount), disabled: !canPay || busy, busy, onClick: pay } : null, 5);
  if (review?.receipt) return <section className="gx gx-paid" aria-label="Membership paid" data-groups-screen="paid">
    <div className="gx-center"><span className="gx-medal"><Check size={52} strokeWidth={3} aria-hidden /></span><h2 role="status">Membership paid</h2><p className="gx-s">{title(review.tier)} · until {day(review.receipt.currentPeriodEnd)}</p></div>
    <div className="gx-card gx-kv"><div><span className="k">{title(review.tier)}</span><span className="v">{fmt(review.receipt.amountUgx)}</span></div><div><span className="k">Receipt</span><span className="v">{review.receipt.membershipId}</span></div></div>
  </section>;
  return <section className="gx gx-membership" aria-label="Membership" data-groups-screen="membership">
    <h1 className="page-title">Membership</h1>
    {!billing && !error && <div role="status" aria-label="Loading membership" className="gx-sec"><div className="gx-skel" style={{ height: 88 }} /><div className="gx-skel" style={{ height: 88 }} /></div>}
    {billing && <>
      <div className="pb-list" role="group" aria-label="Membership tiers">
        <PbChoiceCard icon={Users} title="Free" sub="Chat and posts" amount="Free" selected={!review && !activeReceipt} onSelect={() => { if (!review?.attempted) store(null); }} />
        {billing.plans.map(p => <PbChoiceCard key={p.tier} icon={p.tier === "vip" ? Crown : Star} title={title(p.tier)} sub={p.benefits || undefined} amount={fmt(p.price_ugx)} amountSub={period(p.period_days)} selected={review?.tier === p.tier} disabled={busy || !billing.ready || !!activeReceipt} onSelect={() => begin(p)} />)}
      </div>
      {activeReceipt && <div className="gx-pend"><Star size={22} aria-hidden /><span className="gx-sp gx-t">{title(activeReceipt.tier)} until {day(activeReceipt.current_period_end)}</span></div>}
      {review && !review.receipt && <>
        <p className="pb-label">Membership is a one-time payment for {period(review.periodDays)}. It does not renew automatically.</p><p className="pb-label">Pay from wallet (other methods top up the wallet)</p>
        <CheckoutMethodCards methods={CHECKOUT_METHODS.filter(x => x.id === "wallet" || x.id === "mobile_money" || (x.id === "card" && card))} method={method} onChange={setMethod} />
        <div className="gx-card gx-kv"><div><span className="k">Wallet</span><span className="v">{balance === null ? "—" : fmt(balance)}</span></div><div><span className="k">{period(review.periodDays)}</span><span className="v">{fmt(review.amount)}</span></div><div className="total"><span className="k">Total</span><span className="v">{fmt(review.amount)}</span></div></div>
        {(short || method !== "wallet") && !review.attempted && <a className="gx-card gx-card--button" href={"/wallet?" + new URLSearchParams({ tab: "topup", amount: String(Math.max(review.amount - (balance ?? 0), 1000)), method: method === "wallet" ? "mobile_money" : method, gift: "1" })} target="_blank" rel="noreferrer"><span className="pb-ico"><Wallet size={22} aria-hidden /></span><span className="gx-sp gx-t">Top up wallet</span><ChevronRight size={20} aria-hidden /></a>}
        <button type="button" className="pb-btn" disabled={busy} onClick={() => run(wallet)}><RefreshCw size={18} aria-hidden />Refresh balance</button>
      </>}
      {billing.receipts.length > 0 && <div className="gx-sec"><h2 className="gx-h2">Recent receipts</h2><p className="gx-s">{groupReceiptHistoryLabel(billing.receipts.length)}</p>{billing.receipts.map(r => <div key={r.id} className="gx-card gx-sec"><div className="gx-row"><span className="pb-ico pb-ico--grey"><ReceiptIcon size={20} aria-hidden /></span><div className="gx-sp"><div className="gx-t">{title(r.tier)}</div><div className="gx-s">Until {day(r.current_period_end)} · {r.refund_status === "refunded" ? "Refunded" : r.cancelled_at ? "Free after expiry" : r.is_active ? "Active" : "Expired"}</div></div><span className="pb-amt">{fmt(r.price_ugx)}</span></div>
        {!r.cancelled_at && !!r.is_active && <button type="button" className="pb-btn" disabled={busy} onClick={() => run(async () => { await api.clarionGroups(path + "/" + encodeURIComponent(r.id) + "/cancel", "POST"); await load(); })}>Keep free after expiry</button>}</div>)}</div>}
    </>}
    {billing && !billing.ready && <p className="gx-status">Paid membership is paused.</p>}
    <Status error={error} />
  </section>;
}

type Draft = { tier: Tier; enabled: boolean; price: number; days: number; benefits: string };
/** Owner view: set the Standard and VIP plans. */
export function GroupTiersScreen({ groupId, refresh, onSaved }: { groupId: string; refresh: () => Promise<void>; onSaved: () => void }) {
  const { path, billing, load, error, setError } = useBilling(groupId);
  const [drafts, setDrafts] = useState<Draft[] | null>(null), [busy, setBusy] = useState(false);
  const limits = billing?.limits, maxPrice = Math.max(1000, limits?.maxPriceUgx ?? 100000);
  const periods = [30, 90, 365].filter(n => !limits || (n >= limits.minPeriodDays && n <= limits.maxPeriodDays));
  const current: Draft[] = drafts ?? (billing ? (["standard", "vip"] as Tier[]).map(t => { const p = billing.plans.find(x => x.tier === t); return { tier: t, enabled: !!p?.enabled, price: p?.price_ugx ?? Math.min(t === "vip" ? 25000 : 10000, maxPrice), days: p?.period_days ?? billing.plans[0]?.period_days ?? (periods.includes(30) ? 30 : periods[0] ?? 30), benefits: p?.benefits ?? "" }; }) : []);
  const set = (i: number, d: Partial<Draft>) => setDrafts(current.map((x, j) => j === i ? { ...x, ...d } : x));
  const sharedDays = commonGroupTerm(current, periods);
  async function save() { if (sharedDays === null) { setError("Choose one permitted duration for both tiers before saving."); return; } setBusy(true); setError(""); try { for (const d of current) await api.clarionGroups(path + "/plan", "POST", { tier: d.tier, enabled: d.enabled, priceUgx: d.price, periodDays: d.days, benefits: d.benefits }); await load(); await refresh(); setDrafts(null); onSaved(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } }
  useRegisterNavPrimaryAction(billing?.owner ? { label: "Save", icon: Check, disabled: busy || sharedDays === null, busy, onClick: save } : null, 5);
  return <section className="gx gx-tiers" aria-label="Paid tiers" data-groups-screen="tiers">
    <h1 className="page-title">Paid tiers</h1>
    {!billing && !error && <div role="status" aria-label="Loading tiers" className="gx-skel" style={{ height: 200 }} />}
    {billing && !billing.ready && <p className="gx-status">Paid membership is paused.</p>}
    {billing?.owner && <div className="gx-card gx-sec"><h2 className="gx-h2">Shared membership duration</h2><p className="gx-s">Standard and VIP use the same exact number of days. Prices and benefits remain separate. Payment is one-time, not automatic renewal.</p>{periods.length > 0 ? <div className="gx-tiles gx-tiles--3" role="group" aria-label="Duration for both tiers">{periods.map(n => <PbChoiceCard key={n} layout="compact" title={period(n)} selected={sharedDays === n} onSelect={() => setDrafts(setGroupTerm(current,n))} />)}</div> : <p className="gx-status">No permitted duration is available. Review Admin limits.</p>}{sharedDays === null && periods.length > 0 && <p className="gx-status">Choose a common duration to reconcile the saved tier settings.</p>}</div>}
    {billing?.owner && current.map((d, i) => <div key={d.tier} className="gx-card gx-sec">
      <PbToggleRow icon={d.tier === "vip" ? Crown : Star} label={title(d.tier)} sub={d.enabled ? undefined : fmt(d.price)} checked={d.enabled} disabled={!billing.ready && !d.enabled} onChange={enabled => set(i, { enabled })} />
      {d.enabled && <>
        <div className="gx-amount"><b>{fmt(d.price)}</b><small>per {period(d.days)}</small></div>
        <PbSlider label={title(d.tier) + " price"} min={500} max={maxPrice} step={500} buttonStep={1000} value={Math.min(maxPrice, d.price)} onChange={price => set(i, { price })} valueText={fmt(d.price)} ticks={[fmt(500).replace("UGX ", ""), Math.round(maxPrice / 2000) + "K", Math.round(maxPrice / 1000) + "K"]} />
        <PbChips label={title(d.tier) + " price presets"} value={d.price} onChange={price => set(i, { price })} options={[5000, 10000, 20000, 50000].filter(n => n <= maxPrice).map(n => ({ value: n, label: n.toLocaleString("en-UG") }))} />
        <label><span className="sr-only">What members get</span><textarea className="gx-field" placeholder="What members get" value={d.benefits} maxLength={600} onChange={e => set(i, { benefits: e.target.value })} /></label>
      </>}
    </div>)}
    <Status error={error} />
  </section>;
}

type RefundRow = { membership_id: string; status: string; price_ugx: number; reason: string; viewerRole: "payer" | "beneficiary"; refunded_at: string | null };
/** Your own group membership receipts, refund requests and refund consents. */
export function GroupReceiptsScreen() {
  const [receipts, setReceipts] = useState<Receipt[] | null>(null), [refunds, setRefunds] = useState<RefundRow[]>([]), [enabled, setEnabled] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const [refundFor, setRefundFor] = useState<Receipt | null>(null), [reason, setReason] = useState(""), [consent, setConsent] = useState<string[]>([]);
  const load = useCallback(async () => { const r = await api.clarionGroups<{ receipts: Receipt[]; refundsEnabled?: boolean }>("/receipts"); setReceipts(r.receipts); setEnabled(!!r.refundsEnabled); if (r.refundsEnabled) setRefunds((await api.clarionGroups<{ refunds: RefundRow[] }>("/refunds")).refunds); }, []);
  useEffect(() => { void Promise.resolve().then(load).catch(e => setError(errorMessage(e))); }, [load]);
  async function action(id: string, p: string, body: unknown, done: string) { setBusy(true); setError(""); try { await api.clarionGroups("/refunds/" + encodeURIComponent(id) + p, "POST", body); await load(); setNotice(done); return true; } catch (e) { setError(errorMessage(e)); return false; } finally { setBusy(false); } }
  useRegisterNavPrimaryAction(refundFor ? { label: "Request refund", icon: ChevronRight, disabled: busy || reason.trim().length < 8, busy, onClick: async () => { if (await action(refundFor.id, "/request", { reason: reason.trim() }, "Refund requested.")) { setRefundFor(null); setReason(""); } } } : null, 6);
  const owed = refunds.filter(r => r.viewerRole === "beneficiary");
  return <section className="gx gx-receipts" aria-label="Receipts" data-groups-screen="receipts">
    <h1 className="page-title">Receipts</h1>
    {!receipts && !error && <div role="status" aria-label="Loading receipts" className="gx-sec"><div className="gx-skel" style={{ height: 80 }} /><div className="gx-skel" style={{ height: 80 }} /></div>}
    {receipts?.length === 0 && <div className="gx-empty"><span className="pb-ico"><ReceiptIcon size={30} aria-hidden /></span><h2>No payments yet</h2></div>}
    {receipts && receipts.length > 0 && <p className="gx-s">{groupReceiptHistoryLabel(receipts.length)}</p>}
    {receipts && receipts.length > 0 && <div className="pb-list">{receipts.map(r => <div key={r.id} className="gx-card gx-sec"><div className="gx-row"><span className="pb-ico pb-ico--grey"><ReceiptIcon size={20} aria-hidden /></span><div className="gx-sp"><div className="gx-t">{title(r.tier)}</div><div className="gx-s">{day(r.starts_at)} – {day(r.current_period_end)}</div></div><span className="pb-amt">{fmt(r.price_ugx)}<small>{r.id}</small></span></div>
      {r.refund_status ? <p className="gx-s">Refund: {groupRefundLabel(r.refund_status)}</p> : enabled && <button type="button" className="pb-btn" onClick={() => { setRefundFor(r); setReason(""); }}>Ask for refund</button>}</div>)}</div>}
    {owed.length > 0 && <div className="gx-sec"><h2 className="gx-h2">Refund requests</h2>{owed.map(r => <div key={r.membership_id} className="gx-card gx-sec"><div className="gx-row"><div className="gx-sp"><div className="gx-t">{r.reason}</div><div className="gx-s">{groupRefundLabel(r.status)}</div></div><span className="pb-amt">{fmt(r.price_ugx)}</span></div>
      {r.status === "requested" && <><PbCheckbox checked={consent.includes(r.membership_id)} onChange={on => setConsent(c => on ? [...c, r.membership_id] : c.filter(x => x !== r.membership_id))}><span className="pb-row__text"><b>Allow {fmt(r.price_ugx)} from my wallet</b></span></PbCheckbox>
        <button type="button" className="pb-btn pb-btn--gold" disabled={busy || !consent.includes(r.membership_id)} onClick={() => void action(r.membership_id, "/consent", { amountUgx: r.price_ugx, confirm: true }, "Refund consent recorded. Completion is separate.")}>Allow refund</button></>}</div>)}</div>}
    <Status notice={notice} error={error} />
    <Sheet open={!!refundFor} title="Ask for refund" onClose={() => setRefundFor(null)}>
      {refundFor && <><div className="gx-card gx-kv"><div><span className="k">{title(refundFor.tier)}</span><span className="v">{fmt(refundFor.price_ugx)}</span></div><div><span className="k">Receipt</span><span className="v">{refundFor.id}</span></div></div>
        <label><span className="sr-only">Refund reason</span><textarea className="gx-field" aria-label="Refund reason" placeholder="Why?" value={reason} minLength={8} maxLength={600} onChange={e => setReason(e.target.value)} /></label></>}
    </Sheet>
  </section>;
}
