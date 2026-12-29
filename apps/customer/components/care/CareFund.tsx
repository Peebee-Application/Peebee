"use client";

import { ArrowDownLeft, ArrowUpRight, Building2, CalendarClock, Check, ChevronDown, CreditCard, Crown, FlaskConical, HandCoins, HandHeart, HeartHandshake, Hospital, PiggyBank, Pill, Plus, Receipt, Send, Settings, Share2, ShieldCheck, Smartphone, Stethoscope, UserCheck, UserMinus, UserPlus, Users, Wallet } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CareDependant, CareFamilyAccount, CareFamilyAccountLeeway, CareFamilyAccountMember, CareFamilyAccountWithdrawalRequest, CareFamilyWalletLedgerEntry, CareFamilyWithdrawalMode, PurposeAccount } from "@peebee/shared";
import { CcConfirm, CcSegmented, CcSelect, cx } from "../clarion/circles/controls";
import { api, errorMessage } from "../../lib/api";
import { availablePresets, DESTINATION_LABELS, FUND_PRESETS, fundMonth, grantDestinations, initial, presetDestinations, presetForMode, remainingGrant, ugx, type FundDestination, type FundPreset } from "../../lib/care-ui";
import { careHref, careSandbox, CareAvatar, CareDock, CareEmpty, CareKv, CareLoading, CareMoney, CareOption, CareRoundButton, CareSheet, CareStatus, CareTag, CareTitle, CareToggleCard } from "./CareUi";

type Data = { accounts: CareFamilyAccount[]; ledger: CareFamilyWalletLedgerEntry[]; destCtl: boolean; purpose: boolean; modes: CareFamilyWithdrawalMode[] | undefined };
type Tab = "activity" | "members" | "withdrawals";
const ROLE: Record<CareFamilyAccountMember["role"], { label: string; icon: typeof Crown }> = {
  manager: { label: "Co-manager", icon: ShieldCheck },
  contributor: { label: "Contributor", icon: HeartHandshake },
  beneficiary: { label: "Beneficiary", icon: HandHeart },
};
const PRESET_ICON: Record<FundPreset, typeof Crown> = { care_only: Hospital, approval: UserCheck, allowance: CalendarClock, purpose: PiggyBank };
const DEST_ICON: Record<FundDestination, typeof Wallet> = { wallet: Wallet, mtn_momo: Smartphone, airtel_money: Smartphone, purpose_account: PiggyBank };
const dateShort = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const timeShort = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true }).replace(" ", " ");
const when = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? "Today · " + timeShort(iso) : dateShort(iso));
const nextMonthStart = () => { const d = new Date(); return dateShort(new Date(d.getFullYear(), d.getMonth() + 1, 1).toISOString()); };
const grantUsable = (g: CareFamilyAccountLeeway) => g.status === "active" && remainingGrant(g) > 0 && new Date(g.expires_at).getTime() > Date.now();
const accountOf = (e: CareFamilyWalletLedgerEntry) => e.account_id ?? e.wallet_id;

export function CareFund() {
  const router = useRouter();
  const params = useSearchParams();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cur, setCur] = useState(params.get("id") ?? "");
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) || "activity");
  const [picked, setPicked] = useState(false);
  const [req, setReq] = useState<string | null>(params.get("req"));
  const [grantPick, setGrantPick] = useState<string | null>(null);
  const [allowPick, setAllowPick] = useState(false);
  const [all, setAll] = useState(false);
  const [sheet, setSheet] = useState<null | "contribute" | "member" | "request" | "withdraw" | "review" | "new" | "settings" | "switch">(null);
  const [receipt, setReceipt] = useState<CareFamilyWalletLedgerEntry | null>(null);
  const [removing, setRemoving] = useState<CareFamilyAccountMember | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await api.careFamilyAccounts();
      setData({ accounts: r.accounts, ledger: r.ledger, destCtl: !!r.approvers_control_destination, purpose: !!r.purpose_accounts_enabled, modes: r.allowed_withdrawal_modes });
      setCur((c) => (r.accounts.some((a) => a.id === c) ? c : r.accounts[0]?.id ?? ""));
    } catch (e) { setError(errorMessage(e)); setData({ accounts: [], ledger: [], destCtl: false, purpose: false, modes: undefined }); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load once on mount; state is set when the request returns
  useEffect(() => { void load(); }, [load]);
  const acct = data?.accounts.find((a) => a.id === cur) ?? null;
  const fundsRef = useRef<HTMLDivElement>(null);
  // Keep the open Fund's card at the start of the carousel (deep links and switching).
  useEffect(() => {
    const box = fundsRef.current;
    const card = box?.querySelector<HTMLElement>('[data-fund="' + cur + '"]');
    if (box && card) box.scrollTo({ left: card.offsetLeft - box.offsetLeft - 20 });
  }, [cur, data, tab]);
  const role = acct?.my_role ?? "manager";
  const manager = role === "manager";
  const preset = presetForMode(acct?.withdrawal_mode);
  const ledger = useMemo(() => (data?.ledger ?? []).filter((e) => accountOf(e) === cur), [data, cur]);
  const pending = (acct?.withdrawal_requests ?? []).filter((w) => w.status === "pending");
  const myGrants = (acct?.active_leeways ?? []).filter(grantUsable);
  const myWaiting = (acct?.withdrawal_requests ?? []).filter((w) => w.status === "pending");
  const reqRow = pending.find((w) => w.id === req) ?? null;
  const grant = myGrants.find((g) => g.id === grantPick) ?? null;
  const switchTo = (id: string) => { setCur(id); setPicked(false); setReq(null); setGrantPick(null); setAllowPick(false); setTab("activity"); };
  const remove = async () => {
    if (!acct || !removing) return;
    setBusy(true);
    try { await api.careRemoveFamilyAccountMember(acct.id, removing.user_id); setRemoving(null); await load(); } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  };
  if (!data) return <div className="care"><CareTitle title="Fund" /><CareLoading /></div>;
  if (!acct) return <div className="care">
    <CareTitle title="Fund"><CareRoundButton icon={Plus} label="New Fund" onClick={() => setSheet("new")} /></CareTitle>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareEmpty icon={HandCoins} title="No Fund yet"><button type="button" className="care-btn ink full" onClick={() => setSheet("new")}><Plus size={18} aria-hidden />New Fund</button></CareEmpty>
    {sheet === "new" && <NewFundSheet modes={data.modes} close={() => setSheet(null)} done={(id) => { setSheet(null); setCur(id); void load(); }} />}
  </div>;
  const compact = manager && tab !== "activity";
  const allowanceCap = Math.min(Number(acct.direct_withdraw_limit_ugx ?? 0) || acct.balance_ugx, acct.balance_ugx);
  return <div className="care">
    <CareTitle title="Fund">
      {manager && <CareRoundButton icon={Settings} label="Fund settings" onClick={() => setSheet("settings")} />}
      <CareRoundButton icon={Plus} label={manager && tab === "members" ? "Add member" : "New Fund"} onClick={() => setSheet(manager && tab === "members" ? "member" : "new")} />
    </CareTitle>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    {compact ? <button type="button" className="care-card care-up" onClick={() => setSheet("switch")} aria-label="Switch Fund">
      <span className="care-av" style={{ borderRadius: 14 }}><HandCoins size={22} aria-hidden /></span>
      <span className="care-tx"><b style={{ fontSize: 17 }}>{acct.beneficiary_label}</b><span className="care-line"><UserCheck size={14} aria-hidden /><span>{FUND_PRESETS[preset].label} · You manage</span></span></span>
      <span className="care-amt">{ugx(acct.balance_ugx)}<small>UGX</small></span><ChevronDown size={20} aria-hidden />
    </button> : <div className="care-funds" role="radiogroup" aria-label="Funds" ref={fundsRef}>{data.accounts.map((a) => <FundCard key={a.id} a={a} on={a.id === cur && picked} onClick={() => { if (a.id !== cur) { switchTo(a.id); setPicked(!!a.can_contribute || a.my_role !== "beneficiary"); } else setPicked((p) => !p); }} />)}</div>}
    {manager && <CcSegmented value={tab} onChange={(v) => { setTab(v); setPicked(false); setReq(null); }} label="Fund" options={[{ value: "activity", label: "Activity" }, { value: "members", label: "Members" }, { value: "withdrawals", label: "Withdrawals", count: pending.length }]} />}

    {role === "beneficiary" && preset === "care_only" && <><p className="care-sec">Pay at</p><div className="care-grid c3">
      <CareOption col on={false} onClick={() => router.push(careHref("/care/doctors"))} icon={Stethoscope} label="Clinics" />
      <CareOption col on={false} onClick={() => router.push(careHref("/care/tests"))} icon={FlaskConical} label="Labs" />
      <CareOption col on={false} onClick={() => router.push(careHref("/pharmacy"))} icon={Pill} label="Pharmacies" />
    </div></>}
    {role === "beneficiary" && preset === "approval" && <>
      <h2 className="care-h2">Withdrawals</h2>
      <div className="care-list">
        {myGrants.map((g) => <button key={g.id} type="button" aria-pressed={grantPick === g.id} className={cx("care-card care-pick care-up", grantPick === g.id && "on")} onClick={() => setGrantPick(grantPick === g.id ? null : g.id)}>
          <span className="care-av" style={{ borderRadius: 14, background: "var(--cc-on)", color: "var(--cc-goldtx)" }}><Check size={22} aria-hidden /></span>
          <span className="care-tx"><span style={{ display: "flex", gap: 8, alignItems: "center" }}><CareTag tone="ok">Approved</CareTag><span className="care-line"><span>Ends {dateShort(g.expires_at)}</span></span></span><b style={{ fontSize: 16 }}>Ready to withdraw</b></span>
          <span className="care-amt">{ugx(remainingGrant(g))}<small>UGX</small></span>
        </button>)}
        {myWaiting.map((w) => <div key={w.id} className="care-card care-up">
          <span className="care-av" style={{ borderRadius: 14 }}><CalendarClock size={22} aria-hidden /></span>
          <span className="care-tx"><span style={{ display: "flex", gap: 8, alignItems: "center" }}><CareTag tone="wait">Waiting</CareTag><span className="care-line"><span>{when(w.created_at)}</span></span></span><b style={{ fontSize: 16 }}>{w.reason || "Withdrawal"}</b></span>
          <span className="care-amt">{ugx(w.requested_amount_ugx)}<small>UGX</small></span>
        </div>)}
      </div>
      <button type="button" className="care-link" onClick={() => setSheet("request")}><span className="ci"><Send size={20} aria-hidden /></span><span>Request withdrawal</span></button>
    </>}
    {role === "beneficiary" && (preset === "allowance" || preset === "purpose") && <button type="button" aria-pressed={allowPick} className={cx("care-card care-pick", allowPick && "on")} style={{ display: "flex", flexDirection: "column", gap: 8, textAlign: "left" }} onClick={() => setAllowPick((x) => !x)}>
      <span className="care-meta"><span style={{ color: "var(--cc-ink)", fontSize: 16, fontWeight: 800 }}>{preset === "purpose" ? "Purpose Account" : "Allowance"}</span><span>Each withdrawal</span></span>
      <span className="care-meta"><span>Up to</span><span className="care-amt" style={{ fontSize: 24 }}>{ugx(allowanceCap)}<small>UGX</small></span></span>
      <span className="care-line"><span>Month resets {nextMonthStart()}</span></span>
    </button>}

    {tab === "activity" && <>
      <h2 className="care-h2">Activity{ledger.length > 5 && <button type="button" onClick={() => setAll((x) => !x)}>{all ? "Less" : "See all"}</button>}</h2>
      {ledger.length === 0 ? <CareEmpty icon={Receipt} title="No activity yet" /> : <div className="care-rows">{(all ? ledger : ledger.slice(0, 5)).map((e) => {
        const plus = e.entry_type === "topup";
        const Icon = plus ? ArrowDownLeft : e.entry_type === "refund" ? Smartphone : /lab/i.test(e.facility_name) ? FlaskConical : /pharm/i.test(e.facility_name) ? Pill : Hospital;
        return <button key={e.id} type="button" className="care-row" onClick={() => setReceipt(e)}>
          <span className="ci"><Icon size={20} aria-hidden /></span>
          <span className="care-tx"><b style={{ fontSize: 16 }}>{plus ? "Contribution" : e.entry_type === "refund" ? "Withdrawal" : e.facility_name || "Payment"}</b><span className="care-line"><span>{(e.entry_type === "facility_settlement" ? "Payment · " : "") + dateShort(e.created_at)}</span></span></span>
          <span className="care-amt" style={{ color: plus ? "var(--cc-green)" : "var(--cc-ink)" }}>{(plus ? "+" : "−") + ugx(e.amount_ugx)}</span>
        </button>;
      })}</div>}
    </>}
    {tab === "members" && manager && <div className="care-rows">{(acct.members ?? []).map((m) => {
      const me = m.role === "manager" && m.user_id === acct.sponsor_user_id;
      const R = me ? { label: "Manager", icon: Crown } : ROLE[m.role];
      return <div key={m.user_id} className="care-row">
        <CareAvatar name={m.name ?? "?"} />
        <span className="care-tx"><b style={{ fontSize: 16 }}>{m.name ?? "Member"}</b><span className="care-line"><R.icon size={14} aria-hidden /><span>{(me ? "You · " : "") + R.label}</span></span></span>
        {me ? <CareTag>Owner</CareTag> : <button type="button" className="care-rbtn sm" aria-label={"Remove " + (m.name ?? "member")} onClick={() => setRemoving(m)}><UserMinus size={20} aria-hidden /></button>}
      </div>;
    })}</div>}
    {tab === "withdrawals" && manager && <>
      {pending.length > 0 && <><h2 className="care-h2">Waiting for you</h2><div className="care-list">{pending.map((w) => <button key={w.id} type="button" aria-pressed={req === w.id} className={cx("care-card care-pick care-up", req === w.id && "on")} onClick={() => setReq(req === w.id ? null : w.id)}>
        <CareAvatar name={w.beneficiary_name ?? "?"} />
        <span className="care-tx"><b style={{ fontSize: 16 }}>{w.beneficiary_name ?? "Beneficiary"}</b><span className="care-line"><span>{when(w.created_at)}</span></span><span className="care-line"><span style={{ color: "var(--cc-ink)", fontWeight: 700 }}>{w.reason}</span></span></span>
        <span className="care-amt">{ugx(w.requested_amount_ugx)}<small>UGX</small></span>
      </button>)}</div></>}
      <h2 className="care-h2">Done</h2>
      {(acct.withdrawal_requests ?? []).filter((w) => w.status !== "pending").length === 0 ? <CareEmpty icon={Receipt} title="Nothing yet" /> : <div className="care-rows">{(acct.withdrawal_requests ?? []).filter((w) => w.status !== "pending").map((w) => <div key={w.id} className="care-row">
        <span className="care-tx"><b style={{ fontSize: 16 }}>{w.beneficiary_name ?? "Beneficiary"}</b><span className="care-line"><span>{dateShort(w.decided_at ?? w.created_at)}</span></span></span>
        <span className="care-amt">{ugx(w.approved_amount_ugx ?? w.requested_amount_ugx)}</span>
        <CareTag tone={w.status === "approved" ? "ok" : w.status === "declined" ? "bad" : "plain"}>{w.status === "approved" ? "Approved" : w.status === "declined" ? "Declined" : "Cancelled"}</CareTag>
      </div>)}</div>}
    </>}

    {!sheet && !receipt && !removing && tab === "activity" && picked && acct.can_contribute !== false && <CareDock label="Contribute" sublabel={acct.beneficiary_label} icon={HandCoins} back={() => setPicked(false)} onClick={() => setSheet("contribute")} />}
    {!sheet && reqRow && <CareDock label="Review request" sublabel={(reqRow.beneficiary_name?.split(" ")[0] ?? "") + " · UGX " + ugx(reqRow.requested_amount_ugx)} icon={UserCheck} back={() => setReq(null)} onClick={() => setSheet("review")} />}
    {!sheet && grant && <CareDock label="Withdraw" sublabel={"UGX " + ugx(remainingGrant(grant))} icon={ArrowUpRight} back={() => setGrantPick(null)} onClick={() => setSheet("withdraw")} />}
    {!sheet && allowPick && <CareDock label="Withdraw" sublabel={"Up to UGX " + ugx(allowanceCap)} icon={ArrowUpRight} back={() => setAllowPick(false)} disabled={allowanceCap <= 0} onClick={() => setSheet("withdraw")} />}

    {sheet === "switch" && <CareSheet title="Funds" close={() => setSheet(null)}>
      <div className="care-list">{data.accounts.map((a) => <CareOption key={a.id} on={a.id === cur} onClick={() => { switchTo(a.id); setTab("members"); setSheet(null); }} icon={HandCoins} label={a.beneficiary_label} sub={"UGX " + ugx(a.balance_ugx)} />)}</div>
    </CareSheet>}
    {sheet === "contribute" && <ContributeSheet acct={acct} close={() => setSheet(null)} done={() => { setSheet(null); setPicked(false); void load(); }} />}
    {sheet === "member" && <AddMemberSheet acct={acct} close={() => setSheet(null)} done={() => { setSheet(null); void load(); }} />}
    {sheet === "request" && <RequestSheet acct={acct} close={() => setSheet(null)} done={() => { setSheet(null); void load(); }} />}
    {sheet === "withdraw" && <WithdrawSheet acct={acct} grant={grant} preset={preset} purpose={data.purpose} cap={grant ? remainingGrant(grant) : allowanceCap} close={() => setSheet(null)} done={() => { setSheet(null); setGrantPick(null); setAllowPick(false); void load(); }} />}
    {sheet === "review" && reqRow && <ReviewSheet acct={acct} w={reqRow} destCtl={data.destCtl} purpose={data.purpose} close={() => setSheet(null)} done={() => { setSheet(null); setReq(null); void load(); }} />}
    {sheet === "new" && <NewFundSheet modes={data.modes} close={() => setSheet(null)} done={(id) => { setSheet(null); switchTo(id); void load(); }} />}
    {sheet === "settings" && <SettingsSheet acct={acct} modes={data.modes} close={() => setSheet(null)} done={() => { setSheet(null); void load(); }} />}
    {receipt && <ReceiptSheet e={receipt} acct={acct} close={() => setReceipt(null)} />}
    <CcConfirm open={!!removing} title={"Remove " + (removing?.name?.split(" ")[0] ?? "member") + "?"} body={(removing ? ROLE[removing.role].label : "") + " · " + acct.beneficiary_label} confirmLabel="Remove" cancelLabel="Keep" icon={UserMinus} busy={busy} onConfirm={remove} onCancel={() => setRemoving(null)} />
  </div>;
}

function FundCard({ a, on, onClick }: { a: CareFamilyAccount; on: boolean; onClick: () => void }) {
  const m = fundMonth(a);
  const p = presetForMode(a.withdrawal_mode);
  const P = PRESET_ICON[p];
  return <button type="button" role="radio" aria-checked={on} className={cx("care-fund", on && "on")} data-fund={a.id} onClick={onClick}>
    <span className="top"><HandCoins size={20} aria-hidden />{a.beneficiary_label}<span className="role">{a.my_role === "beneficiary" ? "Beneficiary" : a.my_role === "contributor" ? "Contributor" : "Manager"}</span></span>
    <span className="bal" style={{ display: "block" }}><small>UGX</small>{ugx(a.balance_ugx)}</span>
    {m.limit > 0 && <><span className="row"><span>This month</span><span>Limit {ugx(m.limit)}</span></span><span className="bar" style={{ display: "block" }}><i style={{ width: m.pct + "%" }} /></span><span className="row"><span>Spent {ugx(m.spent)}</span><span>Left {ugx(m.left)}</span></span></>}
    <span className="foot"><span className="care-stack">{(a.members ?? []).slice(0, 4).map((x) => <span key={x.user_id}>{initial(x.name)}</span>)}</span><span className="preset"><P size={16} aria-hidden />{FUND_PRESETS[p].label}</span></span>
  </button>;
}

function ContributeSheet({ acct, close, done }: { acct: CareFamilyAccount; close: () => void; done: () => void }) {
  const [amount, setAmount] = useState(50_000);
  const [source, setSource] = useState<"wallet" | "mobile_money" | "card">("wallet");
  const [msisdn, setMsisdn] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pay = async () => {
    setError(null);
    try {
      const r = await api.careContributeFamilyAccount(acct.id, { amount_ugx: amount, funding_source: careSandbox() ? "sandbox_simulated" : source, msisdn: source === "mobile_money" ? msisdn.trim() : undefined });
      if (r.redirect_url && !careSandbox()) { window.location.assign(r.redirect_url); return; }
      done();
    } catch (e) { setError(errorMessage(e)); throw e; }
  };
  return <CareSheet title={"Contribute · " + acct.beneficiary_label} close={close} icon={HandCoins}>
    <CareMoney value={amount} onChange={setAmount} min={1000} max={2_000_000} />
    <div className="care-list" role="radiogroup" aria-label="Pay with">
      <CareOption on={source === "wallet"} onClick={() => setSource("wallet")} icon={Wallet} label="Pay from Peebee" sub="Peebee Wallet" />
      <CareOption on={source === "mobile_money"} onClick={() => setSource("mobile_money")} icon={Smartphone} label="Mobile money" sub="MTN · Airtel" />
      <CareOption on={source === "card"} onClick={() => setSource("card")} icon={CreditCard} label="Card" sub="Visa · Mastercard" />
    </div>
    {source === "mobile_money" && <label className="care-field"><Smartphone size={18} aria-hidden /><input inputMode="tel" aria-label="Phone number" placeholder="07XX XXX XXX" value={msisdn} onChange={(e) => setMsisdn(e.target.value)} /></label>}
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Pay" sublabel={"UGX " + ugx(amount)} icon={HandCoins} confirm confirmLabel="Slide to pay" disabled={amount < 1000 || (source === "mobile_money" && msisdn.replace(/\D/g, "").length < 9)} onClick={pay} />
  </CareSheet>;
}

function AddMemberSheet({ acct, close, done }: { acct: CareFamilyAccount; close: () => void; done: () => void }) {
  const [id, setId] = useState("");
  const [role, setRole] = useState<CareFamilyAccountMember["role"]>("contributor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true); setError(null);
    try { await api.careAddFamilyAccountMember(acct.id, { identifier: id.trim(), role, can_contribute: role !== "beneficiary" || undefined, can_spend: role === "beneficiary" || undefined }); done(); }
    catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title={"Add member · " + acct.beneficiary_label} close={close} icon={UserPlus}>
    <label className="care-field"><Users size={18} aria-hidden /><input aria-label="Phone, @username or Peebee ID" placeholder="Phone, @username or Peebee ID" value={id} onChange={(e) => setId(e.target.value)} /></label>
    <p className="care-sec">Role</p>
    <div className="care-grid c3" role="radiogroup" aria-label="Role">{(["contributor", "beneficiary", "manager"] as const).map((r) => <CareOption key={r} col on={role === r} onClick={() => setRole(r)} icon={ROLE[r].icon} label={ROLE[r].label} />)}</div>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Add member" sublabel={ROLE[role].label} icon={UserPlus} disabled={id.trim().length < 3} busy={busy} onClick={add} />
  </CareSheet>;
}

function RequestSheet({ acct, close, done }: { acct: CareFamilyAccount; close: () => void; done: () => void }) {
  const max = Math.max(1000, Math.min(acct.balance_ugx, fundMonth(acct).limit ? fundMonth(acct).left : acct.balance_ugx));
  const [amount, setAmount] = useState(Math.min(30_000, max));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try { await api.careRequestFamilyAccountWithdrawal(acct.id, { requested_amount_ugx: amount, reason: note.trim() || undefined }); done(); }
    catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title={"Withdraw · " + acct.beneficiary_label} close={close} icon={Send}>
    <CareMoney value={amount} onChange={setAmount} max={max} />
    <label className="care-field"><input aria-label="Note" placeholder="Note, like Transport to Mulago" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></label>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Send request" sublabel={"UGX " + ugx(amount)} icon={Send} busy={busy} disabled={amount < 1000} onClick={send} />
  </CareSheet>;
}

function WithdrawSheet({ acct, grant, preset, purpose, cap, close, done }: { acct: CareFamilyAccount; grant: CareFamilyAccountLeeway | null; preset: FundPreset; purpose: boolean; cap: number; close: () => void; done: () => void }) {
  const dests = grant ? grantDestinations(grant, purpose) : presetDestinations(preset, purpose);
  const [amount, setAmount] = useState(cap);
  const [dest, setDest] = useState<FundDestination | "">(dests[0] ?? "");
  const [msisdn, setMsisdn] = useState("");
  const [pas, setPas] = useState<PurposeAccount[]>([]);
  const [pa, setPa] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (dests.includes("purpose_account")) void api.listPurposeAccounts().then((r) => { const list = r.accounts.filter((x) => x.status === "active"); setPas(list); setPa((v) => v || list[0]?.id || ""); }, () => undefined); }, [dests.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const momo = dest === "mtn_momo" || dest === "airtel_money";
  const chosenPa = pas.find((x) => x.id === pa);
  const go = async () => {
    if (!dest) return;
    setError(null);
    try { await api.careReleaseFamilyAccountFunds(acct.id, { leeway_id: grant?.id, destination: dest, amount_ugx: amount, msisdn: momo ? msisdn.trim() : undefined, purpose_account_id: dest === "purpose_account" ? pa : undefined }); done(); }
    catch (e) { setError(errorMessage(e)); throw e; }
  };
  return <CareSheet title={"Withdraw · " + acct.beneficiary_label} close={close} icon={ArrowUpRight}>
    {grant && <div className="care-card care-up" style={{ background: "var(--cc-soft)", boxShadow: "none" }}><span className="care-tx"><span style={{ display: "flex", gap: 8, alignItems: "center" }}><CareTag tone="ok">Approved</CareTag><span className="care-line"><span>Ends {dateShort(grant.expires_at)}</span></span></span></span><span className="care-amt">{ugx(cap)}<small>UGX</small></span></div>}
    <CareMoney value={amount} onChange={setAmount} max={cap} />
    <p className="care-sec">Send to</p>
    <div className="care-grid" role="radiogroup" aria-label="Send to">{dests.map((d) => <CareOption key={d} on={dest === d} onClick={() => setDest(d)} icon={DEST_ICON[d]} label={DESTINATION_LABELS[d]} />)}</div>
    {momo && <label className="care-field"><Smartphone size={18} aria-hidden /><input inputMode="tel" aria-label="Phone number" placeholder="07XX XXX XXX" value={msisdn} onChange={(e) => setMsisdn(e.target.value)} /></label>}
    {dest === "purpose_account" && (pas.length ? <><CcSelect label="Purpose Account" value={pa} onChange={setPa} icon={PiggyBank} options={pas.map((x) => ({ value: x.id, label: x.name }))} />{chosenPa && <p className="care-note"><ShieldCheck size={16} aria-hidden />Peebee only · {chosenPa.allowed_categories.map((c) => c.replace(/_/g, " ").replace(/\b\w/g, (s) => s.toUpperCase()).replace(" Care", " & Care")).join(" · ")}</p>}</> : <CareStatus tone="error">No Purpose Account yet</CareStatus>)}
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Withdraw" sublabel={"UGX " + ugx(amount) + (dest ? " · " + DESTINATION_LABELS[dest] : "")} icon={ArrowUpRight} confirm confirmLabel="Slide to withdraw" disabled={!dest || amount < 1000 || amount > cap || (momo && msisdn.replace(/\D/g, "").length < 9) || (dest === "purpose_account" && !pa)} onClick={go} />
  </CareSheet>;
}

function ReviewSheet({ acct, w, destCtl, purpose, close, done }: { acct: CareFamilyAccount; w: CareFamilyAccountWithdrawalRequest; destCtl: boolean; purpose: boolean; close: () => void; done: () => void }) {
  const max = Math.max(1000, Math.min(acct.balance_ugx, w.requested_amount_ugx));
  const [amount, setAmount] = useState(Math.min(w.requested_amount_ugx, max));
  const [wallet, setWallet] = useState(true);
  const [momo, setMomo] = useState(true);
  const [pa, setPa] = useState(false);
  const [hours, setHours] = useState(72);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decide = async (action: "approve" | "decline") => {
    setBusy(true); setError(null);
    try {
      await api.careDecideFamilyAccountWithdrawalRequest(acct.id, w.id, action === "decline" ? { action } : { action, approved_amount_ugx: amount, expires_in_hours: hours, ...(destCtl ? { allow_wallet_transfer: wallet, allow_momo_withdraw: momo, allow_purpose_account: purpose ? pa : undefined } : {}) });
      done();
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title="Withdrawal request" close={close} icon={UserCheck}>
    <div className="care-card care-up"><CareAvatar name={w.beneficiary_name ?? "?"} size="lg" /><span className="care-tx"><b style={{ fontSize: 17 }}>{w.beneficiary_name ?? "Beneficiary"}</b><span className="care-line"><span>{w.reason || "Withdrawal"}</span></span></span><span className="care-amt">{ugx(w.requested_amount_ugx)}<small>UGX</small></span></div>
    <p className="care-sec">Approve</p>
    <CareMoney value={amount} onChange={setAmount} max={max} quick={false} />
    {destCtl && <><p className="care-sec">Allowed destinations</p><div className="care-grid">
      <CareToggleCard on={wallet} onClick={() => setWallet((x) => !x)} icon={Wallet} label="Peebee Wallet" />
      <CareToggleCard on={momo} onClick={() => setMomo((x) => !x)} icon={Smartphone} label="Mobile money" />
      {purpose && <div className="full"><CareToggleCard on={pa} onClick={() => setPa((x) => !x)} icon={PiggyBank} label="Purpose Account" /></div>}
    </div></>}
    <p className="care-sec">Ends in</p>
    <div className="care-grid c3" role="radiogroup" aria-label="Ends in">{[[24, "1 day"], [72, "3 days"], [168, "7 days"]].map(([h, l]) => <CareOption key={h} col on={hours === h} onClick={() => setHours(Number(h))} label={String(l)} />)}</div>
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Approve" sublabel={"UGX " + ugx(amount)} icon={Check} busy={busy} disabled={destCtl && !wallet && !momo && !pa} onClick={() => decide("approve")} companion={{ label: "Decline", onClick: () => void decide("decline"), disabled: busy }} />
  </CareSheet>;
}

function ReceiptSheet({ e, acct, close }: { e: CareFamilyWalletLedgerEntry; acct: CareFamilyAccount; close: () => void }) {
  const kind = e.entry_type === "topup" ? "Contribution" : e.entry_type === "refund" ? "Withdrawal" : "Paid";
  const share = async () => {
    const text = kind + " · UGX " + ugx(e.amount_ugx) + (e.facility_name ? " · " + e.facility_name : "") + " · " + e.receipt_ref;
    try { if (navigator.share) await navigator.share({ title: "Peebee receipt", text }); else await navigator.clipboard?.writeText(text); } catch { /* cancelled */ }
  };
  return <CareSheet title="Receipt" close={close} icon={Receipt}>
    <div style={{ textAlign: "center" }}><div className="care-amt" style={{ fontSize: 36, justifyContent: "center" }}><small style={{ marginRight: 6 }}>UGX</small>{ugx(e.amount_ugx)}</div><CareTag tone="ok">{kind}</CareTag></div>
    <div className="care-card"><CareKv rows={[e.entry_type === "facility_settlement" ? { icon: Building2, label: "Paid to", value: e.facility_name } : null, { icon: HandCoins, label: "Account", value: acct.beneficiary_label }, { icon: CalendarClock, label: "Date", value: dateShort(e.created_at) + " · " + timeShort(e.created_at) }, { icon: Receipt, label: "Ref", value: e.receipt_ref }]} /></div>
    {e.entry_type === "facility_settlement" && <p className="care-lock"><ShieldCheck size={16} aria-hidden />Facility and total only</p>}
    <CareDock label="Share receipt" icon={Share2} onClick={share} />
  </CareSheet>;
}

function PresetPicker({ value, onChange, modes }: { value: FundPreset; onChange: (p: FundPreset) => void; modes: CareFamilyWithdrawalMode[] | undefined }) {
  const list = availablePresets(modes);
  return <div className="care-list" role="radiogroup" aria-label="How it works">{list.map((p) => <CareOption key={p} on={value === p} onClick={() => onChange(p)} icon={PRESET_ICON[p]} label={FUND_PRESETS[p].label} sub={FUND_PRESETS[p].sub} />)}</div>;
}

function NewFundSheet({ modes, close, done }: { modes: CareFamilyWithdrawalMode[] | undefined; close: () => void; done: (id: string) => void }) {
  const [step, setStep] = useState(1);
  const [deps, setDeps] = useState<CareDependant[]>([]);
  const [who, setWho] = useState("");
  const [ident, setIdent] = useState("");
  const [label, setLabel] = useState("");
  const [preset, setPreset] = useState<FundPreset>(availablePresets(modes).includes("approval") ? "approval" : availablePresets(modes)[0]);
  const [limit, setLimit] = useState(300_000);
  const [allowance, setAllowance] = useState(100_000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void api.careDependants().then((r) => setDeps(r.dependants), () => undefined); }, []);
  const dep = deps.find((d) => d.id === who);
  const name = dep ? dep.full_name : label.trim();
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.careCreateFamilyAccount({ beneficiary_label: name.split(" ")[0] + "'s care", beneficiary_identifier: who === "other" ? ident.trim() : undefined, dependant_id: dep?.id, monthly_limit_ugx: limit, withdrawal_mode: FUND_PRESETS[preset].mode, direct_withdraw_limit_ugx: preset === "allowance" ? Math.min(allowance, limit) : undefined });
      done(r.id);
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title="New Fund" close={close} icon={HandCoins}>
    <p className="care-line" style={{ justifyContent: "flex-end", margin: "-8px 0 0" }}><span>{step} / 2</span></p>
    {step === 1 ? <>
      <CcSelect label="For" value={who} onChange={setWho} placeholder="Who is it for?" icon={Users} options={[...deps.map((d) => ({ value: d.id, label: d.full_name })), { value: "other", label: "Someone on Peebee" }]} />
      {who === "other" && <><label className="care-field"><input aria-label="Name" placeholder="Their name" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} /></label><label className="care-field"><Smartphone size={18} aria-hidden /><input aria-label="Phone or @username" placeholder="Phone or @username" value={ident} onChange={(e) => setIdent(e.target.value)} /></label></>}
      <p className="care-sec">How it works</p>
      <PresetPicker value={preset} onChange={setPreset} modes={modes} />
      <CareDock label="Next" sublabel={FUND_PRESETS[preset].label} icon={ArrowUpRight} disabled={!who || (who === "other" && (!label.trim() || ident.trim().length < 3))} onClick={() => setStep(2)} />
    </> : <>
      <p className="care-sec">Monthly limit</p>
      <CareMoney value={limit} onChange={setLimit} min={10_000} max={2_000_000} step={10_000} label="Monthly limit" quick={false} />
      {preset === "allowance" && <><p className="care-sec">Each withdrawal up to</p><CareMoney value={Math.min(allowance, limit)} onChange={setAllowance} min={5_000} max={limit} step={5_000} label="Allowance" quick={false} /></>}
      {error && <CareStatus tone="error">{error}</CareStatus>}
      <CareDock label="Create Fund" sublabel={(name.split(" ")[0] || "Fund") + " · " + FUND_PRESETS[preset].label} icon={Check} back={() => setStep(1)} busy={busy} onClick={create} />
    </>}
  </CareSheet>;
}

function SettingsSheet({ acct, modes, close, done }: { acct: CareFamilyAccount; modes: CareFamilyWithdrawalMode[] | undefined; close: () => void; done: () => void }) {
  const [preset, setPreset] = useState<FundPreset>(presetForMode(acct.withdrawal_mode));
  const [limit, setLimit] = useState(acct.monthly_limit_ugx || 300_000);
  const [allowance, setAllowance] = useState(Number(acct.direct_withdraw_limit_ugx ?? 100_000) || 100_000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    try { await api.careUpdateFamilyAccountPolicy(acct.id, { withdrawal_mode: FUND_PRESETS[preset].mode, monthly_limit_ugx: limit, direct_withdraw_limit_ugx: preset === "allowance" ? Math.min(allowance, limit) : null }); done(); }
    catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return <CareSheet title={"Settings · " + acct.beneficiary_label} close={close} icon={Settings}>
    <p className="care-sec">How it works</p>
    <PresetPicker value={preset} onChange={setPreset} modes={modes} />
    <p className="care-sec">Monthly limit</p>
    <CareMoney value={limit} onChange={setLimit} min={10_000} max={2_000_000} step={10_000} label="Monthly limit" quick={false} />
    {preset === "allowance" && <><p className="care-sec">Each withdrawal up to</p><CareMoney value={Math.min(allowance, limit)} onChange={setAllowance} min={5_000} max={limit} step={5_000} label="Allowance" quick={false} /></>}
    {error && <CareStatus tone="error">{error}</CareStatus>}
    <CareDock label="Save" icon={Check} busy={busy} onClick={save} />
  </CareSheet>;
}

